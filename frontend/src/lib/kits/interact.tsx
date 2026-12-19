"use client";

/**
 * Interaction primitives: the ways a person acts on an app beyond a tap.
 *
 * Each one is general and knows nothing about any particular app. Drag and
 * DropArea move a value from one place to another (a card to a column, a song up
 * a list, a piece to a square); Keys runs Actions from the keyboard; Editor is
 * a place to write formatted notes; Panes puts two panes side by side; Popup
 * shows a panel over the app while a condition holds. What
 * they do is always an Action the model wrote, so the app's rules stay in the
 * program, in state, where the assistant can read them.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod/v4";
import { defineComponent, useSetFieldValue, useTriggerAction } from "@openuidev/react-lang";
import { useDS, usePreview } from "../openui-context";
import { cleanClasses, InsideTapContext, useFormField, useStateValue } from "../openui-canvas";
import { K, useWidth } from "./shared";

type Plan = Parameters<ReturnType<typeof useTriggerAction>>[2];
const isPlan = (v: unknown): v is Plan => !!v && typeof v === "object";

// ============================================================================
// Drag and Drop
// ============================================================================

// The drop zone under the pointer, found by attribute so any element can be one.
const zoneAt = (x: number, y: number): HTMLElement | null => {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  return el ? (el.closest("[data-forma-drop]") as HTMLElement | null) : null;
};

export const Drag = defineComponent({
  name: "Drag",
  description:
    'Makes its children something the person can pick up and drop on a DropArea (with a mouse or a finger). value is what it carries, usually a record\'s id; at the moment it is picked up it is written to the state variable named by as (default "dragged"), so the DropArea\'s Action reads $dragged. A tap that does not move still reaches a tappable child. cls styles the wrapper.',
  props: z.object({
    children: z.array(z.any()).optional(),
    value: z.any(),
    as: z.string().optional(),
    cls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const setField = useSetFieldValue();
    const ref = useRef<HTMLDivElement | null>(null);
    const [lifted, setLifted] = useState(false);
    const live = useRef({ value: props.value, as: props.as });
    live.current = { value: props.value, as: props.as };
    const cls = cleanClasses(props.cls, ds);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const el = ref.current;
      if (!el) return;
      const sx = e.clientX;
      const sy = e.clientY;
      let dragging = false;
      let over: HTMLElement | null = null;
      // A finger picks a thing up by holding it still for a moment; a swipe still scrolls the page.
      // A mouse or pen picks it up as soon as it moves.
      const touch = e.pointerType === "touch";
      let hold: number | undefined;
      const noScroll = (t: TouchEvent) => t.preventDefault();
      const lift = () => {
        dragging = true;
        setLifted(true);
        if (touch) window.addEventListener("touchmove", noScroll, { passive: false });
        const name = String(live.current.as || "dragged").replace(/^\$/, "");
        setField(undefined, "control", `$${name}`, live.current.value);
      };
      if (touch) hold = window.setTimeout(lift, 260);
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        if (!dragging) {
          if (Math.hypot(dx, dy) < (touch ? 10 : 6)) return;
          if (touch) {
            // Moved before the hold: this is a scroll, not a pick-up.
            window.clearTimeout(hold);
            cleanup();
            return;
          }
          lift();
        }
        ev.preventDefault();
        el.style.transform = `translate(${dx}px, ${dy}px) rotate(1.5deg)`;
        const zone = zoneAt(ev.clientX, ev.clientY);
        if (zone !== over) {
          over?.dispatchEvent(new CustomEvent("forma-leave"));
          zone?.dispatchEvent(new CustomEvent("forma-over"));
          over = zone;
        }
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("touchmove", noScroll);
      };
      const end = (ev: PointerEvent) => {
        window.clearTimeout(hold);
        cleanup();
        if (!dragging) return;
        el.style.transform = "";
        setLifted(false);
        over?.dispatchEvent(new CustomEvent("forma-leave"));
        const zone = ev.type === "pointerup" ? zoneAt(ev.clientX, ev.clientY) : null;
        zone?.dispatchEvent(new CustomEvent("forma-drop"));
        // The click that follows a drag is not a tap.
        const swallow = (c: MouseEvent) => {
          c.stopPropagation();
          c.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 60);
      };
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    };

    return (
      <div
        ref={ref}
        onPointerDown={onPointerDown}
        className={cls}
        style={{
          // Panning stays with the browser until a hold lifts the item (see onPointerDown).
          touchAction: "manipulation",
          cursor: lifted ? "grabbing" : "grab",
          position: "relative",
          zIndex: lifted ? 50 : undefined,
          // Not hit-tested while carried, so the zone underneath is found.
          pointerEvents: lifted ? "none" : undefined,
          boxShadow: lifted ? "0 12px 28px rgb(0 0 0 / 0.22)" : undefined,
          transition: lifted ? "box-shadow 120ms" : "transform 160ms ease, box-shadow 160ms",
          userSelect: "none",
        }}
      >
        {renderNode(props.children || [])}
      </div>
    );
  },
});

export const DropArea = defineComponent({
  name: "DropArea",
  description:
    'A place a Drag can be dropped on: a column of a board, a slot, a square, a bin, or one item of a list (to drop before it). action runs when something is dropped here, and reads what was carried from $dragged (or the as name the Drag gave): Action([@Set($tasks, @Patch($tasks, @Find($tasks, $dragged, "id"), "status", "done"))]). While something is held over it, it is outlined, or styled with overCls. children and cls as in Box.',
  props: z.object({
    children: z.array(z.any()).optional(),
    cls: z.string().optional(),
    action: z.any(),
    overCls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const trigger = useTriggerAction();
    const ref = useRef<HTMLDivElement | null>(null);
    const [over, setOver] = useState(false);
    const plan = useRef(props.action);
    plan.current = props.action;
    useEffect(() => {
      const el = ref.current;
      if (!el) return;
      const on = () => setOver(true);
      const off = () => setOver(false);
      const drop = () => {
        setOver(false);
        if (isPlan(plan.current)) void trigger("", undefined, plan.current);
      };
      el.addEventListener("forma-over", on);
      el.addEventListener("forma-leave", off);
      el.addEventListener("forma-drop", drop);
      return () => {
        el.removeEventListener("forma-over", on);
        el.removeEventListener("forma-leave", off);
        el.removeEventListener("forma-drop", drop);
      };
    }, [trigger]);
    const cls = cleanClasses(props.cls, ds);
    const overCls = props.overCls ? cleanClasses(props.overCls, ds) : "";
    return (
      <div
        ref={ref}
        data-forma-drop=""
        className={`${cls} ${over && overCls ? overCls : ""}`}
        style={over && !overCls ? { outline: `2px dashed ${K.accent}`, outlineOffset: 3 } : undefined}
      >
        {renderNode(props.children || [])}
      </div>
    );
  },
});

// ============================================================================
// Keys
// ============================================================================

const keyName = (e: KeyboardEvent): string[] => {
  const k = e.key === " " ? "Space" : e.key;
  return k.length === 1 ? [k, k.toLowerCase(), k.toUpperCase()] : [k];
};

export const Keys = defineComponent({
  name: "Keys",
  description:
    'Runs Actions from the keyboard while on is true (default true): keys maps a key to an Action, {ArrowUp: Action([...]), ArrowLeft: ..., Space: ..., Enter: ..., Escape: ..., a: ...}. Key names are the browser\'s (ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Enter, Escape, Backspace, Space, Tab, a letter or digit). Ignored while the person types in a field. It draws nothing, but like every element it must be in a children list to exist. Always give the same Actions buttons too: a phone has no keyboard.',
  props: z.object({ keys: z.any(), on: z.any().optional() }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const map = useRef(props.keys);
    map.current = props.keys;
    const preview = usePreview();
    const on = !preview && (props.on === undefined || props.on === null ? true : Boolean(props.on) && props.on !== "0" && props.on !== "false");
    useEffect(() => {
      if (!on) return;
      const handler = (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
        const t = e.target as HTMLElement | null;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        const keys = map.current && typeof map.current === "object" ? (map.current as Record<string, unknown>) : {};
        for (const name of keyName(e)) {
          const p = keys[name];
          if (isPlan(p)) {
            // A key the app maps is the app's, even while one of its buttons has focus:
            // Space starts the music instead of pressing the last pad again.
            e.preventDefault();
            e.stopPropagation();
            void trigger("", undefined, p);
            return;
          }
        }
      };
      window.addEventListener("keydown", handler, true);
      return () => window.removeEventListener("keydown", handler, true);
    }, [on, trigger]);
    return null;
  },
});

// ============================================================================
// Editor: formatted notes
// ============================================================================

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Inline marks in already-escaped text: **bold**, *italic*, `code`, [link](https://...). */
function inline(s: string): string {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

/** A small, safe markdown: headings, lists, checklists, quotes, rules, paragraphs. No raw HTML gets through. */
export function markdownHtml(src: string): string {
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  String(src || "")
    .split("\n")
    .forEach((raw, lineNo) => {
      const line = esc(raw);
      let m: RegExpMatchArray | null;
      if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
        close();
        out.push(`<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`);
      } else if ((m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
        if (list !== "ul") {
          close();
          out.push('<ul data-check="">');
          list = "ul";
        }
        const done = m[1] !== " ";
        out.push(`<li data-line="${lineNo}" data-done="${done ? 1 : 0}"><span data-box="">${done ? "✓" : ""}</span><span>${inline(m[2])}</span></li>`);
      } else if ((m = line.match(/^\s*[-*]\s+(.*)$/))) {
        if (list !== "ul") {
          close();
          out.push("<ul>");
          list = "ul";
        }
        out.push(`<li>${inline(m[1])}</li>`);
      } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
        if (list !== "ol") {
          close();
          out.push("<ol>");
          list = "ol";
        }
        out.push(`<li>${inline(m[1])}</li>`);
      } else if ((m = line.match(/^&gt;\s?(.*)$/))) {
        close();
        out.push(`<blockquote>${inline(m[1])}</blockquote>`);
      } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        close();
        out.push("<hr/>");
      } else if (line.trim() === "") {
        close();
      } else {
        close();
        out.push(`<p>${inline(line)}</p>`);
      }
    });
  close();
  return out.join("");
}

