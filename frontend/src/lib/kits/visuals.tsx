"use client";

import React, { useEffect, useRef, useState } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { ArrowLeft, ArrowRight, ChevronsLeftRight, ImageOff } from "lucide-react";
import { z } from "zod/v4";
import { useControl } from "../openui-canvas";
import { useDS, usePreview } from "../openui-context";
import { K } from "./shared";
import "./visuals.css";

const numberControl = {
  text: String,
  typed: (n: number) => n,
  read: (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : undefined,
};

function publicImage(src?: string) {
  if (typeof src !== "string" || !/^https:\/\//i.test(src)) return;
  try {
    const url = new URL(src);
    if (!url.username && !url.password && !url.pathname.includes("/api/media/picture/")) return url.href;
  } catch { return; }
}

const chapter = z.object({
  title: z.string(), detail: z.string(), label: z.string().optional(), image: z.string().optional(),
});
type Chapter = z.infer<typeof chapter>;

function Cover({ item, index }: { item: Chapter; index: number }) {
  const [broken, setBroken] = useState(false);
  return <div className="vk-cover">
    {!broken && item.image ?
      // eslint-disable-next-line @next/next/no-img-element
      <img src={item.image} alt={item.title} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      : <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>}
  </div>;
}

// Both generated chapters and provider-backed maps drive this same view.
export function StoryView({ items, index, onChange, label = "Chapter", compact = false }: {
  items: Chapter[]; index: number; onChange: (n: number) => void; label?: string; compact?: boolean;
}) {
  const preview = usePreview();
  const active = Math.max(0, Math.min(items.length - 1, Math.floor(index)));
  const item = items[active];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const current = el?.children[active];
    if (!el || !current) return;
    const bounds = el.getBoundingClientRect(), selected = current.getBoundingClientRect();
    if (selected.left < bounds.left) el.scrollLeft += selected.left - bounds.left;
    if (selected.right > bounds.right) el.scrollLeft += selected.right - bounds.right;
  }, [active, items.length]);
  if (!item) return null;
  return <section className="vk-story" aria-label={label} aria-roledescription="carousel" data-compact={compact}
    onKeyDown={e => {
      if (preview || e.altKey || e.ctrlKey || e.metaKey) return;
      const next = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: items.length - 1 }[e.key];
      if (next == null) return;
      e.preventDefault();
      onChange(Math.max(0, Math.min(items.length - 1, next)));
    }}>
    <div className="vk-story-body">
      <Cover item={item} index={active} key={item.image || active} />
      <div className="vk-story-copy" aria-live="polite" aria-atomic="true">
        <div className="vk-kicker">{label} {active + 1} / {items.length}</div>
        <strong>{item.title}</strong>
        {item.label && <span>{item.label}</span>}
        <p>{item.detail}</p>
      </div>
    </div>
    {!preview && items.length > 1 && <div className="vk-nav">
      <button type="button" aria-label={"Previous " + label} disabled={!active} onClick={() => onChange(active - 1)}><ArrowLeft size={17}/></button>
      <div className="vk-strip" ref={strip}>
        {items.map((entry,i) => <button type="button" key={i} aria-current={i === active ? "step" : undefined}
          aria-label={label + " " + (i + 1) + " · " + entry.title} title={entry.title} onClick={() => onChange(i)}>
          <span>{i + 1}</span>
        </button>)}
      </div>
      <button type="button" aria-label={"Next " + label} disabled={active === items.length - 1} onClick={() => onChange(active + 1)}><ArrowRight size={17}/></button>
    </div>}
  </section>;
}

export const StoryDeck = defineComponent({
  name: "StoryDeck",
  description: "Interactive illustrated walkthrough. name controls the zero-based chapter index. Give 2–12 ordered chapters with title, detail, optional label and optional source image. Without images it uses numbered artwork.",
  props: z.object({ name: z.string(), chapters: z.array(chapter), label: z.string().optional() }),
  component: function Deck({ props }) {
    const [index, set] = useControl<number>(props.name, 0, numberControl);
    const ds = useDS();
    const items = (Array.isArray(props.chapters) ? props.chapters : []).filter(c => c && typeof c.title === "string" && typeof c.detail === "string")
      .slice(0, 12).map(c => ({
        title: c.title, detail: c.detail, label: typeof c.label === "string" ? c.label : undefined,
        image: typeof c.image === "string" && c.image.startsWith("asset:") ? ds.resolveAsset(c.image.slice(6)) || undefined : publicImage(c.image),
      }));
    return <StoryView items={items} index={index} onChange={set} label={props.label}/>;
  },
});

function format(n: number, unit: string) {
  const v = n.toLocaleString(unit === "₹" ? "en-IN" : "en-US", { maximumFractionDigits: 6 });
  return /^[^a-z]*[$£€₹¥]|^(?:CA|A|US)\$/i.test(unit) ? unit + v : v + (unit ? " " + unit : "");
}

