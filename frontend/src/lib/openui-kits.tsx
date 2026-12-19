"use client";

/**
 * Component kits.
 *
 * A kit is a group of ready-made components for one job (form controls, a
 * map, a diagram, a formula, a video). Two things let the number of kits grow
 * without limit:
 *
 * 1. They are not in the model's standing prompt. The prompt carries one line
 *    per kit; the server adds a kit's full signatures only to a request that
 *    needs it (see backend/src/services/kits.js). A hundred kits cost the
 *    same per request as six.
 *
 * 2. They are styled only through the semantic variables below, never through
 *    a design system's own token names. A design system names which of its
 *    tokens plays each part once (tokens.roles.semantic), and every kit
 *    component follows. Adding a design system never means restyling kits.
 *
 *    --k-ink        main text and strokes        --k-surface      card surface
 *    --k-ink-muted  quiet text                    --k-surface-alt  inset surface
 *    --k-on-ink     text on an ink-filled shape   --k-line         borders, grid lines
 *    --k-accent     the one accent colour         --k-radius       control corner radius
 *    --k-font-display  headline face
 */

import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { defineComponent, useGetFieldValue, useSetFieldValue } from "@openuidev/react-lang";
import katex from "katex";
import "katex/dist/katex.min.css";
import "leaflet/dist/leaflet.css";
import { useDS, usePreview } from "./openui-context";
import { cleanClasses, useControl, useFormField } from "./openui-canvas";
import { Plot, Figure } from "./kits/math";
import { Diagram, Sequence } from "./kits/diagram";
import { PlaceMap } from "./kits/place-map";
import { Records } from "./kits/records";
import { Forecast } from "./kits/forecast";
import { LiveResults } from "./kits/research";
import { StoryDeck, RangeLens, ImageReveal } from "./kits/visuals";
import { HardwareRange, Meter, Scope } from "./kits/instruments";
import { ChessBoard, Timer, Ask, Every } from "./kits/apps";
import { Drag, DropArea, Keys, Editor, Panes, Popup } from "./kits/interact";
import { Wave, Play } from "./kits/sound";

const K = {
  ink: "var(--k-ink, currentColor)",
  muted: "var(--k-ink-muted, color-mix(in srgb, currentColor 60%, transparent))",
  onInk: "var(--k-on-ink, #fff)",
  surface: "var(--k-surface, #fff)",
  alt: "var(--k-surface-alt, rgb(0 0 0 / 0.05))",
  line: "var(--k-line, rgb(0 0 0 / 0.14))",
  accent: "var(--k-accent, currentColor)",
  radius: "var(--k-radius, 8px)",
  display: "var(--k-font-display, inherit)",
};

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.02em",
  textTransform: "uppercase",
  color: K.ink,
  lineHeight: 1.2,
};

function Field({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      {label ? <span style={labelStyle}>{label}</span> : null}
      {children}
    </div>
  );
}

export type KitDef = {
  id: string;
  title: string;
  /** One line for the model: when this kit is the right tool. */
  when: string;
  /** Words in a request that mean this kit is probably needed. */
  keywords: string[];
  /** Regular expressions (case ignored) that mean the same, for what no word list can cover: a number with a unit, an equation. */
  patterns?: string[];
  notes?: string[];
  /** Kits this one is never used without: they are loaded with it (a task board is an app). */
  requires?: string[];
  // Each component has its own prop type; the registry only needs name and schema.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  components: any[];
};

// ============================================================================
// forms
// ============================================================================

const Choice = defineComponent({
  name: "Choice",
  description:
    "Pick from options. kind \"radio\" (one, as rows), \"checkbox\" (several, as rows) or \"chips\" (one or several, as pills in a row; set multi for several). name is the field name a Box prompt reads as {name}. value preselects.",
  props: z.object({
    name: z.string(),
    options: z.array(z.string()),
    kind: z.enum(["radio", "checkbox", "chips"]).optional(),
    label: z.string().optional(),
    value: z.string().optional(),
    multi: z.boolean().optional(),
  }),
  component: ({ props }) => {
    const kind = props.kind || "radio";
    const many = kind === "checkbox" || (kind === "chips" && !!props.multi);
    const [picked, setPicked] = useControl<string[]>(props.name, props.value ? [props.value] : [], {
      text: (p) => p.join(", "),
      read: (held) => String(held).split(/,\s*/).filter(Boolean),
    });
    const toggle = (o: string) =>
      setPicked((p) => (many ? (p.includes(o) ? p.filter((x) => x !== o) : [...p, o]) : [o]));
    const options = (props.options || []).slice(0, 24);
    const ds = useDS();
    // A design system may finish the chips itself (roles.controls).
    const chipCls = cleanClasses(ds.roles?.controls?.chip, ds);
    const chipOnCls = cleanClasses(ds.roles?.controls?.chipOn, ds) || chipCls;
    if (kind === "chips") {
      return (
        <Field label={props.label}>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => {
              const on = picked.includes(o);
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(o)}
                  className={chipCls ? `cursor-pointer transition ${on ? chipOnCls : chipCls}` : "h-9 cursor-pointer px-3.5 transition"}
                  style={chipCls ? undefined : {
                    borderRadius: 999,
                    border: `1.5px solid ${on ? K.ink : K.line}`,
                    background: on ? K.ink : K.surface,
                    color: on ? K.onInk : K.ink,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {o}
                </button>
              );
            })}
          </div>
        </Field>
      );
    }
    return (
      <Field label={props.label}>
        <div className="flex flex-col gap-2" role={many ? "group" : "radiogroup"}>
          {options.map((o) => {
            const on = picked.includes(o);
            return (
              <button
                key={o}
                type="button"
                role={many ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => toggle(o)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3 text-left transition"
                style={{
                  borderRadius: K.radius,
                  border: `1.5px solid ${on ? K.ink : K.line}`,
                  background: K.surface,
                  color: K.ink,
                  fontSize: 14,
                }}
              >
                <span
                  className="flex h-[18px] w-[18px] shrink-0 items-center justify-center"
                  style={{ borderRadius: many ? 4 : 999, border: `1.5px solid ${on ? K.ink : K.muted}`, background: on ? K.ink : "transparent" }}
                >
                  {on ? <span style={{ width: 8, height: 8, borderRadius: many ? 2 : 999, background: K.onInk }} /> : null}
                </span>
                <span className="min-w-0 flex-1">{o}</span>
              </button>
            );
          })}
        </div>
      </Field>
    );
  },
});

