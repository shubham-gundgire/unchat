"use client";

import React, { useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Clock3, MapPin, Play, Plus, RotateCcw, X } from "lucide-react";
import type { ResearchSnapshot } from "../api";
import { useControl } from "../openui-canvas";
import { usePreview } from "../openui-context";
import { directions, distanceText, isPlace, km, readPlan, suggest, type Plan, type Stop } from "./itinerary";
import { PlaceMap } from "./place-map";
import { StoryView } from "./visuals";
import { K } from "./shared";

const row: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const meta: CSSProperties = { fontSize: 12, color: K.muted, lineHeight: 1.5 };
const box: CSSProperties = { border: "1px solid " + K.line, background: K.surface, borderRadius: K.radius, overflow: "hidden" };
const grid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,215px),1fr))", gap: 12 };
const heading: CSSProperties = { fontFamily: K.display, fontSize: 19, fontWeight: 600, margin: 0 };
const button: CSSProperties = { ...box, display: "inline-flex", gap: 5, alignItems: "center", justifyContent: "center",
  padding: "6px 9px", minHeight: 34, fontSize: 13, cursor: "pointer", color: K.ink };
const active = { ...button, color: K.onInk, background: K.ink };
const out = { target: "_blank", rel: "noopener noreferrer" };
const disabled = "disabled:opacity-45 disabled:cursor-not-allowed";

function Photo({ src, height }: {src?: string; height: number}) {
  const [failed, setFailed] = useState(false);
  return src && !failed
    // eslint-disable-next-line @next/next/no-img-element
    ? <img alt="" src={src} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}
        style={{ height, width: "100%", objectFit: "cover", display: "block" }} />
    : <div style={{ height, display: "grid", placeItems: "center", background: K.alt, color: K.muted }}><MapPin /></div>;
}

function Listings({ data }: { data: ResearchSnapshot }) {
  const [playing, play] = useState("");
  return <>
    {!!data.pages?.length && <div style={{ display: "grid", gap: 8 }}>
      <h3 style={heading}>Check listings</h3>
      <span style={meta}>Confirm dates, showtimes and prices on the venue or listing site.</span>
      {data.pages.map((p, i) => <a key={i} {...out} href={p.url} style={{ ...box, ...row, fontSize: 14, padding: 10 }}>
        <span style={{ flex: 1 }}>{p.title}</span><span style={meta}>{p.source}</span><ArrowUpRight size={15} />
      </a>)}
    </div>}
    {!!data.clips?.length && <div style={{ display: "grid", gap: 8 }}>
      <h3 style={heading}>Related videos</h3>
      <div style={grid}>{data.clips.map((clip, i) => {
        const id = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(clip.url)?.[1];
        return <div key={i} style={box}>
          {id && playing === id ? <iframe src={"https://www.youtube-nocookie.com/embed/" + id}
            title={clip.title} referrerPolicy="strict-origin-when-cross-origin" allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation" style={{ width: "100%", aspectRatio: "16/9", border: 0 }} />
            : id && <button type="button" onClick={() => play(id)} aria-label={"Load video " + clip.title}
              style={{ position: "relative", display: "block", width: "100%", cursor: "pointer" }}>
              <Photo src={clip.image} height={132} />
              <span style={{ ...active, position: "absolute", left: 10, bottom: 10 }}><Play size={14} /> Watch</span>
            </button>}
          <a href={clip.url} {...out} style={{ fontSize: 13, padding: 10, display: "block" }}>{clip.title} ↗</a>
        </div>;
      })}</div>
    </div>}
  </>;
}

