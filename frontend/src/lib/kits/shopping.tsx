"use client";

import React, { useState } from "react";
import { RangeView, RevealView } from "./visuals";
import { ArrowUpRight, Camera, Images } from "lucide-react";
import { pictureUrl, type ResearchSnapshot } from "../api";
import { K } from "./shared";

type Item = ResearchSnapshot["items"][number];
const horizontal: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };
const small: React.CSSProperties = { fontSize: 12, color: K.muted, lineHeight: 1.5 };
const button: React.CSSProperties = { ...horizontal, borderRadius: K.radius, background: K.surface, color: K.ink, padding: "7px 11px", cursor: "pointer", fontSize: 13, border: "1px solid " + K.line };
const line = "1px solid " + K.line;

export function Comparison({ items, onRemove }: { items: Item[]; onRemove: (id: string) => void }) {
  return (
    <div style={{ border: line, borderRadius: K.radius, minWidth: 0, overflow: "hidden" }}>
      <div style={{ ...horizontal, justifyContent: "space-between", background: K.alt, padding: "10px 14px" }}>
        <strong style={{ fontSize: 14 }}>Compare shortlist</strong>
        <span style={small}>{items.length} listings</span>
      </div>
      <div style={{ overflowX: "auto" }} tabIndex={0} role="region" aria-label="Shortlisted products">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, textAlign: "left" }}>
          <tbody>
            {["Product", "Listed price", "Seller", "Rating", "Details", "Photo check", "Link"].map(field => (
              <tr key={field}>
                <th scope="row" style={{ padding: 10, borderTop: line, ...small, fontWeight: 500, minWidth: 84 }}>{field}</th>
                {items.map(item => (
                  <td key={item.id} style={{ minWidth: 156, maxWidth: 230, padding: 10, borderTop: line, verticalAlign: "top", overflowWrap: "anywhere" }}>
                    {field === "Product" && <>
                      {item.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: "100%", height: 104, padding: 8, background: "#fff", borderRadius: K.radius, objectFit: "contain", marginBottom: 8 }} />
                      )}
                      <strong>{item.title}</strong>
                      <button type="button" style={{ ...small, cursor: "pointer", display: "block", marginTop: 6, textDecoration: "underline" }} onClick={() => onRemove(item.id)}>Remove</button>
                    </>}
                    {field === "Listed price" && <strong style={{ fontSize: 17 }}>{item.price || "Unknown"}</strong>}
                    {field === "Seller" && (item.source || "Unknown")}
                    {field === "Rating" && (item.rating == null ? "—" : item.rating + " / 5")}
                    {field === "Details" && (item.detail || "—")}
                    {field === "Photo check" && (item.visual?.reason || "Not checked")}
                    {field === "Link" && (item.url || item.searchUrl) && <a style={horizontal} target="_blank" rel="noopener noreferrer" href={item.url || item.searchUrl}>
                      {item.url ? "Source" : "Search seller"} <ArrowUpRight size={14} />
                    </a>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PhotoPair({ pictureId, item }: { pictureId: string; item: Item }) {
  const [reveal, setReveal] = useState(false);
  return (
    <div style={{ display: "grid", gap: 10, padding: 12, borderRadius: K.radius, border: line }}>
      <div style={{ ...horizontal, justifyContent:"space-between" }}>
        <strong style={{fontFamily:K.display, fontSize:18}}>Photo comparison</strong>
        <div style={horizontal}>
          {["Side by side", "Drag to compare"].map((text,i) => {
            const active = reveal === Boolean(i);
            return <button type="button" key={text} aria-pressed={active} onClick={() => setReveal(Boolean(i))}
              style={{ ...button, background:active ? K.ink : K.surface, color:active ? K.onInk : K.ink }}>{text}</button>;
          })}
        </div>
      </div>
      {reveal && item.image ? <RevealView key={item.id} left={pictureUrl(pictureId)} right={item.image} labels={["Your photo","Listing photo"]}/> :
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
        {[{ label: "Your photo", src: pictureUrl(pictureId), Icon: Camera }, { label: "Listing photo", src: item.image, Icon: Images }].map(({ label, src, Icon }) => (
          <div key={label}>
            <div style={{ ...horizontal, ...small, marginBottom: 6 }}><Icon size={14} />{label}</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={label} referrerPolicy="no-referrer" style={{ objectFit: "contain", width: "100%", height: "clamp(140px, 26vw, 255px)", background: "#fff", borderRadius: K.radius }} />
          </div>
        ))}
      </div>}
      <div aria-live="polite">
        <div style={{ ...horizontal, justifyContent: "space-between", fontSize: 14 }}>
          <strong style={{ flex: "1 1 180px" }}>{item.title}</strong>
          <strong>{item.price}</strong>
        </div>
        <div style={small}>{item.visual?.reason || "Compare the shape, markings and colour. This listing hasn’t been checked visually."}</div>
      </div>
    </div>
  );
}

export function StorePages({ result }: { result: ResearchSnapshot }) {
  if (!result.pages?.length) return null;
  return (
    <details open={result.items.length === 0} style={{ borderRadius: K.radius, padding: 12, border: line }}>
      <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 600 }}>Related pages · {result.pages.length}</summary>
      <p style={{ ...small, margin: "6px 0" }}>Found separately via {result.pagesVia}. These pages may show different variants and prices.</p>
      {result.pages.map(page => (
        <a key={page.url} href={page.url} target="_blank" rel="noopener noreferrer" style={{ ...horizontal, flexWrap: "nowrap", padding: "9px 0", color: K.ink, borderTop: line }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, overflowWrap: "anywhere" }}><span style={{ ...small, display: "block" }}>{page.source}</span>{page.title}</span>
          <ArrowUpRight size={16} />
        </a>
      ))}
    </details>
  );
}

export function PriceFilter({ budget, onBudget, currency, amounts }: {
  budget: string; onBudget: (v: string) => void; currency: string; amounts: number[];
}) {
  const maximum = Math.max(...amounts);
  const priceField = <label className="lr-budget">
    Max price
    <span className="lr-field">{currency}
      <input aria-label="Maximum listed price" value={budget} onChange={e => onBudget(e.target.value)}
        type="number" min={0} step="any" placeholder="Any" />
    </span>
  </label>;
  if (!amounts.some(n => n < maximum)) return priceField;
  return <RangeView label="Price ceiling" unit={currency} values={amounts} valueField={priceField}
    cutoff={budget ? Number(budget) : maximum}
    onChange={n => onBudget(n >= maximum ? "" : String(Math.round(n * 100) / 100))} />;
}