const Select = defineComponent({
  name: "Select",
  description: "Dropdown for one choice out of many (more than six options). name is read by a Box prompt as {name}.",
  props: z.object({
    name: z.string(),
    options: z.array(z.string()),
    label: z.string().optional(),
    placeholder: z.string().optional(),
  }),
  component: ({ props }) => {
    const [picked, setPicked] = useControl<string>(props.name, "", { text: (v) => v, read: (held) => String(held) });
    return (
      <Field label={props.label}>
        <select
          value={(props.options || []).includes(picked) ? picked : ""}
          onChange={(e) => setPicked(e.target.value)}
          className="h-11 w-full cursor-pointer px-3 outline-none"
          style={{ borderRadius: K.radius, border: `1.5px solid ${K.line}`, background: K.surface, color: K.ink, fontSize: 14 }}
        >
          <option value="" disabled>
            {props.placeholder || "Choose"}
          </option>
          {(props.options || []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </Field>
    );
  },
});

type SliderProps = { name: string; min: number; max: number; value?: number; step?: number; label?: string; unit?: string; hardware?: "dial" | "fader" | "slider"; at?: number };

/** How a range control is drawn, whatever it is bound to. */
function SliderFace({ props, v, setV }: { props: SliderProps; v: number; setV: (n: number) => void }) {
  const unit = props.unit || "";
  const figure = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(v);
  const shown = /^[£$€₹]/.test(unit) ? `${unit}${figure}` : `${figure}${unit ? ` ${unit}` : ""}`;
  const ds = useDS();
  const kind = props.hardware ?? (ds.raw.slug === "skeuomorphism" ? "dial" : "slider");
  if (kind !== "slider") return <HardwareRange kind={kind} label={props.label || props.name} shown={shown}
    value={v} min={props.min} max={props.max} change={setV} step={props.step && props.step>0 ? props.step : 1}/>;
  return (
    <Field label={props.label}>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step || 1}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
          className="h-1.5 min-w-0 flex-1 cursor-pointer"
          style={{ accentColor: K.ink }}
        />
        <span className="shrink-0 text-right [font-variant-numeric:tabular-nums]" style={{ minWidth: 64, fontFamily: K.display, fontWeight: 900, fontSize: 18, color: K.ink }}>
          {shown}
        </span>
      </div>
    </Field>
  );
}

function NamedSlider({ props }: { props: SliderProps }) {
  const [v, setV] = useControl<number>(props.name, props.value ?? props.min, {
    text: (n) => String(n),
    typed: (n) => n,
    read: (held) => (Number.isFinite(Number(held)) ? Number(held) : undefined),
  });
  return <SliderFace props={props} v={v} setV={setV} />;
}

/** One position of a list: the control reads that item and writes a copy of the list with it changed. */
function ListSlider({ props }: { props: SliderProps }) {
  const get = useGetFieldValue();
  const setField = useSetFieldValue();
  const at = Math.max(0, Math.min(4095, Math.floor(Number(props.at) || 0)));
  const held = get(undefined, `$${props.name}`);
  const item = Array.isArray(held) ? Number(held[at]) : NaN;
  const v = Number.isFinite(item) ? item : props.value ?? props.min;
  const setV = (n: number) => {
    const now = get(undefined, `$${props.name}`);
    const list = Array.isArray(now) ? [...now] : [];
    while (list.length < at) list.push(props.value ?? props.min);
    list[at] = n;
    setField(undefined, "control", `$${props.name}`, list);
  };
  return <SliderFace props={props} v={v} setV={setV} />;
}

const Slider = defineComponent({
  name: "Slider",
  description: "A number picked on a range (budget, quantity, days). Shows the current value with its unit. name is read by a Box prompt as {name}.",
  props: z.object({
    name: z.string(),
    min: z.number(),
    max: z.number(),
    value: z.number().optional(),
    step: z.number().optional(),
    label: z.string().optional(),
    unit: z.string().optional().describe("Printed after the value, or before it when it is a currency sign"),
    hardware: z.enum(["dial", "fader", "slider"]).optional(),
    at: z.number().optional().describe("When $name is a list of numbers, the position this control reads and writes: one control edits the chosen item (at: $selected), or one control per item inside @Each (at: i). The list must be declared in full."),
  }),
  component: ({ props }) => (props.at === undefined || props.at === null ? <NamedSlider props={props} /> : <ListSlider props={props} />),
});

const Toggle = defineComponent({
  name: "Toggle",
  description: "An on/off switch with its label and an optional line of help. name is read by a Box prompt as {name} (\"on\" or \"off\").",
  props: z.object({ name: z.string(), label: z.string(), on: z.boolean().optional(), help: z.string().optional(), hardware: z.enum(["rocker","switch"]).optional() }),
  component: ({ props }) => {
    const [on, setOn] = useControl<boolean>(props.name, !!props.on, {
      text: (b) => (b ? "on" : "off"),
      typed: (b) => (b ? 1 : 0),
      read: (held) => held === 1 || held === "1" || held === "on" || held === true,
    });
    const ds = useDS();
    if ((props.hardware ?? (ds.raw.slug === "skeuomorphism" ? "rocker" : "switch")) === "rocker")
      return <button type="button" className="hw-rocker" role="switch" aria-checked={on} onClick={()=>setOn(!on)}>
        <i aria-hidden/><span>{props.label}<small>{props.help}</small></span><b>{on?"ON":"OFF"}</b>
      </button>;
    return (
      <button type="button" role="switch" aria-checked={on} onClick={() => setOn(!on)} className="flex w-full cursor-pointer items-center gap-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block" style={{ fontSize: 14, fontWeight: 600, color: K.ink }}>{props.label}</span>
          {props.help ? <span className="block" style={{ fontSize: 12, color: K.muted }}>{props.help}</span> : null}
        </span>
        <span className="relative h-6 w-11 shrink-0 transition" style={{ borderRadius: 999, background: on ? K.ink : K.line }}>
          <span className="absolute top-0.5 h-5 w-5 transition-all" style={{ left: on ? 22 : 2, borderRadius: 999, background: K.onInk }} />
        </span>
      </button>
    );
  },
});

const TextArea = defineComponent({
  name: "TextArea",
  description: "Several lines of free text (a message, feedback, notes). name is read by a Box prompt as {name}.",
  props: z.object({ name: z.string(), placeholder: z.string().optional(), label: z.string().optional(), rows: z.number().optional() }),
  component: ({ props }) => {
    const [text, setText] = useControl<string>(props.name, "", { text: (v) => v, read: (held) => String(held) });
    return (
      <Field label={props.label}>
        <textarea
          rows={Math.min(10, Math.max(2, props.rows || 4))}
          placeholder={props.placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full resize-y px-3 py-2.5 outline-none"
          style={{ borderRadius: K.radius, border: `1.5px solid ${K.line}`, background: K.surface, color: K.ink, fontSize: 14, lineHeight: 1.45 }}
        />
      </Field>
    );
  },
});

const Rating = defineComponent({
  name: "Rating",
  description: "Stars. With name it is an input (read as {name}); without name it displays value, which may be fractional (4.6).",
  props: z.object({ value: z.number().optional(), max: z.number().optional(), name: z.string().optional(), label: z.string().optional() }),
  component: ({ props }) => {
    const max = Math.min(10, props.max || 5);
    const input = !!props.name;
    const [v, setV] = useControl<number>(props.name || "", props.value || 0, {
      text: (n) => String(n),
      typed: (n) => n,
      read: (held) => (Number.isFinite(Number(held)) ? Number(held) : undefined),
    });
    return (
      <Field label={props.label}>
        <div className="flex items-center gap-0.5" role="img" aria-label={`${v} of ${max}`}>
          {Array.from({ length: max }, (_, i) => {
            const fill = Math.max(0, Math.min(1, v - i));
            return (
              <button key={i} type="button" disabled={!input} onClick={() => setV(i + 1)} className={`relative h-5 w-5 ${input ? "cursor-pointer" : ""}`} aria-label={`${i + 1}`}>
                <Star color={K.line} />
                <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                  <Star color={K.ink} />
                </span>
              </button>
            );
          })}
        </div>
      </Field>
    );
  },
});

function Star({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden>
      <path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z" fill={color} />
    </svg>
  );
}

const Stepper = defineComponent({
  name: "Stepper",
  description: "Progress through named stages (Details, Payment, Confirm). current is the 1-based stage the person is on; earlier stages show as done.",
  props: z.object({ steps: z.array(z.string()), current: z.number() }),
  component: ({ props }) => {
    const steps = (props.steps || []).slice(0, 7);
    return (
      <div className="flex w-full items-start">
        {steps.map((s, i) => {
          const done = i + 1 < props.current;
          const on = i + 1 === props.current;
          return (
            <div key={i} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5">
              {i > 0 ? <span className="absolute right-1/2 top-[13px] h-0.5 w-full" style={{ background: done || on ? K.ink : K.line }} /> : null}
              <span
                className="relative z-10 flex h-7 w-7 items-center justify-center"
                style={{ borderRadius: 999, background: done || on ? K.ink : K.surface, color: done || on ? K.onInk : K.muted, border: `1.5px solid ${done || on ? K.ink : K.line}`, fontSize: 12, fontWeight: 700 }}
              >
                {done ? "✓" : i + 1}
              </span>
              <span className="w-full truncate px-1 text-center" style={{ ...labelStyle, fontSize: 10, color: on ? K.ink : K.muted }}>{s}</span>
            </div>
          );
        })}
      </div>
    );
  },
});

// ============================================================================
// media
// ============================================================================

function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

const Video = defineComponent({
  name: "Video",
  description:
    "A playable video: a YouTube or Vimeo link, or a direct .mp4/.webm/.m3u8 file URL. The link must come from the data, a tool result or the person; never invent one. Shows a poster with a play button and loads the player on tap.",
  props: z.object({
    src: z.string(),
    title: z.string().optional(),
    poster: z.string().optional(),
    cls: z.string().optional(),
    name: z.string().optional().describe("State variable that holds the playing position in whole seconds, so the app can stamp a note with it"),
    seek: z.any().optional().describe("Seconds; when this value changes the video jumps there and plays"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    // A preview (the Apps page) only ever shows the poster.
    const preview = usePreview();
    const [playing, setPlaying] = useState(false);
    const frame = useRef<HTMLIFrameElement | null>(null);
    const media = useRef<HTMLVideoElement | null>(null);
    const publish = useFormField(props.name || "");
    const lastSec = useRef(-1);
    const report = (t: number) => {
      if (!props.name || !Number.isFinite(t)) return;
      const sec = Math.floor(t);
      if (sec === lastSec.current) return;
      lastSec.current = sec;
      publish(String(sec), sec);
    };
    const reportRef = useRef(report);
    reportRef.current = report;
    const pendingSeek = useRef<number | null>(null);
    const src = String(props.src || "");
    const yt = youtubeId(src);
    const vimeo = src.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1] || null;
    const safe = /^https:\/\//i.test(src);
    const poster = props.poster && /^https:\/\//i.test(props.poster) ? props.poster : yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null;
    const cls = cleanClasses(props.cls, ds) || "w-full";
    // YouTube's player reports its position by message once it is asked to.
    useEffect(() => {
      if (!playing || !yt) return;
      const onMsg = (e: MessageEvent) => {
        if (!/youtube(-nocookie)?\.com$/.test(new URL(e.origin).hostname)) return;
        try {
          const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
          const t = d?.info?.currentTime;
          if (typeof t === "number") reportRef.current(t);
        } catch {
          /* not the player's message */
        }
      };
      window.addEventListener("message", onMsg);
      const hello = window.setInterval(() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*"), 1000);
      return () => {
        window.removeEventListener("message", onMsg);
        window.clearInterval(hello);
      };
    }, [playing, yt]);
    // A changed seek value jumps there and plays. A jump only ever follows something the
    // person did (tapping a time stamp), so changes before their first tap or key press on
    // the page, such as the saved value arriving while the board loads, are where the
    // video already is and never start it.
    const seekSeen = useRef<unknown>(props.seek);
    const seekArmed = useRef(false);
    useEffect(() => {
      const arm = () => {
        seekArmed.current = true;
      };
      window.addEventListener("pointerdown", arm, { capture: true, once: true });
      window.addEventListener("keydown", arm, { capture: true, once: true });
      return () => {
        window.removeEventListener("pointerdown", arm, { capture: true });
        window.removeEventListener("keydown", arm, { capture: true });
      };
    }, []);
    useEffect(() => {
      if (props.seek === seekSeen.current) return;
      seekSeen.current = props.seek;
      if (!seekArmed.current || preview) return;
      const t = Number(props.seek);
      if (!Number.isFinite(t) || t < 0) return;
      if (!playing) {
        pendingSeek.current = t;
        setPlaying(true);
        return;
      }
      if (media.current) {
        media.current.currentTime = t;
        void media.current.play().catch(() => {});
      } else frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "seekTo", args: [t, true] }), "*");
    }, [props.seek, playing, preview]);
    if (!safe) return null;
    const start = pendingSeek.current !== null ? Math.floor(pendingSeek.current) : 0;
    return (
      <div className={`relative aspect-video overflow-hidden ${cls}`} style={{ borderRadius: K.radius, background: "#000" }}>
        {playing ? (
          yt || vimeo ? (
            <iframe
              ref={frame}
              title={props.title || "Video"}
              src={
                yt
                  ? `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&enablejsapi=1${start ? `&start=${start}` : ""}&origin=${encodeURIComponent(typeof window === "undefined" ? "" : window.location.origin)}`
                  : `https://player.vimeo.com/video/${vimeo}?autoplay=1${start ? `#t=${start}s` : ""}`
              }
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              referrerPolicy="strict-origin-when-cross-origin"
              className="absolute inset-0 h-full w-full border-0"
            />
          ) : (
            <video
              ref={media}
              src={src}
              controls
              autoPlay
              playsInline
              onLoadedMetadata={(e) => {
                if (start) e.currentTarget.currentTime = start;
              }}
              onTimeUpdate={(e) => report(e.currentTarget.currentTime)}
              className="absolute inset-0 h-full w-full"
            />
          )
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="absolute inset-0 h-full w-full cursor-pointer" aria-label={`Play ${props.title || "video"}`}>
            {poster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : null}
            <span className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgb(0 0 0 / 0) 40%, rgb(0 0 0 / 0.75) 100%)" }} />
            <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center" style={{ borderRadius: 999, background: K.onInk }}>
              <svg viewBox="0 0 20 20" className="ml-0.5 h-6 w-6" aria-hidden>
                <path d="M5 3l12 7-12 7z" fill="#000" />
              </svg>
            </span>
            {props.title ? (
              <span className="absolute bottom-3 left-3 right-3 truncate text-left" style={{ color: "#fff", fontFamily: K.display, fontWeight: 900, fontSize: 16 }}>
                {props.title}
              </span>
            ) : null}
          </button>
        )}
      </div>
    );
  },
});

