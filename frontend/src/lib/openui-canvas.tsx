"use client";

/**
 * Canvas primitives: the free design layer.
 *
 * Shells are finished cards for the shapes a design system has a drawing for.
 * Everything else (a sign-in screen, a ticket, a match preview, an onboarding
 * step) is designed by the model from these primitives, the way a designer
 * works in a layout tool: boxes, text, images, icons and a few behaviours.
 *
 * Styling is a class string of utility classes. Colours, type sizes, fonts,
 * weights, radii and shadows are the design system's TOKEN names
 * (bg-surface-subtle, text-h3, font-ciron, rounded-pill), compiled at runtime
 * by tw-runtime.ts against the message's own snapshot. Layout utilities
 * (flex, gap-3, w-[320px], absolute ...) are free. So the model has a
 * designer's freedom over composition and no freedom over the palette.
 *
 * What a class string may not do is enforced here as well as in the server
 * validator: no literal colours, no remote url(), nothing fixed to the window.
 */

import { settled } from "./settle";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { defineComponent, useGetFieldValue, useSetFieldValue, useTriggerAction } from "@openuidev/react-lang";
import { DynamicIcon, iconNames } from "lucide-react/dynamic";
import { useDS, useFollowUp } from "./openui-context";
import type { ResolvedDesignSystem } from "./design-system";
import { SafeSvg } from "./safe-svg";
import type { IconType } from "react-icons";
import { PHOSPHOR_ICONS } from "./icon-set-phosphor";

/** Icon families a design system can choose with roles.iconSet. */
const ICON_SETS: Record<string, Record<string, IconType>> = { phosphor: PHOSPHOR_ICONS };

// ============================================================================
// Class strings
// ============================================================================

const DISPLAY = /(^|\s)(block|inline|inline-block|inline-flex|flex|grid|hidden|contents|line-clamp-\d+)(\s|$)/;