const EDITOR_CSS = `
.forma-md h3{font-size:1.25em;font-weight:700;margin:.6em 0 .3em}
.forma-md h4{font-size:1.1em;font-weight:700;margin:.6em 0 .3em}
.forma-md h5{font-size:1em;font-weight:700;margin:.5em 0 .2em}
.forma-md p{margin:.35em 0;line-height:1.55}
.forma-md ul{list-style:disc;padding-left:1.3em;margin:.35em 0}
.forma-md ol{list-style:decimal;padding-left:1.3em;margin:.35em 0}
.forma-md ul[data-check]{list-style:none;padding-left:0}
.forma-md li{margin:.15em 0;line-height:1.5}
.forma-md li[data-line]{display:flex;gap:.5em;align-items:flex-start;cursor:pointer}
.forma-md li[data-done="1"]>span:last-child{text-decoration:line-through;opacity:.55}
.forma-md [data-box]{flex:none;width:1.05em;height:1.05em;margin-top:.2em;border:1.5px solid currentColor;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:.75em;opacity:.8}
.forma-md blockquote{border-left:3px solid currentColor;opacity:.75;padding-left:.7em;margin:.4em 0}
.forma-md code{font-family:ui-monospace,monospace;font-size:.9em;padding:.05em .3em;border-radius:4px;background:rgb(127 127 127/.15)}
.forma-md a{text-decoration:underline}
.forma-md hr{border:0;border-top:1px solid rgb(127 127 127/.3);margin:.7em 0}
`;