// ============================================================================
// math
// ============================================================================

const Formula = defineComponent({
  name: "Formula",
  description:
    "A mathematical, chemical or physical expression typeset from LaTeX. block (default true) centres it on its own line; block false sets it inline size. Use one Formula per step of a derivation, with a Txt beside or under it saying what changed. Write backslashes once, as in \"\\frac{a}{b}\". Everything in standard LaTeX mathematics is available: fractions, roots, sums, integrals, limits, matrices (\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}), cases, aligned steps (\\begin{aligned} ... \\end{aligned}), vectors, Greek letters, sets and logic. Chemistry is written with \\ce{...}: \\ce{2H2 + O2 -> 2H2O}, \\ce{CO2 + H2O <=> H2CO3}, \\ce{^{14}_{6}C}, \\ce{SO4^2-}, \\ce{CH4(g) ->[\\Delta] C(s) + 2H2(g)}; a quantity with its unit with \\pu{9.8 m/s^2}.",
  props: z.object({ tex: z.string(), block: z.boolean().optional(), cls: z.string().optional() }),
  component: ({ props }) => {
    const ds = useDS();
    const block = props.block !== false;
    const html = useMemo(() => {
      try {
        return katex.renderToString(String(props.tex || ""), { displayMode: block, throwOnError: false, strict: "ignore", trust: false, output: "html" });
      } catch {
        return null;
      }
    }, [props.tex, block]);
    const cls = cleanClasses(props.cls, ds);
    // A formula given its own colour (light on a dark box, say) keeps it; otherwise it is drawn in the theme's ink.
    const ownColour = cls.split(/\s+/).some((c) => c.startsWith("text-") && Boolean(ds.cssVars[`--c-${c.slice(5).split("/")[0]}`]));
    if (!html) return <code style={{ color: ownColour ? undefined : K.ink }} className={ownColour ? cls : undefined}>{props.tex}</code>;
    return (
      <div
        className={`max-w-full overflow-x-auto overflow-y-hidden ${block ? "py-1" : "inline-block align-middle"} ${cls}`}
        style={{ color: ownColour ? undefined : K.ink, fontSize: block ? 18 : 15 }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  },
});

// ============================================================================
// map
// ============================================================================

const pointSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  label: z.string(),
  note: z.string().optional(),
});