// A class is dropped when it carries a literal colour, loads anything that is
// not a design-system asset, or tries to leave the card.
const LITERAL_COLOUR = /\[(?:[a-z-]+:)?(?:#|rgba?\(|hsla?\(|oklch\(|color-mix\()/i;
const BLOCKED = /^(?:[a-z-]+:)*(?:fixed|sticky)$/;

function resolveAssets(cls: string, ds: ResolvedDesignSystem): string {
  if (!cls.includes("asset:")) return cls;
  return cls.replace(/asset:[a-z0-9][a-z0-9-]*/gi, (tok) => ds.resolveAsset(tok.slice(6)) || "");
}

export function cleanClasses(raw: unknown, ds: ResolvedDesignSystem): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .filter((c) => !BLOCKED.test(c) && !LITERAL_COLOUR.test(c))
    // url() only ever points at a design-system asset.
    .filter((c) => !/url\(/i.test(c) || /url\(['"]?asset:/i.test(c))
    .map((c) => resolveAssets(c, ds))
    .filter((c) => !/url\(['"]?['"]?\)/.test(c))
    .join(" ");
}

const safeUrl = (u?: string | null) => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);

// ============================================================================
// Form values (Input -> a Box's follow-up prompt)
// ============================================================================

type FormStore = { values: Record<string, { value: string; secret: boolean }> };
const FormContext = createContext<FormStore | null>(null);
const InitialValues = createContext<Record<string, unknown> | undefined>(undefined);

/** One store per rendered message, so a Box can read the Inputs beside it. */
export function CanvasFormProvider({ children, initial }: { children: React.ReactNode; initial?: Record<string, unknown> }) {
  const store = useRef<FormStore>({ values: {} });
  return <InitialValues.Provider value={initial}>
    <FormContext.Provider value={store.current}>{children}</FormContext.Provider>
  </InitialValues.Provider>;
}

/**
 * A control publishes its value under its name, to two readers at once:
 * a Box prompt, which reads it as "{name}", and the program's own state, where
 * it is the variable $name. That second one is what makes a control do
 * something without a request: a slider named "years" moves $years, and every
 * text, bar and formula that reads $years follows it. `typed` is the value as
 * the state should hold it when that is not text (numbers or records).
 */
export function useFormField(name: string): (value: string, typed?: string | number | Record<string, unknown>[], promptOnly?: boolean) => void {
  const store = useContext(FormContext);
  const setField = useSetFieldValue();
  return useMemo(
    () => (value: string, typed?: string | number | Record<string, unknown>[], promptOnly?: boolean) => {
      if (!name) return;
      if (store) store.values[name] = { value, secret: false };
      // promptOnly: a control announcing its starting value must not overwrite the state the program declared.
      if (!promptOnly) setField(undefined, "control", `$${name}`, typed === undefined ? value : typed);
    },
    [store, name, setField]
  );
}

/**
 * A control's value: kept here, published under its name, and replaced when the
 * state variable of the same name is changed by something else (a button, the
 * program's own declaration, a board restored from its saved state).
 *
 * The state variable is written only when the person changes the control. A value
 * that arrives from state only moves the control; it is never written back. With
 * two writers (an effect that copies the control into state and one that copies
 * state into the control) a single disagreement, such as a starting value that
 * differs from the declared one, made them swap values forever.
 */
export function useControl<T>(
  name: string,
  initial: T,
  how: { text: (v: T) => string; typed?: (v: T) => string | number | Record<string, unknown>[]; read: (held: unknown) => T | undefined }
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const publish = useFormField(name);
  const held = useStateValue(name);
  // OpenUI initializes its store in an effect. Seed controls on the very
  // first render too, so a saved route never paints the default pins first.
  const seed = useContext(InitialValues)?.["$" + name];
  // A declared state variable is where the control starts; its own default is only a fallback.
  const [v, setV] = useState<T>(() => {
    const start = held ?? seed;
    const r = start === undefined || start === null ? undefined : how.read(start);
    return r === undefined ? initial : r;
  });
  const current = useRef(v);
  current.current = v;
  const howRef = useRef(how);
  howRef.current = how;

  // What a prompt reads as {name}: the value on screen. Never writes the state variable.
  useEffect(() => {
    const t = howRef.current.text(v);
    publish(t, howRef.current.typed ? howRef.current.typed(v) : t, true);
  }, [v, publish]);

  // State changed by something else: the control follows.
  useEffect(() => {
    if (held === undefined || held === null) return;
    const r = howRef.current.read(held);
    if (r === undefined || howRef.current.text(r) === howRef.current.text(current.current)) return;
    current.current = r;
    setV(r);
  }, [held]);

  // The person changed the control: the control and the state variable change together.
  const set = useCallback<React.Dispatch<React.SetStateAction<T>>>(
    (next) => {
      const value = typeof next === "function" ? (next as (prev: T) => T)(current.current) : next;
      current.current = value;
      setV(value);
      const t = howRef.current.text(value);
      publish(t, howRef.current.typed ? howRef.current.typed(value) : t);
    },
    [publish]
  );
  return [v, set];
}

/** The current value of the state variable $name, or undefined when there is none yet. */
export function useStateValue(name: string | undefined): unknown {
  const get = useGetFieldValue();
  return name ? get(undefined, `$${name}`) : undefined;
}

/** "{email}" in a prompt is replaced by the field's value; secrets are never sent. */
function fillPrompt(prompt: string, store: FormStore | null, stateOf?: (name: string) => unknown): string {
  return prompt.replace(/\{([a-zA-Z0-9_-]+)\}/g, (_whole, name) => {
    const f = store?.values[name];
    if (f) return f.secret ? "(hidden)" : f.value || "(empty)";
    // A field the person never touched has published nothing: its value is the state variable of its name.
    const held = stateOf?.(name);
    const v = held && typeof held === "object" && "value" in (held as object) ? (held as { value: unknown }).value : held;
    if (Array.isArray(v)) return v.join(", ") || "(empty)";
    return v === undefined || v === null || v === "" ? "(empty)" : String(v);
  });
}

// ============================================================================
// Box
// ============================================================================

// A tappable Box inside another one (a delete icon on a card that opens) cannot be a <button>
// inside a <button>: that is invalid HTML, and the press would also reach the outer Box.
export const InsideTapContext = createContext(false);

// What a press on a control inside a tappable Box belongs to: the control, not the Box.
const INNER_CONTROL = "button, input, select, textarea, summary, a[href], label, [role=switch], [role=radio], [role=checkbox], [role=slider], [role=option], [role=tab]";

/**
 * The element a tap is drawn as. Always an element that acts as a button (role,
 * focus, Enter and Space), never a <button>: a tappable card often holds controls
 * of its own (stars, a switch, chips, a field), which a <button> may not contain.
 * A press on one of those controls is the control's, so the card does not also act.
 */
function Pressable({ cls, style, onPress, children, pressed }: { pressed?: boolean; cls: string; style?: React.CSSProperties; onPress: (e: React.SyntheticEvent<HTMLElement>) => void; children: React.ReactNode }) {
  const inside = useContext(InsideTapContext);
  const ownsPress = (e: React.SyntheticEvent<HTMLElement>) => {
    const control = (e.target as HTMLElement).closest(INNER_CONTROL);
    return !(control && control !== e.currentTarget && e.currentTarget.contains(control));
  };
  return (
    <div
      role="button"
      aria-pressed={pressed}
      tabIndex={0}
      onClick={(e) => {
        if (!ownsPress(e)) return;
        if (inside) e.stopPropagation();
        onPress(e);
      }}
      onKeyDown={(e) => {
        // Only when the box itself has focus: Space typed into a field inside it is text.
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        e.stopPropagation();
        onPress(e);
      }}
      className={`${cls} cursor-pointer text-start`}
      style={style}
    >
      <InsideTapContext.Provider value={true}>{children}</InsideTapContext.Provider>
    </div>
  );
}

const tapSchema = z
  .union([z.object({ url: z.string().optional(), prompt: z.string().optional(), say: z.string().optional(), first: z.any().optional() }), z.any()])
  .describe(
    "Makes it tappable. {url} opens a link. {prompt, say} sends a request to the assistant: prompt is the instruction you will receive and is never shown; say is the short line shown in the chat as the person's own message, in their words (\"Played e2 to e4\", \"Check my answer\"). Give say whenever the prompt is an instruction and not something a person would type. Action([@Set($name, value), ...]) changes local state at once, in the browser, with no request. {first: Action([...]), prompt, say} does both in one press: it changes state at once, so the person sees their part straight away, then sends the request with the new state"
  );

// Apply a gutter only to unpadded content surfaces. Respect intentional
// zeroes, individual edges, fixed game cells, image frames and positioned art.
function contentSpacing(cls: string, children: unknown[], action: boolean) {
  const classes = cls.split(/\s+/);
  if (!classes.some(c => /^(bg-(?!transparent|none)|border($|-\d)|shadow|ring-\d)/.test(c))) return cls;
  if (classes.some(c => /^(absolute|aspect-|size-|w-([0-9]|\[)|inset-|rounded-(full|circle))/.test(c))) return cls;
  const names = children.map(c => (c as {typeName?: string})?.typeName);
  if (names.includes("Img") || !names.some(n => n && ["Box","Txt","Input","Chart","Columns","Details","Segments","Choice","DataGrid"].includes(n))) return cls;
  const pad = (axis: string) => classes.some(c => new RegExp("^p[" + axis + "]?-").test(c));
  const x = pad("xlrse") ? "" : "px-3";
  const y = pad("ytb") || classes.some(c => c.startsWith("h-")) ? "" : action ? "py-2" : "py-3";
  return [cls, x, y].filter(Boolean).join(" ");
}

/** Finishes drawn by quest.css (a game interface); the others are the instruments of instruments.css. */
const GAME_FINISHES = new Set(["stage", "bar", "panel", "well", "row", "tile", "gold", "lime", "slate", "chip", "fill"]);

export const Box = defineComponent({
  name: "Box",
  description:
    "Layout box (a div). children are other elements; cls is the class string. tap makes the whole box one button or link. entity paints with an entity's colour: use bg-entity / text-entity-content / border-entity inside cls.",
  props: z.object({
    children: z.array(z.any()).optional(),
    cls: z.string().optional(),
    tap: tapSchema.optional(),
    entity: z.string().optional().describe("Entity key whose colour bg-entity and text-entity-content refer to"),
    finish: z.enum(["graphite","silver","olive","module","glass","key","ivory","orange","round","grille","pad","flat","stage","bar","panel","well","row","tile","gold","lime","slate","chip","fill"]).optional(),
    pressed: z.boolean().optional().describe("Bind a latching key to its boolean state"),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const followUp = useFollowUp();
    const form = useContext(FormContext);
    const readState = useGetFieldValue();
    const finish = props.finish || (props.tap && ds.raw.slug === "skeuomorphism" ? "key" : "");
    const cls = contentSpacing(cleanClasses(props.cls, ds), props.children || [], Boolean(props.tap)) + (finish ? (GAME_FINISHES.has(finish) ? " qf-" : " hw-") + finish : "");
    const entity = props.entity ? ds.resolveEntity(props.entity) : null;
    const style = entity
      ? ({ "--entity-bg": entity.bg, "--entity-fg": entity.text } as React.CSSProperties)
      : undefined;
    const kids = renderNode(props.children || []);
    const trigger = useTriggerAction();
    const sendingRef = React.useRef(false);
    const tap = (props.tap && typeof props.tap === "object" ? props.tap : null) as { url?: string; prompt?: string; say?: string; first?: unknown } | null;
    // Anything that is not a link or a prompt is an action plan (state changes), run in the browser.
    const plan = tap && !("url" in tap) && !("prompt" in tap) ? (tap as unknown as Parameters<typeof trigger>[2]) : null;
    if (plan) {
      return (
        <Pressable pressed={props.pressed} cls={cls} style={style} onPress={() => void trigger("", undefined, plan)}>
          {kids}
        </Pressable>
      );
    }
    const href = safeUrl(tap?.url);
    if (href) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className={cls} style={style}>
          {kids}
        </a>
      );
    }
    if (tap?.prompt && followUp) {
      const prompt = tap.prompt;
      return (
        <Pressable
          pressed={props.pressed}
          cls={cls}
          style={style}
          onPress={async (e) => {
            if (sendingRef.current) return;
            const label = (e.currentTarget.innerText || "").replace(/\s+/g, " ").trim().slice(0, 80);
            const first = tap.first && typeof tap.first === "object" ? (tap.first as Parameters<typeof trigger>[2]) : null;
            if (first) {
              // The person's own part shows at once; the request goes out once the change is
              // applied and recorded, so it carries the board as they now see it.
              sendingRef.current = true;
              try {
                await trigger("", undefined, first);
                await new Promise((r) => setTimeout(r, 120));
                // What the change set off (an Every it switched on) has finished too.
                await settled();
              } finally {
                sendingRef.current = false;
              }
            }
            const stateOf = (name: string) => readState(undefined, `$${name}`);
            const sent = fillPrompt(prompt, form, stateOf);
            // What the chat shows is the person's line, not the instruction. Without one, a long
            // instruction is shown as the words on the button they pressed.
            const said = typeof tap.say === "string" && tap.say.trim() ? fillPrompt(tap.say, form, stateOf) : sent.length > 140 ? label : "";
            followUp(sent, said || undefined);
          }}
        >
          {kids}
        </Pressable>
      );
    }
    return (
      <div className={cls} style={style}>
        {kids}
      </div>
    );
  },
});

// ============================================================================
// Txt
// ============================================================================

/**
 * A number that reaches the page as a number (a bound query value) is written
 * for reading: thousands separators and at most two decimals. Text is left
 * exactly as written, and so is anything that looks like a year.
 */
function readable(content: unknown): string {
  if (typeof content !== "number" || !Number.isFinite(content)) return String(content ?? "");
  if (Number.isInteger(content) && content >= 1900 && content <= 2100) return String(content);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(content);
}

export const Txt = defineComponent({
  name: "Txt",
  description:
    "Text run (a span, inline-block unless cls sets a display). Type comes from token classes: size text-h1..h6 / text-sub-1..7 / text-body-1..7, face font-<font token>, weight font-<weight token>, colour text-<colour token>.",
  props: z.object({
    content: z.union([z.string(), z.number()]),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const cls = cleanClasses(props.cls, ds);
    return <span className={DISPLAY.test(cls) ? cls : `inline-block ${cls}`}>{readable(props.content)}</span>;
  },
});

// ============================================================================
// Img
// ============================================================================

export const Img = defineComponent({
  name: "Img",
  description:
    'Image. src is "asset:<asset key>", "crest:<entity key>" (the entity\'s logo; "crest-on-color:<entity key>" when it sits on that entity\'s own colour) or an https URL that came from the data. Size and fit come from cls (w-8 h-8 object-contain, w-full h-40 object-cover object-top).',
  props: z.object({
    src: z.string(),
    cls: z.string().optional(),
    alt: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [broken, setBroken] = useState(false);
    const cls = cleanClasses(props.cls, ds);
    const raw = (props.src || "").trim();
    let url: string | null = null;
    let fallback: string | null = null;
    if (raw.startsWith("crest-on-color:")) {
      url = ds.resolveEntity(raw.slice(15))?.logoOnColor || null;
      fallback = ds.roleAsset("fallbackLogo");
    } else if (raw.startsWith("crest:")) {
      url = ds.resolveEntity(raw.slice(6))?.logo || null;
      fallback = ds.roleAsset("fallbackLogo");
    } else if (raw.startsWith("asset:")) {
      url = ds.resolveAsset(raw.slice(6));
    } else {
      url = safeUrl(raw) || ds.resolveAsset(raw);
    }
    const use = !broken && url ? url : fallback;
    // A missing image leaves its box, so the layout around it does not jump.
    if (!use) return <span className={`${cls} inline-block`} aria-hidden />;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={use} alt={props.alt || ""} className={cls} onError={() => setBroken(true)} loading="lazy" />
    );
  },
});

// ============================================================================
// Icon
// ============================================================================

const LUCIDE = new Set<string>(iconNames as readonly string[]);

export const Icon = defineComponent({
  name: "Icon",
  description:
    "Icon by name: a design-system icon key when one fits, otherwise a Lucide icon name in kebab-case (calendar, map-pin, ticket, lock, mail, chevron-right, play, trophy, shield-check, arrow-right). Size and colour come from cls (w-4 h-4 text-brand-primary).",
  props: z.object({
    name: z.string(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const cls = cleanClasses(props.cls, ds) || "w-4 h-4";
    const svg = ds.iconSvg(props.name);
    if (svg) return <SafeSvg svg={svg} class={`${cls} shrink-0`} />;
    const name = String(props.name || "").trim().toLowerCase();
    // The design system's icon family draws the name when it has it.
    const family = ICON_SETS[String((ds.roles as { iconSet?: string }).iconSet || "")];
    if (family) {
      // "train-front", "key-round", "calendar-2": the family may only have the base name.
      let key = name;
      while (key && !family[key] && key.includes("-")) key = key.slice(0, key.lastIndexOf("-"));
      const Family = family[name] || (LUCIDE.has(name) ? null : family[key] || family["dot"]);
      if (Family) return <Family className={`${cls} shrink-0`} aria-hidden />;
    }
    if (!LUCIDE.has(name)) return <span className={`${cls} inline-block shrink-0`} aria-hidden />;
    return <DynamicIcon name={name as never} className={`${cls} shrink-0`} aria-hidden />;
  },
});

// ============================================================================
// Input
// ============================================================================

export const Input = defineComponent({
  name: "Input",
  description:
    'Text field. Its value is the state variable $name, and is available to a tappable Box as "{name}" inside that Box\'s prompt. type: text, email, password, number, search, tel, date. A password is never sent. Style it with cls (w-full h-11 px-3 rounded-lg border border-border-default bg-base-white text-body-4).',
  props: z.object({
    name: z.string(),
    placeholder: z.string().optional(),
    type: z.enum(["text", "email", "password", "number", "search", "tel", "date"]).optional(),
    cls: z.string().optional(),
    label: z.string().optional().describe("Accessible name when no visible label sits beside it"),
    enter: z.any().optional().describe("Action run when the person presses Enter in the field: how a list adds the typed item (add, then clear the field with @Set($name, \"\"))"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const form = useContext(FormContext);
    const trigger = useTriggerAction();
    const publish = useFormField(props.name);
    const held = useStateValue(props.name);
    const raw = cleanClasses(props.cls, ds);
    const cls = /(?:^|\s)p[xlrse]?-/.test(raw) ? raw : raw + " px-3";
    const type = props.type || "text";
    const secret = type === "password";
    // What is typed is kept here so the caret never jumps; a change made elsewhere (a reset button, a restored board) is adopted.
    const [text, setText] = useState(() => (held === undefined || held === null || secret ? "" : String(held)));
    const last = useRef(text);
    useEffect(() => {
      if (secret || held === undefined || held === null) return;
      const next = String(held);
      if (next !== last.current && !(type === "number" && Number(next) === Number(last.current))) {
        last.current = next;
        setText(next);
      }
    }, [held, secret, type]);
    return (
      <input
        name={props.name}
        type={type}
        value={text}
        placeholder={props.placeholder}
        aria-label={props.label || props.placeholder || props.name}
        autoComplete={secret ? "off" : undefined}
        className={`${cls} min-w-0 max-w-full placeholder:text-current/70 outline-none focus-visible:ring-2 focus-visible:ring-current/30`}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || !props.enter || typeof props.enter !== "object") return;
          e.preventDefault();
          void trigger("", undefined, props.enter as Parameters<typeof trigger>[2]);
        }}
        onChange={(e) => {
          const v = e.target.value;
          last.current = v;
          setText(v);
          // A password stays in this message's own store and is never put in state or sent.
          if (secret) {
            if (form) form.values[props.name] = { value: v, secret: true };
            return;
          }
          publish(v, type === "number" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : v);
        }}
      />
    );
  },
});

// Layout is relative to the answer's actual width. The same answer may be in
// a narrow chat, a resizable board or a full-page shared view.
export const Columns = defineComponent({
  name: "Columns",
  description: 'Two related panels or three peers. Stacks in reading order on narrow screens. Use "equal" for comparison, "wide-left" or "wide-right" for a main view and a smaller companion. Put the first thing to read first.',
  props: z.object({
    panels: z.array(z.any()),
    layout: z.enum(["equal", "wide-left", "wide-right"]).optional(),
  }),
  component: ({ props, renderNode }) => {
    const panels = props.panels || [];
    const grid = panels.length === 3 ? "@[33rem]:grid-cols-3"
      : panels.length !== 2 ? ""
      : props.layout === "wide-left" ? "@[28rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      : props.layout === "wide-right" ? "@[28rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
      : "@[24rem]:grid-cols-2";
    return (
      <div className="@container w-full min-w-0">
        <div className={`grid grid-cols-1 gap-4 [overflow-wrap:anywhere] ${grid}`}>
          {panels.map((panel, i) => (
            <div className="flex min-w-0 flex-col [&>*]:flex-1" key={i}>{renderNode([panel])}</div>
          ))}
        </div>
      </div>
    );
  },
});

export const Details = defineComponent({
  name: "Details",
  description: "Expandable secondary detail. A short descriptive label and child elements. Keep the answer, necessary controls, caveats and LiveResults visible outside.",
  props: z.object({ label: z.string(), children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <details className="group/detail w-full min-w-0 [overflow-wrap:anywhere]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 pr-1 text-start focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
        <span>{props.label}</span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"
          className="shrink-0 group-open/detail:rotate-180 motion-safe:transition-transform">
          <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="flex min-w-0 flex-col gap-3 pb-2">{renderNode(props.children || [])}</div>
    </details>
  ),
});

// ============================================================================
// Rail: a horizontal swipe row
// ============================================================================

export const Rail = defineComponent({
  name: "Rail",
  description:
    "Horizontal swipe row with snap. Each child keeps its own width (give children shrink-0 and a width such as w-[240px]); the next one peeks in. Use for browsing visual alternatives. Keep comparisons visible together. cls styles the row (gap-3 px-4).",
  props: z.object({
    children: z.array(z.any()),
    cls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const cls = cleanClasses(props.cls, ds);
    return (
      <div
        className={`flex w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:snap-start ${cls || "gap-3"}`}
      >
        {renderNode(props.children)}
      </div>
    );
  },
});

// ============================================================================
// Segments: instant view switcher
// ============================================================================

export const Segments = defineComponent({
  name: "Segments",
  description:
    "View switcher: one tab per label, showing the panel at the same index; switches instantly with no new request. Use for two to four parallel views (Overview / Stats, Home / Away). tabCls, activeCls and idleCls style the tab buttons; give all three or none.",
  props: z.object({
    labels: z.array(z.string()),
    panels: z.array(z.any()),
    tabCls: z.string().optional().describe("Classes on every tab button"),
    activeCls: z.string().optional().describe("Extra classes on the selected tab"),
    idleCls: z.string().optional().describe("Extra classes on the other tabs"),
    barCls: z.string().optional().describe("Classes on the row of tabs"),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const [active, setActive] = useState(0);
    const id = React.useId();
    const n = Math.min(props.labels.length, props.panels.length);
    if (!n) return null;
    const idx = Math.min(active, Math.max(0, n - 1));
    const tab = cleanClasses(props.tabCls, ds) || "flex-1 shrink-0 min-h-11 px-3 rounded-pill text-sub-6 font-bold uppercase whitespace-nowrap";
    const on = cleanClasses(props.activeCls, ds) || "bg-base-black text-base-white";
    const off = cleanClasses(props.idleCls, ds) || "text-surface-content-muted";
    const bar = cleanClasses(props.barCls, ds) || "flex w-full gap-1 p-1 rounded-pill bg-base-white";
    return (
      <div className="flex w-full flex-col gap-3">
        {/* More tabs than fit scroll sideways inside the bar; a label is never cut. */}
        <div role="tablist" aria-label="Views" className={`${bar} overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
          {props.labels.slice(0, n).map((label, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              id={id + "-tab-" + i}
              aria-controls={id + "-panel-" + i}
              aria-selected={i === idx}
              tabIndex={i === idx ? 0 : -1}
              onKeyDown={(e) => {
                const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1
                  : e.key === "ArrowRight" ? (i + 1) % n
                  : e.key === "ArrowLeft" ? (i + n - 1) % n : null;
                if (next === null) return;
                e.preventDefault();
                e.stopPropagation();
                setActive(next);
                document.getElementById(id + "-tab-" + next)?.focus();
              }}
              onClick={() => setActive(i)}
              className={`cursor-pointer transition-colors ${tab} ${i === idx ? on : off}`}
            >
              {label}
            </button>
          ))}
        </div>
        {props.labels.slice(0, n).map((_, i) => (
          <div key={i} role="tabpanel" hidden={i !== idx} tabIndex={0}
            id={id + "-panel-" + i} aria-labelledby={id + "-tab-" + i}>
            {i === idx ? renderNode([props.panels[i]]) : null}
          </div>
        ))}
      </div>
    );
  },
});

// ============================================================================
// Bar and Ring: a number drawn as a proportion
// ============================================================================

const ratio = (value: number, max?: number) => {
  const m = max && max > 0 ? max : 100;
  return Math.max(0, Math.min(1, (Number(value) || 0) / m));
};

export const Bar = defineComponent({
  name: "Bar",
  description:
    "Proportion bar: value out of max (default 100). cls styles the track (h-2 w-full rounded-pill bg-border-default), fillCls the filled part (bg-base-black rounded-pill). Use for possession, completion, a stat against its maximum.",
  props: z.object({
    value: z.number(),
    max: z.number().optional(),
    cls: z.string().optional(),
    fillCls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const track = cleanClasses(props.cls, ds) || "h-2 w-full rounded-pill bg-border-default";
    const fill = cleanClasses(props.fillCls, ds) || "bg-base-black rounded-pill";
    return (
      <div className={`overflow-hidden ${track}`} role="img" aria-label={`${props.value} of ${props.max || 100}`}>
        <div className={`h-full ${fill}`} style={{ width: `${ratio(props.value, props.max) * 100}%` }} />
      </div>
    );
  },
});

export const Ring = defineComponent({
  name: "Ring",
  description:
    "Proportion ring: value out of max (default 100) as a circular arc. children are drawn in the middle and must be short (a number of at most four characters); longer values go beside or under the ring. cls sets the size and the arc colour through text colour (w-16 h-16 text-brand-primary); trackCls the colour of the remaining arc (text-border-default).",
  props: z.object({
    value: z.number(),
    max: z.number().optional(),
    children: z.array(z.any()).optional(),
    cls: z.string().optional(),
    trackCls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const cls = cleanClasses(props.cls, ds) || "w-16 h-16 text-base-black";
    const track = cleanClasses(props.trackCls, ds) || "text-border-default";
    const r = 42;
    const c = 2 * Math.PI * r;
    return (
      <div data-sk-chart="" className={`relative shrink-0 ${cls}`}>
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" stroke="currentColor" className={track} />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            strokeWidth="9"
            stroke="currentColor"
            strokeLinecap="round"
            strokeDasharray={`${c * ratio(props.value, props.max)} ${c}`}
          />
        </svg>
        {/* The middle is 60% of the ring wide; content that does not fit is clipped, not spilled. */}
        <div className="absolute inset-[20%] flex items-center justify-center overflow-hidden text-center">
          {renderNode(props.children || [])}
        </div>
      </div>
    );
  },
});

// ============================================================================
// Countdown text: live ticking, styled as text
// ============================================================================

export const Ticker = defineComponent({
  name: "Ticker",
  description:
    'Live countdown to an ISO date-time, drawn as text ("2d 04h 12m"). Only when the exact time is known from the data. cls styles it like Txt.',
  props: z.object({
    target: z.string(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const cls = cleanClasses(props.cls, ds);
    const end = useMemo(() => Date.parse(props.target), [props.target]);
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => {
      setNow(Date.now());
      const id = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(id);
    }, []);
    let text = "";
    if (Number.isFinite(end) && now !== null) {
      const s = Math.max(0, Math.floor((end - now) / 1000));
      const d = Math.floor(s / 86400);
      const h = Math.floor((s % 86400) / 3600);
      const m = Math.floor((s % 3600) / 60);
      const pad = (n: number) => String(n).padStart(2, "0");
      text = s === 0 ? "Now" : d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}:${pad(m)}:${pad(s % 60)}`;
    }
    return <span className={`inline-block [font-variant-numeric:tabular-nums] ${cls}`}>{text}</span>;
  },
});


// ============================================================================
// Chart: a series of numbers drawn in the design system's own colour
// ============================================================================

// A chart is drawn in the cls text colour (text-<colour token>). How it is
// finished is the design system's choice (roles.chart): "ringed" draws bars
// with a surface-coloured ring, a soft fade and an axis grid; a palette gives
// "block" draws solid rounded blocks from a zero line on a dashed grid (values
// below zero in the second palette colour); "tile" draws wide tiles with the
// value inside and names the picked one with a tag; "hatch" draws pale hatched bars
// with the picked one solid under a dashed "max" line; a palette gives multi-series
// charts (donut, dots) one colour token per series.
const SHADES = [1, 0.62, 0.38, 0.22, 0.12, 0.07];
const INK = "var(--k-ink, currentColor)";
const AXIS = "var(--k-ink-muted, color-mix(in srgb, currentColor 55%, transparent))";
const GRID = "color-mix(in srgb, var(--k-ink, #000) 7%, transparent)";
const GRID_STRONG = "color-mix(in srgb, var(--k-ink, #000) 16%, transparent)";
const SURFACE = "var(--k-surface, #fff)";

/** Round axis steps that cover `top` (four steps). */
function axisTicks(top: number): number[] {
  const raw = top / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  return [0, 1, 2, 3, 4].map((i) => +(i * step).toFixed(6));
}
const compact = (n: number) =>
  Math.abs(n) >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e4 ? `${+(n / 1e3).toFixed(1)}K` : String(n);

const chartProps = z.object({
    kind: z.enum(["bars", "columns", "line", "area", "donut", "heat", "dots"]),
    data: z.array(
      z.object({
        label: z.string(),
        value: z.number().nullish(),
        display: z.string().optional(),
        of: z.number().optional().describe("The total or target this value is part of"),
        group: z.string().optional().describe("heat only: the column this item belongs to"),
      })
    ),
    cls: z.string().optional(),
    highlight: z.string().optional(),
    center: z.object({ label: z.string().optional(), value: z.string().optional() }).optional().describe("dots only: the label and figure in the middle"),
  });

export const Chart = defineComponent({
  name: "Chart",
  description:
    'A chart. kind: "bars" (horizontal, exact labels, signed values and rankings in the given order, automatic height), "columns" (compare items or periods; give an item `of` to draw the rest up to that total or target as a hatched remainder), "line" or "area" (a dated trend with touch and keyboard inspection, null values show gaps), "donut" (shares of a whole, at most six), "heat" (intensity across two dimensions: every item has label = its row and group = its column, e.g. hour by weekday), "dots" (one to three progress arcs as a dotted half-circle: each item is one arc, value out of `of`; center puts a label and a figure in the middle). data is a list of {label, value, display?, of?, group?}; display is the formatted value shown ("£4.2m", "58%"). cls sets the size and the colour: the chart is drawn in the text colour (h-44 w-full text-<colour token>). highlight is the label of one item to emphasise in bars or columns.',
  props: chartProps,
  component: ({ props }) => (
    // Marks the chart for a design system's hand-drawn finish; display: contents keeps the layout as it was.
    <div data-sk-chart="" style={{ display: "contents" }}>
      <ChartBody props={props} />
    </div>
  ),
});

// A common zero across all rows preserves magnitude and sign, including
// when only the leading rows are expanded. Keep the supplied order.
function HorizontalBars({ data, accent, highlight }: {
  data: (ChartRow & { value: number })[]; accent: string; highlight?: string;
}) {
  let lo = 0, hi = 0;
  for (const row of data) {
    lo = Math.min(lo, row.value);
    hi = Math.max(hi, row.value);
  }
  const span = hi - lo || 1;
  const zero = -lo / span * 100;
  const renderRows = (rows: typeof data) => (
    <ul className="flex w-full min-w-0 list-none flex-col gap-3 p-0">
      {rows.map((row, i) => {
        const selected = row.label === highlight;
        const width = Math.abs(row.value) / span * 100;
        return (
          <li key={i} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 [overflow-wrap:anywhere]">
              <span className={selected ? "font-semibold" : ""}>{row.label}</span>
              <span className="ml-auto text-right font-semibold tabular-nums">{row.display || String(row.value)}</span>
            </div>
            <div aria-hidden="true" className={`relative h-2 w-full ${accent}`}>
              <span className="absolute inset-0 rounded-full bg-current opacity-10" />
              <span className="absolute inset-y-0 rounded-full bg-current"
                style={{ left: (row.value < 0 ? Math.max(0, zero - width) : zero) + "%", width: width + "%", opacity: highlight && !selected ? 0.52 : 1 }} />
              {lo < 0 && <span className="absolute -inset-y-0.5 w-px bg-current" style={{ left: `min(${zero}%, calc(100% - 1px))` }} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
  const preview = 8;
  return (
    <div className="w-full min-w-0">
      {renderRows(data.slice(0, preview))}
      {data.length > preview && (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 tabular-nums">Remaining {data.length - preview} of {data.length}</summary>
          {renderRows(data.slice(preview))}
        </details>
      )}
    </div>
  );
}

function ChartBody({ props }: { props: z.infer<typeof chartProps> }) {
    const ds = useDS();
    const look = ((ds.roles as { chart?: { style?: string; palette?: string[] } }).chart || {}) as { style?: string; palette?: string[] };
    const tile = look.style === "tile";
    // Trends and shares in the tile style share the soft finish of "ringed".
    const hatch = look.style === "hatch";
    // Trends and shares in the hatch style share it too.
    const ringed = look.style === "ringed" || tile || hatch;
    const block = look.style === "block";
    const pillar = look.style === "pillar";
    const sticker = look.style === "sticker";
    const paletteAt = (i: number): string | null => {
      const tok = look.palette && look.palette.length > 0 ? look.palette[i % look.palette.length] : null;
      return (tok && ds.cssVars[`--c-${tok}`]) || null;
    };
    const clean = (props.data || []).filter(measured);
    // Dense categories need room for labels. Connecting them as a trend
    // implies a continuity that a list of products or regions does not have.
    const kind = props.kind;
    const signed = clean.some(d => Number(d.value) < 0);
    const invalidShares = kind === "donut" && (signed || clean.length > 6 ||
      clean.length < 2 || !clean.some(d => Number(d.value) > 0));
    if (kind === "bars" || invalidShares || (kind === "columns" &&
        (clean.length > CHART_MAX_COLUMNS || (!block && signed)))) {
      const accent = cleanClasses(props.cls, ds).split(/\s+/).filter(c => c.startsWith("text-")).join(" ");
      return clean.length ? <HorizontalBars data={clean} accent={accent} highlight={props.highlight} /> : null;
    }
    const natural = kind === "heat" || kind === "dots";
    const cls = cleanClasses(props.cls, ds) || (natural ? "w-full text-base-black" : "h-40 w-full text-base-black");
    if (kind === "line" || kind === "area") {
      return <TrendChart rows={props.data || []} area={kind === "area"} cls={cls} ringed={ringed} block={block} />;
    }
    const data = clean.slice(0, kind === "heat" ? CHART_MAX_POINTS : CHART_MAX_COLUMNS);
    if (data.length === 0) return null;
    const values = data.map((d) => Number(d.value));
    const top = Math.max(...values, 0) || 1;
    const shown = (d: (typeof data)[number]) => d.display ?? String(d.value);
    const quiet = AXIS;
    const labelCase = ringed || block || pillar || sticker ? "" : "uppercase";

    if (kind === "heat") {
      const rows = [...new Set(data.map((d) => d.label))];
      const cols = [...new Set(data.map((d) => d.group || ""))];
      const at = new Map(data.map((d) => [`${d.label}|${d.group || ""}`, Number(d.value)]));
      return (
        <div
          className={`grid items-center gap-1 ${cls}`}
          style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(0, 1fr))`, fontSize: "11px", lineHeight: 1.1 }}
          role="img"
          aria-label="Heat grid"
        >
          {rows.map((row) => (
            <React.Fragment key={row}>
              <span className="pr-2 text-right font-medium [font-variant-numeric:tabular-nums]" style={{ color: INK }}>{row}</span>
              {cols.map((col) => {
                const v = at.get(`${row}|${col}`);
                const r = v && v > 0 ? v / top : 0;
                const level = r === 0 ? 0 : r <= 0.34 ? 0.3 : r <= 0.67 ? 0.62 : 1;
                return (
                  <span
                    key={col}
                    title={v === undefined ? undefined : `${row} · ${col}: ${v}`}
                    className="aspect-square w-full"
                    style={{
                      borderRadius: "24%",
                      background:
                        level === 0
                          ? "color-mix(in srgb, var(--k-ink, #000) 6%, transparent)"
                          : level === 1
                            ? "linear-gradient(180deg, color-mix(in srgb, currentColor 88%, white), color-mix(in srgb, currentColor 82%, black))"
                            : `color-mix(in srgb, currentColor ${level * 100}%, white)`,
                    }}
                  />
                );
              })}
            </React.Fragment>
          ))}
          <span />
          {cols.map((col) => (
            <span key={col} className="truncate pt-1 text-center font-medium" style={{ color: INK }}>{col}</span>
          ))}
        </div>
      );
    }

    if (kind === "dots") {
      const arcs = data.slice(0, 3);
      const biggest = Math.max(...arcs.map((d) => Number(d.value)), 1);
      return (
        <div className={`flex flex-col gap-3 ${cls}`} role="img" aria-label="Progress arcs">
          <div className="relative mx-auto w-full max-w-[300px]">
            <svg viewBox="0 0 200 112" className="block h-auto w-full overflow-visible">
              {arcs.map((d, i) => {
                const R = 92 - i * 18;
                const n = Math.max(7, Math.round((Math.PI * R) / 16.5));
                const frac = Math.max(0, Math.min(1, Number(d.value) / (d.of && d.of > 0 ? d.of : biggest)));
                const colour = paletteAt(i) || "currentColor";
                return Array.from({ length: n }, (_, j) => {
                  const a = Math.PI - (j * Math.PI) / (n - 1);
                  const filled = (j + 0.5) / n <= frac;
                  // Both ends fade out, as the arc meets the baseline.
                  const fade = 0.12 + 0.88 * Math.pow(Math.max(0, Math.sin(a)), 0.9);
                  return (
                    <circle
                      key={`${i}-${j}`}
                      cx={100 + R * Math.cos(a)}
                      cy={104 - R * Math.sin(a)}
                      r={5.6}
                      fill={filled ? colour : "var(--k-ink, #000)"}
                      fillOpacity={filled ? (paletteAt(i) ? fade : fade * SHADES[i]) : 0.1 * fade}
                    />
                  );
                });
              })}
            </svg>
            {props.center && (
              <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-0.5 text-center">
                {props.center.label && <span style={{ fontSize: "12px", lineHeight: 1.1, color: quiet }}>{props.center.label}</span>}
                {props.center.value && (
                  <span className="font-extrabold [font-variant-numeric:tabular-nums]" style={{ fontSize: "24px", lineHeight: 1, color: INK }}>{props.center.value}</span>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${arcs.length}, minmax(0, 1fr))` }}>
            {arcs.map((d, i) => (
              <div key={i} className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center gap-1.5" style={{ fontSize: "11px", lineHeight: 1.1, color: quiet }}>
                  <span className="h-2.5 w-[3px] shrink-0 rounded-full" style={{ background: paletteAt(i) || "currentColor", opacity: paletteAt(i) ? 1 : SHADES[i] }} />
                  <span className="truncate">{d.label}</span>
                </span>
                <span className="truncate font-medium [font-variant-numeric:tabular-nums]" style={{ fontSize: "18px", lineHeight: 1.1, color: INK }}>{shown(d)}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (kind === "donut") {
      const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
      const r = 40;
      const c = 2 * Math.PI * r;
      let offset = 0;
      return (
        <div className={`flex items-center gap-4 ${cls}`}>
          <svg viewBox="0 0 100 100" className="h-full w-auto max-w-[45%] shrink-0 -rotate-90" role="img" aria-label="Share chart">
            {data.map((d, i) => {
              const len = (Math.max(0, Number(d.value)) / total) * c;
              const seg = (
                <circle
                  key={i}
                  cx="50"
                  cy="50"
                  r={r}
                  fill="none"
                  strokeWidth={ringed ? 12 : 14}
                  strokeLinecap={ringed ? "round" : "butt"}
                  stroke={paletteAt(i) || "currentColor"}
                  strokeOpacity={paletteAt(i) ? 1 : SHADES[i % SHADES.length]}
                  strokeDasharray={`${Math.max(0, len - (ringed ? 7 : 1))} ${c}`}
                  strokeDashoffset={-offset - (ringed ? 3 : 0)}
                />
              );
              offset += len;
              return seg;
            })}
          </svg>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {data.map((d, i) => (
              <div key={i} className="flex items-center gap-2" style={{ fontSize: "12px", lineHeight: 1.2 }}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: paletteAt(i) || "currentColor", opacity: paletteAt(i) ? 1 : SHADES[i % SHADES.length] }} />
                <span className="min-w-0 flex-1 truncate" style={{ color: quiet }}>{d.label}</span>
                <span className="shrink-0 font-bold [font-variant-numeric:tabular-nums]" style={{ color: INK }}>{shown(d)}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (kind === "columns" && tile) {
      // Wide tiles standing side by side with the value inside each. One tile
      // (highlight, or the largest) is solid with a hatched inset and is
      // named by a tag on a dashed line; the others are a pale tint.
      const max = Math.max(...values, 0) || 1;
      const picked = props.highlight && data.some((d) => d.label === props.highlight) ? props.highlight : data[values.indexOf(Math.max(...values))].label;
      const pickedAt = data.findIndex((d) => d.label === picked);
      const share = (v: number) => Math.max(16, (Math.max(0, v) / max) * 100);
      const tagLeft = pickedAt >= data.length / 2;
      return (
        <div className={`flex flex-col gap-2 ${cls}`} role="img" aria-label="Column chart">
          <div className="relative flex min-h-0 flex-1 items-end gap-1">
            {data.map((d, i) => {
              const on = i === pickedAt;
              return (
                <div
                  key={i}
                  className="relative min-w-0 flex-1 rounded-[12px]"
                  title={`${d.label}: ${shown(d)}`}
                  style={{ height: `${share(Number(d.value))}%`, minHeight: "34px", background: on ? "currentColor" : "color-mix(in srgb, currentColor 11%, white)" }}
                >
                  <span className="absolute left-3 top-2.5 truncate font-medium [font-variant-numeric:tabular-nums]" style={{ fontSize: "13px", lineHeight: 1, color: on ? SURFACE : INK, maxWidth: "calc(100% - 16px)" }}>
                    {shown(d)}
                  </span>
                  {on && (
                    <span
                      className="absolute inset-x-1.5 bottom-1.5 top-[44px] rounded-[9px]"
                      style={{
                        border: "1px solid rgb(255 255 255 / 0.75)",
                        background: "repeating-linear-gradient(-55deg, transparent 0 5px, rgb(255 255 255 / 0.8) 5px 6.2px)",
                      }}
                    />
                  )}
                </div>
              );
            })}
            {data.length > 1 && (
              <>
                <span
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed"
                  style={{ bottom: `calc(${share(Number(data[pickedAt].value))}% - 38px)`, borderColor: INK, opacity: 0.75 }}
                />
                <span
                  className="pointer-events-none absolute translate-y-1/2 whitespace-nowrap rounded-[6px] px-2 py-1.5 font-medium"
                  style={{
                    bottom: `calc(${share(Number(data[pickedAt].value))}% - 38px)`,
                    ...(tagLeft ? { left: 0 } : { right: 0 }),
                    background: INK,
                    color: SURFACE,
                    fontSize: "10.5px",
                    lineHeight: 1,
                  }}
                >
                  {picked}
                </span>
              </>
            )}
          </div>
          <div className="flex gap-1" style={{ fontSize: "10.5px", lineHeight: 1.1 }}>
            {data.map((d, i) => (
              <span key={i} className="min-w-0 flex-1 truncate pl-3" style={{ color: i === pickedAt ? INK : quiet }}>{d.label}</span>
            ))}
          </div>
        </div>
      );
    }

    // "hatch": pale hatched bars with the picked one solid and its value over
    // it, under a dashed line that marks the tallest bar. With none picked
    // every bar is solid and carries its value.
    if (kind === "columns" && hatch) {
      const picked = props.highlight && data.some((d) => d.label === props.highlight) ? props.highlight : null;
      return (
        <div className={`flex flex-col gap-2 ${cls}`} role="img" aria-label="Column chart" style={{ fontSize: "11px", lineHeight: 1 }}>
          <div className="relative flex min-h-0 flex-1 items-end gap-1 pt-[22px]">
            <span className="absolute left-0 top-[1px] font-semibold uppercase" style={{ color: INK, fontSize: "9px", letterSpacing: "0.04em" }}>Max</span>
            <span className="absolute left-8 right-0 top-[5px] border-t border-dashed" style={{ borderColor: GRID_STRONG }} />
            {data.map((d, i) => {
              const on = picked ? d.label === picked : true;
              const h = Math.max(5, (Math.max(Number(d.value), 0) / top) * 100);
              return (
                <div
                  key={i}
                  className="relative min-w-0 flex-1 rounded-[7px]"
                  title={`${d.label}: ${shown(d)}`}
                  style={{
                    height: `${h}%`,
                    background: on
                      ? "currentColor"
                      : `repeating-linear-gradient(-45deg, color-mix(in srgb, currentColor 24%, ${SURFACE}) 0 1.5px, color-mix(in srgb, currentColor 14%, ${SURFACE}) 1.5px 5px)`,
                  }}
                >
                  {on && (
                    <span
                      className="absolute left-1/2 -top-[15px] -translate-x-1/2 whitespace-nowrap font-semibold [font-variant-numeric:tabular-nums]"
                      style={{ color: INK, fontSize: "10.5px" }}
                    >
                      {shown(d)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex gap-1">
            {data.map((d, i) => (
              <span key={i} className="min-w-0 flex-1 truncate text-center" style={{ color: picked && d.label === picked ? INK : AXIS }}>{d.label}</span>
            ))}
          </div>
        </div>
      );
    }

    if (kind === "columns" && ringed) {
      const ceil = Math.max(...data.map((d) => Math.max(Number(d.value), d.of || 0)), 0) || 1;
      const ticks = axisTicks(ceil);
      const max = ticks[ticks.length - 1] || 1;
      const pct = (v: number) => `${(Math.max(0, v) / max) * 100}%`;
      return (
        <div className={`flex gap-2 ${cls}`} role="img" aria-label="Column chart" style={{ fontSize: "10px", lineHeight: 1 }}>
          <div className="flex flex-col-reverse justify-between pb-[18px] text-right [font-variant-numeric:tabular-nums]" style={{ color: INK }}>
            {ticks.map((t) => (
              <span key={t} className="font-medium">{compact(t)}</span>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="relative min-h-0 flex-1">
              {ticks.map((t) => (
                <span key={t} className="absolute inset-x-0 h-px" style={{ bottom: pct(t), background: GRID }} />
              ))}
              <div className="absolute inset-0 flex">
                {data.map((d, i) => (
                  <span key={i} className="flex-1 border-l last:border-r" style={{ borderColor: GRID }} />
                ))}
              </div>
              <div className="absolute inset-0 flex items-end">
                {data.map((d, i) => {
                  const on = !props.highlight || props.highlight === d.label;
                  const full = d.of && d.of > Number(d.value) ? d.of : 0;
                  const colour = on ? "currentColor" : "color-mix(in srgb, var(--k-ink, #000) 9%, white)";
                  return (
                    <div key={i} className="relative flex h-full flex-1 items-end justify-center" title={`${d.label}: ${shown(d)}`}>
                      {full > 0 && (
                        <span
                          className="absolute bottom-0 w-[58%] rounded-[6px]"
                          style={{
                            height: pct(full),
                            background: `repeating-linear-gradient(-58deg, color-mix(in srgb, ${colour} 30%, white) 0 5px, color-mix(in srgb, ${colour} 12%, white) 5px 9px)`,
                          }}
                        />
                      )}
                      <span
                        className="relative w-[62%] rounded-[7px]"
                        style={{
                          height: pct(Number(d.value)),
                          minHeight: "6px",
                          border: `2.5px solid ${SURFACE}`,
                          background: on ? `linear-gradient(180deg, color-mix(in srgb, ${colour} 78%, white), ${colour})` : colour,
                          boxShadow: "0 6px 14px -8px rgb(20 24 40 / 0.35)",
                        }}
                      >
                        {props.highlight && on && (
                          <span
                            className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-full px-1.5 py-1 font-bold [font-variant-numeric:tabular-nums]"
                            style={{ background: INK, color: SURFACE }}
                          >
                            {shown(d)}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex">
              {data.map((d, i) => (
                <span key={i} className="min-w-0 flex-1 truncate text-center font-medium" style={{ color: INK }}>{d.label}</span>
              ))}
            </div>
          </div>
        </div>
      );
    }

    // "sticker": flat poster bars with an ink outline and a hard edge, the
    // value in the display face on top. The picked bar keeps the chart colour
    // and the rest go quiet; with none picked each bar takes a palette colour.
    if (kind === "columns" && sticker) {
      const picked = props.highlight && data.some((d) => d.label === props.highlight) ? props.highlight : null;
      return (
        <div className={`flex flex-col ${cls}`} role="img" aria-label="Column chart" style={{ fontSize: "12px", lineHeight: 1 }}>
          <div className="flex min-h-0 flex-1 items-stretch gap-2.5 border-b-2 px-1" style={{ borderColor: INK }}>
            {data.map((d, i) => {
              const on = picked ? d.label === picked : true;
              const colour = on ? (!picked && paletteAt(i)) || "currentColor" : "var(--k-surface-alt, color-mix(in srgb, var(--k-ink, #000) 9%, var(--k-surface, #fff)))";
              const h = Math.max(6, (Math.max(Number(d.value), 0) / top) * 100);
              return (
                <div key={i} className="relative flex min-w-0 flex-1 flex-col justify-end pt-6" title={`${d.label}: ${shown(d)}`}>
                  <div className="relative w-full" style={{ height: `${h}%` }}>
                    <span
                      className="absolute inset-x-0 -top-[19px] truncate text-center [font-variant-numeric:tabular-nums]"
                      style={{ color: INK, fontFamily: "var(--k-font-display, inherit)", fontSize: "14px", letterSpacing: "0.02em" }}
                    >
                      {shown(d)}
                    </span>
                    <div
                      className="absolute inset-0 rounded-t-[8px] border-2 border-b-0"
                      style={{ background: colour, borderColor: INK, boxShadow: on ? `3px 0 0 ${INK}` : "none" }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex gap-2.5 px-1 pt-2">
            {data.map((d, i) => (
              <span key={i} className="min-w-0 flex-1 truncate text-center font-bold" style={{ color: picked && d.label !== picked ? AXIS : INK }}>{d.label}</span>
            ))}
          </div>
        </div>
      );
    }

    // "pillar": chunky glossy pillars in a soft track, for dark playful themes.
    // The picked pillar (or every pillar, when none is picked) is glossy; the
    // rest are frosted.
    if (kind === "columns" && pillar) {
      const picked = props.highlight && data.some((d) => d.label === props.highlight) ? props.highlight : null;
      return (
        <div className={`flex items-stretch gap-2 ${cls}`} role="img" aria-label="Column chart" style={{ fontSize: "11px", lineHeight: 1 }}>
          {data.map((d, i) => {
            const on = picked ? d.label === picked : true;
            const colour = (!picked && paletteAt(i)) || "currentColor";
            const h = Math.max(10, (Math.max(Number(d.value), 0) / top) * 100);
            return (
              <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                <div
                  className="flex min-h-0 w-full flex-1 flex-col justify-end rounded-[14px] px-1 pb-1 pt-6"
                  style={{ background: "color-mix(in srgb, var(--k-ink, #fff) 7%, transparent)" }}
                >
                  <div className="relative w-full flex-1">
                    <div
                      className="absolute inset-x-0 bottom-0 rounded-[11px]"
                      style={{
                        height: `${h}%`,
                        background: on
                          ? `linear-gradient(180deg, color-mix(in srgb, ${colour} 72%, white) 0%, ${colour} 46%, color-mix(in srgb, ${colour} 84%, black) 100%)`
                          : "color-mix(in srgb, var(--k-ink, #fff) 20%, transparent)",
                        boxShadow: on
                          ? `inset 0 2px 0 rgb(255 255 255 / 0.55), 0 3px 0 color-mix(in srgb, ${colour} 58%, black)`
                          : "inset 0 1px 0 rgb(255 255 255 / 0.22)",
                      }}
                    >
                      <span
                        className="absolute inset-x-0 -top-[18px] truncate text-center font-bold [font-variant-numeric:tabular-nums]"
                        style={{ color: on && picked ? colour : INK }}
                      >
                        {shown(d)}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="w-full truncate text-center font-semibold" style={{ color: on && picked ? INK : AXIS }}>{d.label}</span>
              </div>
            );
          })}
        </div>
      );
    }

    if (kind === "columns" && block) {
      // Solid blocks on a dashed grid, measured from zero: values above it in
      // the chart colour, values below it in the second palette colour.
      const hi = Math.max(...data.map((d) => Math.max(Number(d.value), d.of || 0)), 0);
      const lo = Math.min(...values, 0);
      const step = axisTicks(hi - lo || 1)[1] || 1;
      const from = Math.floor(lo / step + 1e-9) * step;
      const to = Math.max(Math.ceil(hi / step - 1e-9) * step, from + step);
      const ticks: number[] = [];
      for (let t = from; t <= to + step / 1000; t += step) ticks.push(+t.toFixed(6));
      const at = (v: number) => ((v - from) / (to - from)) * 100;
      const below = paletteAt(1) || "color-mix(in srgb, currentColor 72%, black)";
      return (
        <div className={`flex gap-3 ${cls}`} role="img" aria-label="Column chart" style={{ fontSize: "10px", lineHeight: 1 }}>
          <div className="relative w-7 shrink-0 [font-variant-numeric:tabular-nums]" style={{ color: INK, marginBottom: "30px" }}>
            {ticks.map((t) => (
              <span key={t} className="absolute left-0 translate-y-1/2 font-medium" style={{ bottom: `${at(t)}%` }}>{Math.abs(t) >= 1000 ? `${+(t / 1000).toFixed(1)}k` : compact(t)}</span>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
              {ticks.map((t) => (
                <span key={t} className="absolute inset-x-0 border-t border-dashed" style={{ bottom: `${at(t)}%`, borderColor: GRID_STRONG }} />
              ))}
              <div className="absolute inset-0 flex">
                {data.map((d, i) => {
                  const v = Number(d.value);
                  const on = !props.highlight || props.highlight === d.label;
                  const colour = !on ? "color-mix(in srgb, var(--k-ink, #000) 10%, white)" : v < 0 ? below : "currentColor";
                  const full = d.of && d.of > v && v >= 0 ? d.of : 0;
                  return (
                    <div key={i} className="relative h-full flex-1" title={`${d.label}: ${shown(d)}`}>
                      {full > 0 && (
                        <span
                          className="absolute left-1/2 w-[54%] max-w-[52px] -translate-x-1/2 rounded-[7px]"
                          style={{ bottom: `${at(0)}%`, height: `${at(full) - at(0)}%`, background: `color-mix(in srgb, ${colour} 14%, white)` }}
                        />
                      )}
                      <span
                        className="absolute left-1/2 w-[54%] max-w-[52px] -translate-x-1/2 rounded-[7px]"
                        style={{ bottom: `${at(Math.min(0, v))}%`, height: `max(${Math.abs(at(v) - at(0))}%, 5px)`, background: colour }}
                      />
                      {props.highlight && on && (
                        <span
                          className="absolute left-1/2 -translate-x-1/2 -translate-y-[6px] whitespace-nowrap font-semibold [font-variant-numeric:tabular-nums]"
                          style={{ bottom: `${at(Math.max(0, v))}%`, color: INK, fontSize: "11px" }}
                        >
                          {shown(d)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex h-[30px] items-end">
              {data.map((d, i) => (
                <span key={i} className="min-w-0 flex-1 px-0.5 text-center font-medium leading-[1.15] [overflow-wrap:anywhere] line-clamp-2" style={{ color: INK }}>{d.label}</span>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (kind === "columns") {
      return (
        <div className={`flex items-stretch gap-2 ${cls}`} role="img" aria-label="Column chart">
          {data.map((d, i) => {
            const on = !props.highlight || props.highlight === d.label;
            return (
              <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" style={{ fontSize: "10px", lineHeight: 1.1 }}>
                <span className="font-bold [font-variant-numeric:tabular-nums]" style={on ? undefined : { color: quiet }}>{shown(d)}</span>
                <div
                  className="w-full rounded-t-[3px] bg-current"
                  style={{ height: `${Math.max(2, (Math.max(0, Number(d.value)) / top) * 100)}%`, maxHeight: "calc(100% - 30px)", opacity: on ? 1 : 0.22 }}
                />
                <span className="w-full truncate text-center uppercase" style={{ color: quiet }}>{d.label}</span>
              </div>
            );
          })}
        </div>
      );
    }

    return null;
}

type ChartRow = z.infer<typeof chartProps>["data"][number];
const measured = (row: ChartRow): row is ChartRow & { value: number } => row && row.value != null && String(row.value).trim() !== "" && Number.isFinite(Number(row.value));

// Preserve gaps along the time axis. An absent observation must never turn
// into a zero or a straight line connecting the observations on either side.
function TrendChart({ rows, area, cls, ringed, block }: {
  rows: ChartRow[]; area: boolean; cls: string; ringed: boolean; block: boolean;
}) {
  const [selection, setSelection] = useState<number | null>(null);
  const data = rows.slice(-CHART_MAX_POINTS);
  const values = data.filter(measured).map(d => Number(d.value));
  if (!values.length) return null;
  const last = data.length - 1;
  const active = Math.min(selection ?? last, last);
  const item = data[active];
  const reading = measured(item) ? item.display || String(item.value) : "No data";
  const label = item?.label || String(active + 1);
  const lo = Math.min(...values, area ? 0 : Infinity);
  const hi = Math.max(...values, area ? 0 : -Infinity);
  const x = (i: number) => last ? 2 + i * 96 / last : 50;
  const y = (value: number) => hi === lo ? 50 : 92 - (value - lo) / (hi - lo) * 84;
  const groups: number[][] = [];
  data.forEach((d, i) => {
    if (!measured(d)) return;
    if (!i || !measured(data[i - 1])) groups.push([]);
    groups[groups.length - 1].push(i);
  });
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    if (bounds.width) setSelection(Math.max(0, Math.min(last, Math.round(((e.clientX - bounds.left) / bounds.width - 0.02) * last / 0.96))));
  };
  return (
    <div className={`flex min-h-32 min-w-0 flex-col gap-1 ${cls}`}>
      <div className="flex items-baseline justify-between gap-3 text-[13px] leading-tight" style={{ color: INK }}>
        <span className="min-w-0 truncate" title={label}>{label}</span>
        <span className="font-semibold tabular-nums [overflow-wrap:anywhere]">{reading}</span>
      </div>
      <div className="relative min-h-11 flex-1 cursor-crosshair touch-pan-y select-none rounded focus-visible:outline-2"
        role="slider" tabIndex={0} aria-label="Explore trend" aria-valuemin={0} aria-valuemax={last}
        aria-valuenow={active} aria-valuetext={label + ", " + reading}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
        onPointerMove={e => { if (e.pointerType === "mouse" || e.currentTarget.hasPointerCapture(e.pointerId)) pick(e); }}
        onKeyDown={e => {
          const next = e.key === "Home" ? 0 : e.key === "End" ? last
            : ["ArrowRight", "ArrowUp"].includes(e.key) ? active + 1
            : ["ArrowLeft", "ArrowDown"].includes(e.key) ? active - 1 : null;
          if (next == null) return;
          e.preventDefault();
          e.stopPropagation();
          setSelection(Math.min(last, Math.max(0, next)));
        }}>
        {(ringed || block) && [25, 50, 75].map(t => <span key={t}
          className={`absolute inset-x-0 border-t ${block ? "border-dashed" : ""}`}
          style={{ top: t + "%", borderColor: block ? GRID_STRONG : GRID }} />)}
        {lo < 0 && hi > 0 && <span className="absolute inset-x-0 border-t border-current opacity-40" style={{ top: y(0) + "%" }}/>}
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          {groups.map(group => {
            const path = group.map((i, j) => (j ? "L" : "M") + x(i) + " " + y(Number(data[i].value))).join(" ");
            return <React.Fragment key={group[0]}>
              {area && <path d={path + " L" + x(group[group.length - 1]) + " " + y(0) + " L" + x(group[0]) + " " + y(0) + " Z"} fill="currentColor" fillOpacity={0.12} />}
              <path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </React.Fragment>;
          })}
        </svg>
        {groups.filter(g => g.length === 1).map(([i]) => <span key={i}
          className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
          style={{ left: x(i) + "%", top: y(Number(data[i].value)) + "%" }} />)}
        <span className="absolute inset-y-0 border-l border-dashed border-current opacity-40" style={{ left: x(active) + "%" }} />
        {measured(item) && <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
          style={{ left: x(active) + "%", top: y(Number(item.value)) + "%", border: "2px solid " + SURFACE }} />}
      </div>
      <div className="flex justify-between gap-2 text-[11px] leading-tight" style={{ color: ringed || block ? INK : AXIS }}>
        {trendLabels(data.length).map(i => <span key={i} className="min-w-0 truncate">{data[i]?.label}</span>)}
      </div>
      {rows.length > data.length && <span className="text-[11px]" style={{ color: INK }}>Last {data.length} of {rows.length} points</span>}
    </div>
  );
}
/** The most columns, slices or dots one chart shows, and the most points on a trend or heat grid. */
const CHART_MAX_COLUMNS = 12;
const CHART_MAX_POINTS = 120;
const TREND_MAX_LABELS = 8;
/** Which points of a trend carry a label under the axis: all of a short one, an even spread of a long one (first and last always). */
function trendLabels(n: number): number[] {
  if (n <= TREND_MAX_LABELS) return Array.from({ length: n }, (_, i) => i);
  return [...new Set(Array.from({ length: TREND_MAX_LABELS }, (_, k) => Math.round((k * (n - 1)) / (TREND_MAX_LABELS - 1))))];
}

export const CANVAS_COMPONENTS = [Box, Txt, Img, Icon, Input, Columns, Details, Rail, Segments, Bar, Ring, Chart, Ticker];
export const CANVAS_NAMES = new Set(CANVAS_COMPONENTS.map((c) => c.name));