type Mark = { label: string; title: string; wrap?: [string, string]; line?: string };
const MARKS: Mark[] = [
  { label: "B", title: "Bold", wrap: ["**", "**"] },
  { label: "I", title: "Italic", wrap: ["*", "*"] },
  { label: "H", title: "Heading", line: "## " },
  { label: "•", title: "List", line: "- " },
  { label: "☐", title: "Checklist", line: "- [ ] " },
];

export const Editor = defineComponent({
  name: "Editor",
  description:
    'A place to write and keep formatted notes: a toolbar (bold, italic, heading, list, checklist) and a Write / Read switch. Its text, in markdown, is the state variable $name, so the app and you can read it, add to it (@Set($notes, $notes + "\\n- " + $draft)) or fill it; in Read mode a checklist item is ticked by tapping it. rows sets the height of the writing area (default 8). Use it wherever the person writes more than a line.',
  props: z.object({
    name: z.string(),
    placeholder: z.string().optional(),
    rows: z.number().optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const publish = useFormField(props.name);
    const held = useStateValue(props.name);
    const area = useRef<HTMLTextAreaElement | null>(null);
    const [text, setText] = useState(() => (typeof held === "string" ? held : ""));
    const [reading, setReading] = useState(() => typeof held === "string" && held.trim() !== "");
    const last = useRef(text);
    useEffect(() => {
      if (typeof held !== "string" || held === last.current) return;
      last.current = held;
      setText(held);
    }, [held]);
    const change = (v: string) => {
      last.current = v;
      setText(v);
      publish(v);
    };
    const apply = (m: Mark) => {
      const el = area.current;
      setReading(false);
      if (!el) return change(text + (m.line ? `\n${m.line}` : `${m.wrap![0]}${m.wrap![1]}`));
      const a = el.selectionStart ?? text.length;
      const b = el.selectionEnd ?? a;
      let next: string;
      let caret: number;
      if (m.wrap) {
        next = text.slice(0, a) + m.wrap[0] + text.slice(a, b) + m.wrap[1] + text.slice(b);
        caret = b + m.wrap[0].length + (a === b ? 0 : m.wrap[1].length);
      } else {
        const start = text.lastIndexOf("\n", a - 1) + 1;
        next = text.slice(0, start) + m.line + text.slice(start);
        caret = b + m.line!.length;
      }
      change(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    };
    const html = useMemo(() => markdownHtml(text), [text]);
    const rows = Math.max(3, Math.min(30, Number(props.rows) || 8));
    const cls = cleanClasses(props.cls, ds);
    const btn = "px-2 h-7 min-w-7 inline-flex items-center justify-center text-[13px] font-semibold cursor-pointer";
    return (
      <div className={cls || "w-full"} style={{ border: `1px solid ${K.line}`, borderRadius: K.radius, background: K.surface, color: K.ink, overflow: "hidden" }}>
        <style>{EDITOR_CSS}</style>
        <div className="flex items-center gap-1 px-1.5 py-1" style={{ borderBottom: `1px solid ${K.line}`, background: K.alt }}>
          {MARKS.map((m) => (
            <button key={m.title} type="button" title={m.title} aria-label={m.title} onClick={() => apply(m)} className={btn} style={{ borderRadius: 6, fontStyle: m.label === "I" ? "italic" : undefined }}>
              {m.label}
            </button>
          ))}
          <span className="flex-1" />
          <div className="flex p-0.5" style={{ borderRadius: 999, background: K.surface, border: `1px solid ${K.line}` }}>
            {(["Write", "Read"] as const).map((mode) => {
              const on = (mode === "Read") === reading;
              return (
                <button key={mode} type="button" onClick={() => setReading(mode === "Read")} className="px-2.5 h-6 text-[12px] font-semibold cursor-pointer" style={{ borderRadius: 999, background: on ? K.ink : "transparent", color: on ? K.onInk : K.muted }}>
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
        {reading ? (
          <div
            className="forma-md px-3 py-2 text-[15px] overflow-auto"
            style={{ minHeight: rows * 22, maxHeight: rows * 44 }}
            onClick={(e) => {
              const li = (e.target as HTMLElement).closest("li[data-line]") as HTMLElement | null;
              if (!li) return;
              const n = Number(li.dataset.line);
              const lines = text.split("\n");
              lines[n] = lines[n].replace(/\[( |x|X)\]/, (_w, c) => (c === " " ? "[x]" : "[ ]"));
              change(lines.join("\n"));
            }}
            dangerouslySetInnerHTML={{ __html: html || `<p style="opacity:.5">${esc(props.placeholder || "Nothing written yet.")}</p>` }}
          />
        ) : (
          <textarea
            ref={area}
            value={text}
            rows={rows}
            placeholder={props.placeholder || "Write here…"}
            aria-label={props.placeholder || props.name}
            onChange={(e) => change(e.target.value)}
            className="block w-full resize-y bg-transparent px-3 py-2 text-[15px] leading-relaxed outline-none"
            style={{ color: "inherit" }}
          />
        )}
      </div>
    );
  },
});

// ============================================================================
// Panes: two panes side by side
// ============================================================================

export const Panes = defineComponent({
  name: "Panes",
  description:
    "Two panes side by side, with a handle between them the person can drag to resize: the main thing on one side (a video, a board, a document) and what works on it on the other (notes, a list, an editor). children are exactly two elements. ratio is the first pane's share of the width (0.25 to 0.75, default 0.62). Where there is no room (under about 640px wide, as on a phone) the panes stack, first on top.",
  props: z.object({
    children: z.array(z.any()),
    ratio: z.number().optional(),
    cls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const [ref, width] = useWidth<HTMLDivElement>(800);
    const start = Math.max(0.25, Math.min(0.75, Number(props.ratio) || 0.62));
    const [ratio, setRatio] = useState(start);
    const kids = (props.children || []).slice(0, 2);
    const stacked = width < 640;
    const cls = cleanClasses(props.cls, ds);
    const onHandle = (e: React.PointerEvent) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      e.preventDefault();
      const move = (ev: PointerEvent) => setRatio(Math.max(0.25, Math.min(0.75, (ev.clientX - box.left) / box.width)));
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };
    return (
      <div ref={ref} className={`${cls} w-full`} style={{ display: "flex", flexDirection: stacked ? "column" : "row", gap: stacked ? 16 : 0, alignItems: "stretch" }}>
        <div style={{ flex: stacked ? "none" : `0 0 calc(${ratio * 100}% - 8px)`, minWidth: 0 }}>{renderNode(kids[0] ?? null)}</div>
        {!stacked && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panes"
            onPointerDown={onHandle}
            className="group flex w-4 flex-none cursor-col-resize items-stretch justify-center"
            style={{ touchAction: "none" }}
          >
            <span className="w-px transition-colors group-hover:w-0.5" style={{ background: K.line }} />
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>{renderNode(kids[1] ?? null)}</div>
      </div>
    );
  },
});


// ============================================================================
// Popup
// ============================================================================

/** True for the values a condition can take when it means "yes". */
const truthy = (v: unknown) => !(v === undefined || v === null || v === false || v === 0 || v === "" || v === "0" || v === "false");

export const Popup = defineComponent({
  name: "Popup",
  description:
    "A panel shown over the app while `open` is true, with the app dimmed behind it: the place for the details of one item, a form to add or edit something, or a confirmation. It is part of the screen like anything else: open it by setting state (a tap that does @Set($openId, item.id)), and give `close` the Action that undoes that (@Set($openId, \"\")); the person closes it with the ✕, Escape or a tap outside, which all run `close`. children are what the panel shows; title is its heading; size is \"sm\" (420px), \"md\" (560px, default) or \"lg\" (760px).",
  props: z.object({
    children: z.array(z.any()),
    open: z.any(),
    close: z.any().optional(),
    title: z.string().optional(),
    size: z.enum(["sm", "md", "lg"]).optional(),
    cls: z.string().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const trigger = useTriggerAction();
    const preview = usePreview();
    const open = !preview && truthy(props.open);
    const anchor = useRef<HTMLSpanElement | null>(null);
    const [host, setHost] = useState<HTMLElement | null>(null);
    const close = () => {
      if (isPlan(props.close)) void trigger("", undefined, props.close);
    };
    const closeRef = useRef(close);
    closeRef.current = close;

    // Drawn into the board panel (or the page), not inside the app: the app's
    // frame clips what overflows it, and a popup must cover what the person sees.
    useEffect(() => {
      if (!open) return;
      setHost((anchor.current?.closest("[data-popup-host]") as HTMLElement | null) || document.body);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          closeRef.current();
        }
      };
      window.addEventListener("keydown", onKey, true);
      return () => window.removeEventListener("keydown", onKey, true);
    }, [open]);

    if (!open) return <span ref={anchor} hidden />;
    const width = props.size === "sm" ? 420 : props.size === "lg" ? 760 : 560;
    const inPage = host === document.body;
    const vars = (ds as unknown as { cssVars?: Record<string, string> }).cssVars || {};
    const font = ds.fonts?.body || ds.fonts?.sans;
    const panel = (
      <div
        className={`${inPage ? "fixed" : "absolute"} inset-0 z-[70] flex items-center justify-center p-4`}
        style={{ ...(vars as React.CSSProperties), fontFamily: font, background: "rgb(17 17 19 / 0.42)", animation: "forma-popup-fade 140ms ease-out" }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <style>{`@keyframes forma-popup-fade{from{opacity:0}to{opacity:1}}@keyframes forma-popup-rise{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:none}}`}</style>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={props.title || "Details"}
          className={cleanClasses(props.cls, ds) || "bg-base-white"}
          style={{
            width,
            maxWidth: "100%",
            maxHeight: "calc(100% - 16px)",
            overflowY: "auto",
            borderRadius: "var(--r-2xl, 20px)",
            padding: 24,
            boxShadow: "0 24px 64px -12px rgb(17 17 19 / 0.35), 0 2px 6px rgb(17 17 19 / 0.08)",
            animation: "forma-popup-rise 180ms cubic-bezier(0.22,1,0.36,1)",
            position: "relative",
          }}
        >
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            className="absolute top-3 right-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition hover:bg-black/5"
            style={{ color: "inherit", opacity: 0.7, fontSize: 18, lineHeight: 1 }}
          >
            ×
          </button>
          {props.title && (
            <div style={{ fontFamily: ds.fonts?.display || font, fontSize: 19, fontWeight: 600, paddingRight: 36, marginBottom: 14 }}>{props.title}</div>
          )}
          <InsideTapContext.Provider value={false}>
            <div className="flex flex-col gap-3">{(props.children || []).map((c, i) => <React.Fragment key={i}>{renderNode(c)}</React.Fragment>)}</div>
          </InsideTapContext.Provider>
        </div>
      </div>
    );
    return (
      <>
        <span ref={anchor} hidden />
        {host ? createPortal(panel, host) : null}
      </>
    );
  },
});

export const INTERACT_COMPONENTS = [Drag, DropArea, Keys, Editor, Panes, Popup];