const MapView = defineComponent({
  name: "Map",
  description:
    "An interactive map with numbered pins. points is a list of {lat, lng, label, note?}; pins are numbered 1, 2, 3 in list order, so number the matching list beside the map the same way. The map frames all pins. route true joins them in order (an itinerary, a walk). cls sets the size (h-64 w-full).",
  props: z.object({
    points: z.array(pointSchema),
    cls: z.string().optional(),
    route: z.boolean().optional(),
  }),
  component: function RenderMap({ props }) {
    const ds = useDS();
    return <PlaceMap points={props.points} route={props.route} cls={cleanClasses(props.cls, ds) || "h-64 w-full"} />;
  },
});

// ============================================================================
// diagram
// ============================================================================

const nodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["step", "decision", "start", "end", "note"]).optional(),
});
const edgeSchema = z.object({ from: z.string(), to: z.string(), label: z.string().optional() });

const Flow = defineComponent({
  name: "Flow",
  description:
    "A flowchart or dependency diagram, laid out automatically. nodes is a list of {id, label, kind?}; kind is \"start\" or \"end\" (filled pill), \"decision\" (diamond), \"note\" (dashed) or \"step\" (box, the default). edges is a list of {from, to, label?} using node ids. direction \"down\" (default) or \"right\". Keep labels to five words; put longer explanation in a Txt beside the diagram. Up to 24 nodes.",
  props: z.object({
    nodes: z.array(nodeSchema),
    edges: z.array(edgeSchema),
    direction: z.enum(["down", "right"]).optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const layout = useMemo(() => layoutFlow(props.nodes || [], props.edges || [], props.direction === "right"), [props.nodes, props.edges, props.direction]);
    const cls = cleanClasses(props.cls, ds) || "w-full";
    if (!layout) return null;
    const { boxes, lines, width, height } = layout;
    return (
      <div className={`overflow-x-auto ${cls}`}>
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", minWidth: Math.min(width, 320), maxWidth: width, height: "auto", color: K.ink }} role="img" aria-label="Diagram">
          <defs>
            <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="currentColor" />
            </marker>
          </defs>
          {lines.map((l, i) => (
            <g key={i}>
              <path d={l.d} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd="url(#flow-arrow)" opacity="0.7" />
              {l.label ? (
                <g>
                  <rect x={l.lx - l.label.length * 3.2 - 5} y={l.ly - 9} width={l.label.length * 6.4 + 10} height={18} rx={9} style={{ fill: K.surface }} />
                  <text x={l.lx} y={l.ly + 3.5} textAnchor="middle" style={{ fontSize: 10, fontWeight: 700, fill: K.muted, textTransform: "uppercase" }}>{l.label}</text>
                </g>
              ) : null}
            </g>
          ))}
          {boxes.map((b) => {
            const filled = b.kind === "start" || b.kind === "end";
            const common = { stroke: "currentColor", strokeWidth: 1.5 } as const;
            return (
              <g key={b.id}>
                {b.kind === "decision" ? (
                  <path d={`M${b.x} ${b.y - b.h / 2} L${b.x + b.w / 2} ${b.y} L${b.x} ${b.y + b.h / 2} L${b.x - b.w / 2} ${b.y}Z`} {...common} style={{ fill: K.alt }} />
                ) : (
                  <rect
                    x={b.x - b.w / 2}
                    y={b.y - b.h / 2}
                    width={b.w}
                    height={b.h}
                    rx={filled ? b.h / 2 : 8}
                    {...common}
                    strokeDasharray={b.kind === "note" ? "4 4" : undefined}
                    style={{ fill: filled ? K.ink : K.surface }}
                  />
                )}
                {b.lines.map((t, i) => (
                  <text key={i} x={b.x} y={b.y + 4 + (i - (b.lines.length - 1) / 2) * 14} textAnchor="middle" style={{ fontSize: 12, fontWeight: 600, fill: filled ? K.onInk : K.ink }}>
                    {t}
                  </text>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
    );
  },
});

type FlowNode = z.infer<typeof nodeSchema>;
type FlowEdge = z.infer<typeof edgeSchema>;

function wrapLabel(label: string, perLine: number): string[] {
  const words = String(label || "").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > perLine) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.slice(0, 3);
}

/** Layered layout: a node sits one layer past its furthest parent. */
function layoutFlow(rawNodes: FlowNode[], rawEdges: FlowEdge[], horizontal: boolean) {
  const nodes = rawNodes.filter((n) => n && n.id).slice(0, 24);
  if (nodes.length === 0) return null;
  const ids = new Set(nodes.map((n) => n.id));
  const edges = rawEdges.filter((e) => e && ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  const layer = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  // Longest path, bounded so a cycle cannot loop forever.
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false;
    for (const e of edges) {
      const want = (layer.get(e.from) || 0) + 1;
      if (want > (layer.get(e.to) || 0) && want < nodes.length) {
        layer.set(e.to, want);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const layers: FlowNode[][] = [];
  for (const n of nodes) {
    const l = layer.get(n.id) || 0;
    (layers[l] ||= []).push(n);
  }
  const W = 148;
  const gapMain = horizontal ? 64 : 48;
  const gapCross = horizontal ? 18 : 24;
  const size = (n: FlowNode) => {
    const lines = wrapLabel(n.label, 18);
    const h = n.kind === "decision" ? 64 + (lines.length - 1) * 10 : 36 + (lines.length - 1) * 14;
    return { lines, w: n.kind === "decision" ? W + 12 : W, h };
  };
  const sized = new Map(nodes.map((n) => [n.id, size(n)]));
  const layerMain = layers.map((ln) => Math.max(...(ln || []).map((n) => (horizontal ? sized.get(n.id)!.w : sized.get(n.id)!.h)), 0));
  const layerCross = layers.map((ln) => (ln || []).reduce((s, n) => s + (horizontal ? sized.get(n.id)!.h : sized.get(n.id)!.w), 0) + Math.max(0, (ln || []).length - 1) * gapCross);
  const crossMax = Math.max(...layerCross);
  const pad = 12;
  const boxes: { id: string; x: number; y: number; w: number; h: number; kind?: string; lines: string[] }[] = [];
  let main = pad;
  layers.forEach((ln, li) => {
    let cross = pad + (crossMax - layerCross[li]) / 2;
    for (const n of ln || []) {
      const s = sized.get(n.id)!;
      const c = horizontal ? s.h : s.w;
      const cx = horizontal ? main + layerMain[li] / 2 : cross + c / 2;
      const cy = horizontal ? cross + c / 2 : main + layerMain[li] / 2;
      boxes.push({ id: n.id, x: cx, y: cy, w: s.w, h: s.h, kind: n.kind, lines: s.lines });
      cross += c + gapCross;
    }
    main += layerMain[li] + gapMain;
  });
  const at = new Map(boxes.map((b) => [b.id, b]));
  const lines = edges.map((e) => {
    const a = at.get(e.from)!;
    const b = at.get(e.to)!;
    const forward = horizontal ? b.x > a.x : b.y > a.y;
    let d: string;
    let lx: number;
    let ly: number;
    if (horizontal) {
      const x1 = a.x + (forward ? a.w / 2 : -a.w / 2);
      const x2 = b.x + (forward ? -b.w / 2 : b.w / 2);
      const mx = (x1 + x2) / 2;
      d = `M${x1} ${a.y} C${mx} ${a.y} ${mx} ${b.y} ${x2} ${b.y}`;
      lx = mx;
      ly = (a.y + b.y) / 2;
    } else {
      const y1 = a.y + (forward ? a.h / 2 : -a.h / 2);
      const y2 = b.y + (forward ? -b.h / 2 : b.h / 2);
      const my = (y1 + y2) / 2;
      d = `M${a.x} ${y1} C${a.x} ${my} ${b.x} ${my} ${b.x} ${y2}`;
      lx = (a.x + b.x) / 2;
      ly = my;
    }
    return { d, lx, ly, label: e.label ? String(e.label).slice(0, 14) : "" };
  });
  const total = main - gapMain + pad;
  return {
    boxes,
    lines,
    width: horizontal ? total : crossMax + pad * 2,
    height: horizontal ? crossMax + pad * 2 : total,
  };
}

// ============================================================================
// table
// ============================================================================

const DataGrid = defineComponent({
  name: "DataGrid",
  description:
    "A sortable table for many rows and columns of plain data (a spreadsheet view, a query result). columns is a list of {key, label, align?, kind?}; kind \"number\" right-aligns and sorts numerically, \"image\" draws a small round picture from an https URL, \"link\" makes the cell open its URL. rows is a list of objects keyed by column key; bind it directly to a query: DataGrid(cols, q.rows). Tap a header to sort. Shows 10 rows per page.",
  props: z.object({
    columns: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        align: z.enum(["left", "right", "center"]).optional(),
        kind: z.enum(["text", "number", "image", "link"]).optional(),
      })
    ),
    rows: z.array(z.record(z.string(), z.any())),
    pageSize: z.number().optional(),
  }),
  component: ({ props }) => {
    const cols = (props.columns || []).slice(0, 12);
    const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
    const [page, setPage] = useState(0);
    const size = Math.min(50, Math.max(5, props.pageSize || 10));
    const rows = useMemo(() => {
      const r = [...(props.rows || [])];
      if (sort) {
        const numeric = cols.find((c) => c.key === sort.key)?.kind === "number";
        r.sort((a, b) => {
          const x = a?.[sort.key];
          const y = b?.[sort.key];
          const cmp = numeric ? (Number(x) || 0) - (Number(y) || 0) : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
          return cmp * sort.dir;
        });
      }
      return r;
    }, [props.rows, sort, cols]);
    const pages = Math.max(1, Math.ceil(rows.length / size));
    const p = Math.min(page, pages - 1);
    const cell = (c: (typeof cols)[number], v: unknown) => {
      if (v === null || v === undefined || v === "") return <span style={{ color: K.muted }}>–</span>;
      const s = String(v);
      if (c.kind === "image" && /^https:\/\//i.test(s)) {
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={s} alt="" className="h-8 w-8 object-cover object-top" style={{ borderRadius: 999, background: K.alt }} referrerPolicy="no-referrer" />;
      }
      if (c.kind === "link" && /^https:\/\//i.test(s)) {
        return (
          <a href={s} target="_blank" rel="noreferrer noopener" className="underline" style={{ color: K.ink }}>
            Open
          </a>
        );
      }
      return s;
    };
    return (
      <div className="w-full overflow-hidden" style={{ borderRadius: K.radius, background: K.surface, color: K.ink }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse" style={{ fontSize: 13 }}>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th
                    key={c.key}
                    onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.kind === "number" ? -1 : 1 }))}
                    className="cursor-pointer select-none whitespace-nowrap px-3 py-2.5"
                    style={{ ...labelStyle, fontSize: 10, textAlign: c.align || (c.kind === "number" ? "right" : "left"), background: K.alt, color: sort?.key === c.key ? K.ink : K.muted }}
                  >
                    {c.label}
                    {sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(p * size, p * size + size).map((r, i) => (
                <tr key={i} style={{ borderTop: `1px solid ${K.line}` }}>
                  {cols.map((c) => (
                    <td key={c.key} className="px-3 py-2 [font-variant-numeric:tabular-nums]" style={{ textAlign: c.align || (c.kind === "number" ? "right" : "left"), maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {cell(c, r?.[c.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 ? (
          <div className="flex items-center justify-between px-3 py-2" style={{ borderTop: `1px solid ${K.line}`, fontSize: 12, color: K.muted }}>
            <span>
              {p * size + 1}–{Math.min(rows.length, p * size + size)} of {rows.length}
            </span>
            <span className="flex gap-1.5">
              {[
                ["Prev", -1],
                ["Next", 1],
              ].map(([t, d]) => {
                const off = (d as number) < 0 ? p === 0 : p >= pages - 1;
                return (
                  <button key={t} type="button" disabled={off} onClick={() => setPage(p + (d as number))} className="h-7 cursor-pointer px-2.5 disabled:cursor-default disabled:opacity-40" style={{ borderRadius: 999, border: `1.5px solid ${K.line}`, color: K.ink, fontWeight: 700, fontSize: 11 }}>
                    {t}
                  </button>
                );
              })}
            </span>
          </div>
        ) : null}
      </div>
    );
  },
});

// ============================================================================
// Registry
// ============================================================================

export const KITS: KitDef[] = [
  {
    id: "weather",
    title: "Daily weather",
    when: "An interactive weather app or a location forecast with dates, temperatures and precipitation.",
    keywords: ["forecast", "weather", "rain chance"],
    notes: [
      'Use get_forecast for a public city. Forecast(result.place, result.data, result.checkedAt, result.days) shows the complete result with selectable days and units. Only verified data. For a city-search app load the apps and weather kits. On an explicit press run a Mutation("get_forecast", {place:$city, days:7}) and store its .data result in state. Show loading and recovery. Never substitute the daily high for current temperature.',
    ],
    components: [Forecast],
  },
  {
    id: "research",
    title: "Live decisions",
    when: "Compare real offers, local options, sources, apps or media using the research tool on a live board.",
    keywords: ["shopping", "cheapest", "where can i buy", "compare prices", "lowest price", "find me", "movie night", "showtimes", "restaurants", "cafés", "itinerary", "things to do", "day trip", "shortlist", "near me", "nearby", "best deals", "these shoes"],
    notes: ["Use only on a board after research returns a ref. Use one LiveResults per distinct search. An outing already provides a photo shortlist, map, day-by-day route, editable stop times, hours, listings and videos. Keep the rest of that board brief. The data is supplied by the server. Add context and useful interactions around it without repeating its controls."],
    components: [LiveResults],
  },
  {
    id: "visuals",
    title: "Interactive visuals",
    when: "A chapter walkthrough or visual timeline (StoryDeck), an interactive distribution with a cutoff (RangeLens), or two source photos compared by dragging (ImageReveal).",
    keywords: ["walkthrough", "visual timeline", "visual story", "step by step", "step-by-step", "photo tour", "slideshow", "storyboard", "chapter", "histogram", "distribution", "price range", "cutoff", "before and after", "compare photos", "image comparison", "reveal slider"],
    notes: [
      'Use the visual that fits the task. StoryDeck("stage", [{title:"Gather",detail:"Collect seeds."},{title:"Sow",detail:"Plant them."}], "Step") drives $stage starting at 0. Use its state to change a related diagram or exercise. Omit images unless sourced.',
      'RangeLens("limit", [5,8,11,11], "Maximum time", "min") counts observations at or below $limit. Declare $limit = 11 when using it elsewhere. Use real values in a single unit.',
      'LiveResults provides these features for shopping and outings automatically. Never repeat them or copy source data out of LiveResults. Do not pass private pictures to these components.',
    ],
    components: [StoryDeck, RangeLens, ImageReveal],
  },
  {
    id: "forms",
    title: "Form controls",
    when: "Any form beyond text fields: choices, dropdowns, sliders, switches, long text, star ratings, multi-step progress (surveys, bookings, preferences, quizzes with options, filters, checkout).",
    keywords: ["form", "survey", "quiz", "poll", "vote", "book", "booking", "register", "sign up", "signup", "checkout", "preferences", "settings", "feedback", "questionnaire", "filter", "choose", "select", "rate", "rating", "review", "onboard", "apply", "application", "plan a", "planner", "budget", "calculator", "rsvp", "order"],
    notes: [
      "Every control has a name. The submit Box reads the values in its prompt: {prompt: \"Book {tickets} tickets in {stand} for {email}\"}.",
      "Group controls on a themed surface with gap-4; group long forms into sections with a section heading, and show a Stepper on top when the flow has stages.",
    ],
    components: [Choice, Select, Slider, Toggle, Meter, Scope, TextArea, Rating, Stepper],
  },
  {
    id: "media",
    title: "Video player",
    when: "Playing a video from a link the data or a tool gave you (YouTube, Vimeo or a video file).",
    keywords: ["video", "youtube", "watch", "highlights", "clip", "trailer", "vimeo", "play", "tutorial", "footage", "stream"],
    components: [Video],
  },
  {
    id: "math",
    title: "Mathematics",
    when: "Anything mathematical or scientific: typeset equations (mathematics, physics, chemical and biological equations), graphs of functions with live sliders, and exact geometry figures (circles, triangles, angles, vectors).",
    patterns: ["\\d\\s?(?:mm|cm|km|m|kg|g|mg|ml|l|s|ms|mph|kmh|km/h|m/s|n|j|w|v|hz|mol|degrees?|°)\\b", "how (?:high|far|tall|fast|long|steep|wide|deep|big|heavy)\\b", "[a-z0-9)]\\s?[=^]\\s?[-a-z0-9(]", "\\b(?:calculate|compute|work out|find the|what is the (?:area|length|distance|speed|height|angle|value|sum|product|probability|volume))\\b"],
    keywords: ["math", "maths", "mathematics", "equation", "formula", "solve", "derive", "derivative", "integral", "integrate", "algebra", "calculus", "geometry", "trigonometry", "theorem", "proof", "homework", "probability", "statistics", "physics", "matrix", "quadratic", "logarithm", "fraction", "explain how", "step by step", "plot", "graph", "function", "curve", "parabola", "sine", "cosine", "tangent", "slope", "limit", "circle", "radius", "diameter", "circumference", "area", "volume", "perimeter", "triangle", "angle", "pythagoras", "pythagorean", "polygon", "vector", "ellipse", "chemistry", "chemical", "reaction", "molecule", "stoichiometry", "mole", "balance", "photosynthesis", "respiration", "biology", "velocity", "acceleration", "force", "energy"],
    notes: [
      "Teach in steps: one white card per step holding a label (Step 2), the Formula, and one plain sentence on what was done. End with the result in the accent block.",
      "Show it, do not only state it. When the subject has a shape, draw it with Figure (the circle with its radius marked, the triangle with its sides and angle); when it has a relationship between quantities, graph it with Plot. Put the picture first and the algebra beside or under it, using the same letters in both.",
      "When the lesson is how a quantity changes the result, give the Plot sliders for it, so the person can move it and watch.",
      "A Figure is exact: work out the coordinates from the numbers in the problem before you write it, and label the lengths and angles the explanation refers to.",
    ],
    components: [Formula, Plot, Figure],
  },
  {
    id: "map",
    title: "Map",
    when: "Places with a location: venues, shops, restaurants, sights, a route, an itinerary, stadiums.",
    keywords: ["map", "where", "place", "places", "location", "near", "nearby", "visit", "trip", "travel", "itinerary", "route", "directions", "restaurant", "restaurants", "cafe", "coffee shop", "hotel", "hotels", "shop", "stadium", "stadiums", "venue", "city", "tour", "sightseeing", "things to do", "best places", "walk", "drive"],
    notes: [
      "Put the Map near the top and the same places under or beside it, numbered in the same order as the pins (1, 2, 3). When the places came with photos, each one is a card led by its photo, two to a row, with its number on the photo; a plain numbered list is only for places that have no photo.",
      "Use coordinates from the data or a tool when you have them. From memory, give coordinates only for well-known places and say in the summary that pin positions are approximate.",
    ],
    components: [MapView],
  },
  {
    id: "diagram",
    title: "Diagrams",
    when: "Anything drawn as boxes and arrows, hand-drawn whiteboard style and laid out automatically: a flowchart, a process, a decision tree, a system architecture, a pipeline, a state machine, an org chart, a mind map, a sequence of calls between parties.",
    keywords: ["diagram", "flowchart", "flow chart", "flow", "process", "workflow", "architecture", "pipeline", "decision tree", "how does", "how it works", "lifecycle", "sequence", "steps of", "org chart", "hierarchy", "dependency", "state machine", "draw", "sketch", "excalidraw", "whiteboard", "mind map", "mindmap", "system design", "data flow", "user flow", "journey", "roadmap", "structure", "topology", "network", "schema", "erd", "entity", "handshake", "protocol", "swimlane", "funnel", "tree"],
    notes: [
      "The diagram fills the width it is given and is shrunk to fit it: put it straight in the card, full width, never inside a narrow column or beside other content. In the chat that width is a phone's, so there a diagram stays under about ten nodes and runs \"down\". A bigger one (an architecture, a full process, a wide tree) belongs on the live board, where it has room and the person can ask for changes to it: call open_board, and change it later by editing single nodes and edges.",
      "Say everything the question needs: every real step, branch and component, not a three-box summary. Use groups for the parts that belong together and tone to tell kinds apart.",
      "Never give positions and never draw a diagram out of Box and Txt: the layout engine places everything.",
      "Under or beside the diagram, explain it: what the colours mean and the two or three things worth noticing.",
    ],
    components: [Diagram, Sequence],
  },
  {
    id: "apps",
    title: "Small apps",
    when: "Something the person will USE, not just read: a calculator, a converter, an estimator, a tracker, a timer, a game, a puzzle, practice with feedback, a place to learn from a video and ask questions. Always goes on the live board.",
    keywords: ["app", "apps", "tool", "calculator", "converter", "convert", "estimator", "simulator", "tracker", "timer", "stopwatch", "pomodoro", "countdown", "game", "play", "chess", "puzzle", "mate in", "practice", "practise", "drill", "flashcard", "flashcards", "learn", "study", "teach me", "tutor", "lesson", "course", "notes", "notebook", "interactive", "widget", "build me", "make me", "simulate", "workout", "habit", "scoreboard", "counter", "checklist", "organizer", "organiser", "logger", "planner", "manager", "to-do", "todo", "list app", "budget", "expense", "quiz", "tip", "split", "loan", "mortgage", "bmi", "currency", "unit"],
    notes: [
      "An app is a live board with behaviour, and you build all of it yourself from the same parts as everything else: boxes, text, icons, controls, state and taps. There is no ready-made board, game, quiz or tracker; you draw the thing and you wire what each tap does. Decide for each thing the person can do which of two kinds it is:",
      "1. Instant (no request): everything that follows from what is on the screen. Hold it in state and change it with taps. State can be a number, text, or a list: `$board = [\"\", \"X\", ...]`, `$picked = []`, `$sel = -1`. Draw many of a thing with @Each: a grid of n cells is `Box([@Each(@Range(n), \"i\", Box([...], cls, Action([...])))], \"grid grid-cols-8\")`, where i is the cell's position and may be used in its content, its classes and its Action. Read a cell with @At($board, i), write one with @Set($board, @Put($board, i, value)); pick several with @Flip and @Has; grow and shrink a list with @Add and @Drop. For a grid, row is (i - i % cols) / cols and column is i % cols.",
      "A tap may depend on state: write the condition inside the value (`@Set($sel, $sel == i ? -1 : i)`) or choose between whole Actions (`cond ? Action([...]) : Action([...])`). Steps in one Action run in order, each seeing the changes before it. Two-tap interactions (pick a thing, then pick where it goes) keep the first pick in state: the first tap stores i in $sel and highlights it, the second moves and clears $sel. Show what follows from state by computing it where it is shown (a score, whose turn, whether a line is complete), never by storing it twice.",
      "A named value (`total = ...`, `rows = @Each(...)`) is worked out again at every place it is used, so an app that redraws often stays fast when names are cheap: keep large data the app reads in a state variable (a read of state costs nothing), and never build a whole list only to take one item from it inside another @Each.",
      "Arithmetic is ordinary expressions and @Calc; @Fmt writes numbers. Time is Every. A control drives the state variable of its own name (Slider(\"years\", ...) moves $years); declare it to give it a starting value. Keys runs Actions from the keyboard (arrows, Enter, Escape, letters) and never replaces buttons, because a phone has no keyboard.",
      'Prefer Records("expenses", [{key:"title",label:"Expense"},{key:"amount",label:"Amount",kind:"number"}], "expense") for editable lists. Declare $expenses = [] and show linked totals or charts from that same list. Records supplies its own add, edit, remove, search and undo controls. Use a custom layout for task-specific interactions such as drag and drop.',
      "Things the person keeps (tasks, entries, cards, expenses, notes) are records in one list, each with an id: `$items = []`, added with `@Add($items, {id: @Id(), text: $draft, done: false, at: @Now()})`. Change one field with @Patch($items, @Find($items, id, \"id\"), \"done\", true) and remove one with @Drop($items, @Find($items, id, \"id\")); show a part with @Filter($items, \"done\", \"==\", false), order with @Sort, count with @Count, and times with @Date. A field of every record is a dot: the total is @Sum($items.amount), and of a part @Sum(@Filter($items, \"cat\", \"==\", \"food\").amount); @Sum, @Avg, @Min and @Max take only that one list. An Input adds on Enter with enter: the same Action as its Add button, which adds only when the field is not empty and then clears it (@Set($draft, \"\")).",
      "2. You (a request): judging, explaining, making your own move, adding content, and enforcing rules too involved to wire. A tap sends {prompt, say}. prompt is your instruction to yourself, short, and never shown: {prompt: \"I have made my move. Check it is legal, then make yours.\", say: \"Played \" + @Last($moves)}. say is what the chat shows as the person's message, one short line in their words. The whole state of the board is sent to you with every message by itself, so a prompt never repeats it. A typed question is an Input and a button whose prompt includes \"{name}\"; {name} in a prompt or say line is filled, at the moment of the press, with that control or with $name.",
      "3. The app itself (a capability, no request to you): thinking over text, the web, videos and places, done in a second or two inside the app. Declare a Mutation and run it from a press: `ask = Mutation(\"ai\", {prompt: \"Explain this simply, in three short paragraphs\", input: $question})` with a Box tap `Action([@Run(ask), @Set($answer, ask.data.text)])`. The tools: ai {prompt, input, format: \"text\" | \"list\" | \"records\", fields} gives data.text always, and data.items as a list of text (list) or of records with exactly those fields (records, e.g. fields [\"front\", \"back\"]); web_search {query} gives data.text and data.sources [{title, url}]; videos {query, limit (1 to 30), page} gives data.items [{title, channel, url, thumbnail, published}] and data.next; for more of the same search run it again with page: the next you kept, and append without repeats: @Unique(@Concat($videos, more.data.items), \"url\") (next is empty when there are no more); places {query, limit} gives data.items [{name, type, address, rating, ratingCount, price, hours, photo, lat, lng, mapsUrl, placeId}]; locate {} asks the browser for the person's position and gives data {lat, lng, accuracy} (they may refuse: show the error and let them type a place); places also takes lat, lng and radius (metres) to search around a point, and @Km(list, point) adds km to each place; place_reviews {placeId, sort: \"best\" | \"newest\" | \"high\" | \"low\"} gives one place's data {name, rating, ratingCount, topics [{name, count}], reviews [{rating, text, when, author, avatar, guide, food, service, atmosphere (1 to 5, 0 when not given), photos, reply, likes}]}, one read so a few seconds; weather {place, days (1 to 16)} gives data.place and data.days [{date, day, low, high, condition, icon, rain, mm, wind, sunrise, sunset}] (°C, km/h, rain in %, icon is an Icon name), today first; products {query, limit (1 to 40), country, store} gives data.items [{id, title, price, amount, currency, rating, image, url, source, asin}] from public shops (store: \"amazon\" for Amazon only, each with an asin); product {asin, country} opens one Amazon product: data {title, price, amount, currency, rating, reviewCount, availability, description, image, bullets, details [{k, v}], related [{asin, title, price, url}], reviews [{title, text, rating, date, verified, country}], url}, two reads so a few seconds (price is the shop's text; amount is its number in currency; total per currency, never across currencies; people buy at the url). Arguments read state at the moment of the press. While it runs, ask.status is \"loading\": the button says so (\"Thinking…\") and does nothing (`ask.status == \"loading\" ? Action([]) : Action([...])`); on \"error\" show ask.error beside it. Keep what came back in state with @Set, so it stays after the next press and is saved with the board, and draw it from state. Only Mutation, never Query, for these tools. Use the app's own tool for a self-contained task on what the person gave it (summarise these notes, make cards from this text, explain this term, find videos on this); send a request to you (2.) for what needs the conversation, your judgement of play, or a change to the app itself.",
      "When the person does their part and then it is your turn (a move, an answer, a pick), one press does both: {first: Action([...]), prompt, say} changes state at once, so their part shows straight away, and then sends the request with the new state. Use it instead of a separate send button: one press per turn, and nothing on the board has to describe a step the person has not taken. Draw whose turn it is from state (for example from how many moves each side has made), so it reads right while you answer and after.",
      "You answer on the board by changing state values, with `state` of edit_board: your move is two positions put into the board and one item added to the list of moves, not a rewritten program. So write the app so that everything it shows follows from state: whose turn it is, the last move, a verdict, a score, a message from you (`$note = \"\"`, shown when it is not empty) are all state variables you can set. After your move, set the turn back to the person.",
      "Results that follow from state by a fixed rule are computed on the board with expressions, never written by you: a completed line or set uses @Filled, and a full board, a score, a matched pair and whose turn it is are plain expressions too. Show the result where it belongs and stop further taps once the game is over.",
      "Be honest about rules. What you wire is all that is enforced: if the interface lets a piece move anywhere, say that you will check the move when it is submitted, and then really check it step by step against the state you are shown before you reply.",
      "The board keeps its state: it is saved as the person works and is shown to you with the board on every message, under <state>, a positional value written out position by position. Read positions from there; never count characters by eye. If what the person did breaks a rule, put it back with `state` and tell them in one sentence what was wrong.",
      "Settle the whole app before its first line, as the person would use it for a week: every action it obviously needs (add, edit, remove, reset, and undo where natural), real starting content wherever an empty screen would teach nothing, and a capability (ai, web_search, videos, places) wherever one saves the person real work. Leave out nothing they would reach for in the first minute; add nothing they would not.",
      "Lay an app out like a product, not a document: what the person looks at on top, what they act with directly under it, what builds up over time below that. Make it complete on the first write: every key works, every control changes something visible, the starting state is sensible, and there is a clear way to start over: @Reset($a, $b, ...) names every state variable it puts back to its starting value; with no names it does nothing.",
      "It must not break. Before you send an app, run it in your head from its starting state, and fix what fails: (1) First view: nothing shows an error, a blank or a meaningless value. Every computed value has a sensible result for the starting state; an empty field, a zero divisor or an empty list is handled with a condition that shows a hint or a dash instead. (2) Press every control once: each one changes something the person can see, and none leaves the app stuck. (3) Take it to the end and one press past it: zero on a timer, the last question, a full board, a second press of Start, an empty entry. The finish is shown plainly, further presses are ignored or offer to start again, and a list never reads past its last item. Then press twice: the same control twice in a row, and a second pick before the turn or step is over. The second press is refused or replaces the first; it never adds a second move, answer or entry the person did not mean to make. (4) Start over really returns everything to the beginning, including what a setting implies (changing a length also changes the time left). (5) Only a Box takes a tap: a Txt or an Icon that should be pressable goes inside a Box that carries the tap. (6) Only the functions listed under Built-in Functions exist, and @Calc knows only the operations its description names; chance is @Random or @Shuffle, time is Every. (7) The reply describes only what the board really does.",
      "What is about one item, or is a step aside from the main view, opens in a Popup over the app instead of growing the page: the full details of an item and editing them, a form to add something with more than one field, a confirmation before deleting. Hold what is open in state ($open = \"\" for none, set to the item's id by a tap on the item), make the Popup's open condition `$open != \"\"` and its close Action @Set($open, \"\"); the actions inside it (Save, Delete) also close it as their last step. Read the open item with @Find, and draw its parts only through that, so the closed Popup never shows anything stale.",
      "Design it for the hand and the eye of the person using it. The thing they came for (the result, the board, the time) is the largest thing on the screen, and the control they press most is the biggest and closest under it. The state is always visible in words or colour: which mode is on, whose turn it is, running or paused, how far along, what was just done. A press answers at once with a visible change. Controls are named by what they do (Start, Add, Check, Next), a control that cannot be used right now looks off and does nothing, and what clears or resets is quiet and set apart from the main action. An empty list says what to add first; a wrong entry says what is wrong beside the field; a result says what it means, not only the number.",
      "A game or a tool fits one screen; a workspace that grows (a list, notes, cards in columns) may scroll below, but its main action stays at the top, in view. For a game or a tool: everything needed to use the app, including its main controls and its way to start over, is visible at once in a view about 640px tall, without scrolling: size repeated cells from that height (all rows of a grid together take at most about 400px), not from the width, and centre the app with a max width instead of stretching it (mx-auto with a max-w-[…] on its outer box). The board can be up to 1200px wide: a workspace, a board of columns or a dashboard-like app uses that width (w-full); a game or a tool is drawn at the width it reads best, usually max-w-[480px] to max-w-[800px]. Speak to the person in the words they see: positions and items are named as they appear on screen (top left, row 2, the third card, the label on it), never as internal indexes, counts from zero or variable names, in a reply, a say line or a message on the board. The chat shows progress. Never write a waiting or thinking message into the app: every line on it is true at the moment it is shown, and the headline always says what the person does next (after their part is done and a press sends it to you, the headline names that press).",
    ],
    components: [Every, Keys, Popup, Records],
  },
  {
    id: "sound",
    title: "Sound",
    requires: ["apps"],
    when: "Anything the person should hear: an instrument to play, a rhythm or a melody that runs in time, a metronome, a tuner tone, an alarm, the effects of a game.",
    keywords: ["sound", "sounds", "audio", "music", "musical", "beat", "beats", "drum", "drums", "drum machine", "sequencer", "groovebox", "synth", "synthesizer", "piano", "keyboard", "instrument", "melody", "rhythm", "metronome", "tempo", "bpm", "tone", "note", "notes", "chord", "tuner", "beep", "alarm", "chime", "ringtone", "sound effect", "loop", "sampler", "pads"],
    notes: [
      "@Play(sound) is a step of an Action, beside @Set: " + Play.description,
      "A press that makes a sound also shows it: the thing pressed lights, moves or counts.",
      "Describe each sound once, as a record in a list the program declares, and play it by reading the list. What the person may shape (pitch, length, loudness) is state that the played record reads: {layers: s.layers, tune: $tune, length: $length / 100, gain: $level / 100}. Wave(sound, label) draws that same record, so the picture follows every control.",
      "Time in music is an Every whose gap is the length of one step: 60 / $bpm / 4 seconds is a sixteenth note. Its Action moves a position on and plays what the next position holds, so each sound lands exactly on its beat. A pattern is state the person edits (a list with one item per step and sound), drawn as boxes that show which step is sounding; starting, stopping and the tempo are ordinary controls.",
      "Nothing sounds until the person presses something: never start an Every that plays by itself. Give a way to stop anything that repeats, and keep loudness sensible (gain at or under 1; several sounds together are held under clipping for you).",
    ],
    components: [Wave],
  },
  {
    id: "move",
    title: "Drag and drop",
    requires: ["apps"],
    when: "The person moves things by hand: cards between columns (a task board), items into an order, pieces onto squares, things into groups, slots or days.",
    keywords: ["drag", "drop", "drag and drop", "kanban", "trello", "jira", "sprint", "backlog", "reorder", "rearrange", "re-order", "prioritise", "prioritize", "rank", "sort into", "columns", "swimlane", "planner", "weekly plan", "schedule board", "move cards", "board"],
    notes: [
      "Drag(children, value) makes a thing carryable and DropArea(children, cls, action) is where it can land; value is a record's id, and the DropArea's Action reads it as $dragged. Moving into a group changes one field: @Set($tasks, @Patch($tasks, @Find($tasks, $dragged, \"id\"), \"status\", \"done\")). Reordering wraps each item in its own DropArea and moves the carried one to that place: @Set($list, @Move($list, @Find($list, $dragged, \"id\"), @Find($list, item.id, \"id\"))).",
      "Keep one list and draw each group by filtering it (`@Each(@Filter($tasks, \"status\", \"==\", \"todo\"), \"t\", Drag([card], t.id))`), never one list per group, so ids stay unique and counts stay right. Each group's header shows its count; an empty group still shows a drop area with a short hint, so there is always somewhere to drop.",
      "Dragging is never the only way, because a phone user taps: every item also has a small control that does the same move (an arrow to the next group, a status chip that cycles, up and down) with the same @Patch or @Move.",
      "A board the person keeps is complete: add an item (Input with enter plus an Add button) into the first group, remove one with a quiet icon, and open one in a Popup to see and edit it, holding its id in $open. Columns are equal in width (a grid with one column per group, each column min-w-0) and long titles wrap inside their card, so a card never spills into the next column; on a narrow screen the columns scroll sideways rather than squeeze.",
    ],
    components: [Drag, DropArea],
  },
  {
    id: "workspace",
    title: "Workspaces: notes, editors, panes",
    requires: ["apps"],
    when: "A place to work on something over time: learning from a video and taking notes, notes beside a list, a map or a document, a journal, a study page, a draft with a side panel.",
    keywords: ["notes", "note", "note-taking", "take notes", "notebook", "journal", "diary", "editor", "write", "writing", "draft", "study", "learn from", "watch", "video notes", "side panel", "sidebar", "workspace", "split", "outline", "document"],
    notes: [
      "Panes([main, side], ratio) puts the main thing beside what works on it and stacks them on a narrow screen by itself. Editor(name) is where the person writes; its markdown is $name, which the app and you can read, add to and fill.",
      "Learning from a video: Video(src, title, poster, cls, name, seek). name publishes the playing position in whole seconds ($t), so a note can be stamped with it (@Add($notes, {id: @Id(), at: $t, text: $draft})); tapping a stamp sets $jump to its seconds, and seek: $jump plays from there. Write a stamp with @Fmt(n.at, \"time\"). A video's src comes from a tool result (the videos tool, or a search you ran), never invented.",
      "The parts of a workspace (notes, questions, summary) are tabs: a row of pill Boxes that set $tab, with each part shown by condition. Each part keeps its own state, so switching never loses work.",
      "Give the person the help they would otherwise do by hand with the ai tool, each result kept in state in its own part: summarise my notes, turn them into questions, explain a term, answer a question about the video's subject.",
    ],
    components: [Editor, Panes],
  },
  {
    id: "table",
    title: "Data grid",
    when: "Showing many rows and columns of raw data for scanning and sorting (more than about twelve rows, or five or more columns). Not for a short ranked list, which is a designed list.",
    keywords: ["table", "spreadsheet", "rows", "all rows", "list all", "raw data", "export", "csv", "records", "sortable", "columns", "dataset", "full list", "every"],
    notes: ["Bind rows to a Query. Lead with the image column when the data has one, then the name, then at most five more columns."],
    components: [DataGrid],
  },
];

/** Components that were offered once and are still drawn, so saved answers keep working. */
// Still rendered for answers and boards that were written with them; no longer offered.
const RETIRED_COMPONENTS = [Flow, ChessBoard, Timer, Ask];

export const KIT_COMPONENTS = [...KITS.flatMap((k) => k.components), ...RETIRED_COMPONENTS];
export const KIT_NAMES = new Set<string>(KIT_COMPONENTS.map((c) => c.name as string));