export function OutingPanel({ initial }: { initial: ResearchSnapshot }) {
  const preview = usePreview();
  const editable = !preview && !initial.readOnly;
  const places = initial.items.filter(isPlace);
  const days = initial.outing?.days || 1;
  const defaults = suggest(places, days);
  const restore = (raw: unknown) => {
    const parsed = readPlan(raw);
    return parsed?.length === days ? parsed : undefined;
  };
  const [plan, setPlan] = useControl<Plan>("route_" + initial.searchId, restore(initial.sharedPlan) || defaults,
    { text: value => JSON.stringify(value), read: restore });
  const [day, setDay] = useState(0);
  const [group, setGroup] = useState("");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [highlight, setHighlight] = useState("");
  const [rating, setRating] = useState(false);
  const stops = plan[day];
  const dayOf = new Map(plan.flatMap((list, i) => list.map(s => [s.id, i] as const)));
  const selected = stops.map(stop => places.find(p => p.id === stop.id));
  const route = selected.filter(p => p !== undefined);
  const complete = route.length === stops.length;
  const url = complete && directions(route);
  const groups = [...new Set(places.map(p => p.group).filter(Boolean))];
  const choices = places.filter(p => (!group || group === p.group) &&
    (p.title + " " + p.detail).toLowerCase().includes(query.trim().toLowerCase()));
  if (rating) choices.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const exploring = showAll || !route.length || !complete;
  const pins = exploring ? choices : route;
  const focus = Math.max(0, pins.findIndex(p => p.id === highlight));
  function change(next: Stop[]) {
    setPlan(plan.map((list, i) => i === day ? next : list));
    setShowAll(false);
  }
  function move(i: number, offset: number) {
    const next = [...stops];
    [next[i], next[i + offset]] = [next[i + offset], next[i]];
    change(next);
  }
  return <section style={{ display: "grid", gap: 16, minWidth: 0, color: K.ink, background: K.surface, overflowWrap: "anywhere" }}>
    <header>
      <div style={{ ...row, ...heading }}><MapPin size={18} />{initial.query}</div>
      <div style={meta}>{places.length} places · {initial.via} · Checked {new Date(initial.checkedAt).toLocaleString()}</div>
    </header>
    {!!initial.unavailable?.length && <p role="status" style={meta}>No separate results for {initial.unavailable.join(", ")}.</p>}
    {!!places.length && <>
      <div style={row}>
        {plan.map((_, i) => <button type="button" key={i} style={day === i ? active : button} aria-pressed={day === i}
          onClick={() => { setDay(i); setShowAll(false); setHighlight(""); }}>{days === 1 ? "Your route" : "Day " + (i + 1)}</button>)}
        {complete && !!route.length && <button type="button" style={button} aria-pressed={showAll}
          onClick={() => setShowAll(!showAll)}>{showAll ? "Map route" : "Map all matches"}</button>}
        {url && <a {...out} href={url} style={{ ...button, marginLeft: "auto" }}>Directions <ArrowUpRight size={14} /></a>}
      </div>
      {!!pins.length && <div className="vk-places">
        <StoryView label={exploring ? "Place" : "Stop"} compact index={focus} onChange={i => setHighlight(pins[i].id)}
          items={pins.map(p => ({
            title: p.title, detail: p.detail, image: p.image,
            label: [p.type || p.group, p.rating && "★ " + p.rating, p.price].filter(Boolean).join(" · "),
          }))}/>
        {!preview && <PlaceMap route={!exploring} cls="vk-place-map" selected={focus}
          points={pins.map(p => ({ lat: p.lat, lng: p.lng, label: p.title, note: p.detail }))}
          onPick={i => setHighlight(pins[i].id)} />}
      </div>}
      <div style={box}>
        <div style={{ ...row, justifyContent: "space-between", background: K.alt, padding: 12 }}>
          <strong style={{ fontSize: 14 }}>{stops.length} {stops.length === 1 ? "stop" : "stops"}{days > 1 && " · Day " + (day + 1)}</strong>
          {editable && <button style={button} type="button" onClick={() => {
            const other = new Set(plan.flatMap((s,i) => i === day ? [] : s.map(x => x.id)));
            change(defaults[day].filter(s => !other.has(s.id)));
          }}><RotateCcw size={13} /> Reset day</button>}
        </div>
        {!stops.length && <div style={{ ...meta, padding: 12 }}>{editable ? "Add a stop from the places below." : "No stops planned."}</div>}
        {stops.map((s, i) => {
          const p = selected[i], prev = selected[i - 1];
          const alternatives = places.filter(place => !dayOf.has(place.id) && (!p || place.group === p.group));
          if (prev) alternatives.sort((a, b) => km(prev, a) - km(prev, b));
          return <div key={s.id} style={{ ...row, padding: 12, borderTop: "1px solid " + K.line, background: highlight === s.id ? K.alt : undefined }}>
            <span style={{ ...active, cursor: "default", borderRadius: "50%", width: 34 }}>{i + 1}</span>
            <div style={{ flex: "1 1 135px", fontSize: 14 }}>
              {p ? <a href={p.url} {...out}><strong>{p.title} ↗</strong></a> : "No longer in these results"}
              <div style={meta}>{p?.group}{prev && p && " · " + distanceText(km(prev, p)) + " from previous stop"}</div>
              {editable && !!alternatives.length && <select value="" style={{ ...button, maxWidth: "100%", width: 116, marginTop: 6 }}
                aria-label={"Swap stop " + (i + 1)} onChange={e => {
                  const id = e.target.value;
                  if (id) change(stops.map((v, j) => i === j ? { ...v, id } : v));
                }}>
                <option value="" disabled>Swap stop</option>
                {alternatives.map(a => <option key={a.id} value={a.id}>{a.title}{prev && " · " + distanceText(km(prev, a))}</option>)}
              </select>}
            </div>
            {editable ? <div style={{ ...row, gap: 4 }}>
              <input style={button} type="time" aria-label={"Planned arrival at stop " + (i + 1)} value={s.time || ""}
                onChange={e => change(stops.map((v, j) => i === j ? { id: v.id, time: e.target.value || undefined } : v))} />
              {[-1, 1].map(offset => <button key={offset} type="button" style={button} className={disabled} disabled={!stops[i + offset]}
                aria-label={"Move stop " + (i + 1) + (offset < 0 ? " up" : " down")} onClick={() => move(i, offset)}>
                {offset < 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />}</button>)}
              <button style={button} type="button" aria-label={"Remove stop " + (i + 1)}
                onClick={() => change(stops.filter((_, j) => i !== j))}><X size={14} /></button>
            </div> : s.time && <strong>{s.time}</strong>}
          </div>;
        })}
        {!!stops.length && <div style={{ ...meta, padding: 12 }}>Times are planned arrivals. Distances are straight-line estimates.</div>}
      </div>
    </>}
    {!preview && <Listings data={initial} />}
    {!preview && !!places.length && <>
      <h3 style={heading}>Explore places</h3>
      <div style={row}>
        {groups.length > 1 && ["", ...groups].map(g => <button key={g} style={group === g ? active : button} aria-pressed={group === g}
          type="button" onClick={() => { setGroup(g || ""); setShowAll(true); }}>{g || "All"}</button>)}
        <input type="search" value={query} placeholder="Name or neighbourhood" aria-label="Filter places" style={{ ...button, cursor: "text", flex: "1 1 160px", minWidth: 0 }}
          onChange={e => { setQuery(e.target.value); setShowAll(true); }} />
        <button type="button" style={rating ? active : button} aria-pressed={rating} onClick={() => setRating(!rating)}>Top rated</button>
      </div>
      {!choices.length && <div style={meta}>No matches. Try another name or category.</div>}
      <div style={grid}>{choices.map((p, index) => {
        const used = dayOf.get(p.id) ?? -1;
        return <article key={p.id} style={{ ...box, display: "flex", flexDirection: "column", outline: highlight === p.id ? "2px solid " + K.ink : undefined }}>
          <Photo src={p.image} height={145} />
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 8, padding: 12 }}>
            <div style={meta}>{exploring && (index + 1) + " · "}{p.type || p.group}{p.rating && " · ★ " + p.rating}{p.price && " · " + p.price}</div>
            <strong style={{ fontSize: 15 }}>{p.title}</strong>
            <div style={meta}>{p.detail}</div>
            {p.hours ? <details style={meta}>
              <summary style={{ cursor: "pointer" }}>Weekly hours</summary>
              {Object.entries(p.hours).map(([name, hours]) => <div key={name} style={{ ...row, justifyContent: "space-between" }}>
                <span style={{ textTransform: "capitalize" }}>{name}</span>{hours}
              </div>)}
            </details> : <div style={{ ...row, ...meta }}><Clock3 size={12} /> Hours unconfirmed</div>}
            <div style={{ ...row, marginTop: "auto", fontSize: 13 }}>
              <a href={p.url} {...out}>Map ↗</a>
              {p.website && <a href={p.website} {...out}>Website ↗</a>}
              {editable && <button type="button" className={disabled} disabled={used >= 0 || stops.length >= 5} style={{ ...active, marginLeft: "auto" }}
                onClick={() => change([...stops, { id: p.id }])}>
                {used >= 0 ? days > 1 ? "On day " + (used + 1) : "Added" : stops.length >= 5 ? "Day full" : <><Plus size={14} />{days > 1 ? "Day " + (day + 1) : "Add stop"}</>}
              </button>}
            </div>
          </div>
        </article>;
      })}</div>
    </>}
  </section>;
}