// Equal-width numeric bins. Duplicates each count once. A partially selected
// bin shows both sides of the cutoff so totals always match the filtered list.
export function distribution(values: number[], cutoff: number) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  const min = sorted[0], max = sorted.at(-1);
  if (max == null || min === max || !Number.isFinite(max - min)) return;
  const size = Math.max(8, Math.min(36, Math.ceil(Math.sqrt(sorted.length) * 3)));
  const bins = Array.from({length:size}, () => ({ count: 0, selected: 0 }));
  let count = 0;
  for (const v of sorted) {
    const bin = bins[Math.min(size - 1, Math.floor((v - min) / (max - min) * size))];
    bin.count++;
    if (v <= cutoff) { bin.selected++; count++; }
  }
  return { min, max, bins, count, total: sorted.length, peak: Math.max(...bins.map(b => b.count)) };
}

export function RangeView({ values, cutoff, unit = "", label, onChange, valueField }: {
  valueField?: React.ReactNode;
  values: number[]; cutoff: number; unit?: string; label: string; onChange: (n: number) => void;
}) {
  const preview = usePreview();
  const data = distribution(values, cutoff);
  if (!data) return null;
  const { min, max, count, bins, total, peak } = data;
  const limit = Math.min(max, Math.max(min, cutoff));
  const value = format(cutoff, unit);
  return <div className="vk-range">
    <div className="vk-between">
      {valueField ?? <div><div className="vk-kicker">{label}</div><strong>{value}</strong></div>}
      <span aria-live="polite">{count} of {total} at or below</span>
    </div>
    <div className="vk-bars" aria-hidden="true">
      {bins.map((bin,i) => <div key={i} style={{height: bin.count ? bin.count * 100 / peak + "%" : 2}}>
        <div style={{height: bin.count ? bin.selected * 100 / bin.count + "%" : 0}}/>
      </div>)}
    </div>
    {!preview && <input aria-label={label} type="range" min={min} max={max} step="any" value={limit}
      aria-valuetext={format(limit, unit)} onChange={e => onChange(Number(e.target.value))}/>}
    <div className="vk-between"><span>{format(min, unit)}</span><span>{format(max, unit)}</span></div>
  </div>;
}

export const RangeLens = defineComponent({
  name: "RangeLens",
  description: "A histogram with a draggable upper limit. name is the numeric cutoff, initially the maximum. Supply comparable observations in a single unit. Use $name to filter related content.",
  props: z.object({ name:z.string(), values:z.array(z.number()), label:z.string(), unit:z.string().optional() }),
  component: function Lens({ props }) {
    const values = (Array.isArray(props.values) ? props.values : []).filter(Number.isFinite).slice(0, 10000);
    const [value,set] = useControl<number>(props.name, values.length ? Math.max(...values) : 0, numberControl);
    if (!values.length) return <span style={{color:K.muted}}>No numeric values</span>;
    if (Math.min(...values) === Math.max(...values)) return <strong>{props.label} · {format(values[0],props.unit || "")}</strong>;
    return <RangeView values={values} cutoff={value} onChange={set} label={props.label} unit={props.unit}/>;
  },
});

export function RevealView({ left, right, labels }: { left: string; right: string; labels: string[] }) {
  const [split, set] = useState(50);
  const [failed, fail] = useState(false);
  const preview = usePreview();
  if (failed) return <div className="vk-missing"><ImageOff size={18}/> Both images are needed for the comparison.</div>;
  return <div className="vk-reveal">
    {[right,left].map((src,i) =>
      // eslint-disable-next-line @next/next/no-img-element
      <img key={i} alt={labels[1-i]} src={src} referrerPolicy="no-referrer" draggable={false} onError={() => fail(true)}
        style={{clipPath: i ? "inset(0 " + (100-split) + "% 0 0)" : undefined}}/>)}
    <div className="vk-between">{labels.map((s,i) => <span key={i}>{s}</span>)}</div>
    <div className="vk-seam" style={{left:split+"%"}}><ChevronsLeftRight size={34}/></div>
    {!preview && <input type="range" min={0} max={100} value={split} aria-label={"Reveal " + labels[0] + " over " + labels[1]}
      aria-valuetext={split + "% " + labels[0]} onChange={e => set(Number(e.target.value))}/>}
  </div>;
}

export const ImageReveal = defineComponent({
  name:"ImageReveal",
  description:"Drag across two related public images to compare details. Both sources must be HTTPS images from data or asset keys. Supply descriptive left and right labels.",
  props:z.object({ left:z.string(), right:z.string(), leftLabel:z.string(), rightLabel:z.string() }),
  component:function Reveal({props}) {
    const ds = useDS();
    const resolve = (s:string) => typeof s === "string" && s.startsWith("asset:") ? ds.resolveAsset(s.slice(6)) : publicImage(s);
    const a = resolve(props.left), b = resolve(props.right);
    return a && b ? <RevealView key={a+b} left={a} right={b} labels={[props.leftLabel,props.rightLabel]}/> : <span>Two source images are required.</span>;
  },
});
