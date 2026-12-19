"use client";

import React, { createContext, useContext, useRef, useState } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { ArrowUpRight, Bookmark, ChevronDown, ChevronLeft, ChevronRight, ImageOff, Search, Star } from "lucide-react";
import { z } from "zod/v4";
import { runAppTool, type ResearchSnapshot } from "../api";
import { useControl } from "../openui-canvas";
import { usePreview } from "../openui-context";
import { K } from "./shared";
import { OutingPanel } from "./outing";
import "./research.css";
import { Comparison, PhotoPair, PriceFilter, StorePages } from "./shopping";

export const ResearchContext = createContext<Record<string, ResearchSnapshot> | undefined>(undefined);

const PAGE_SIZE = 6;
const meta: React.CSSProperties = { color: K.muted, fontSize: 12, lineHeight: 1.5 };

function ListingImage({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  return !src || failed
    ? <span className="lr-missing"><ImageOff size={20} />Image unavailable</span>
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function ResultsPanel({ initial }: { initial: ResearchSnapshot }) {
  const preview = usePreview();
  const [result, setResult] = useState(initial);
  const [query, setQuery] = useState(initial.query);
  const [pending, setPending] = useState<"search" | "more" | null>(null);
  const busy = pending !== null;
  const [page, setPage] = useState(1);
  const [priceOpen, setPriceOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [order, setOrder] = useState("original");
  const [savedOnly, setSavedOnly] = useState(false);
  const [saved, setSaved] = useControl<string[]>("shortlist_" + initial.searchId, [], {
    text: values => values.join(","),
    read: value => typeof value === "string" ? value.split(",").filter(Boolean) : undefined,
  });
  const [budget, setBudget] = useState("");
  const [similar, setSimilar] = useState(false);
  const [compare, setCompare] = useState(false);
  const [picked, setPicked] = useState("");
  const selected = result.items.filter(item => saved.includes(item.id));
  const savedCount = selected.length;
  const shopping = result.kind === "shopping";
  const hasSimilar = result.items.some(item => item.visual?.match === "similar");
  const currencies = new Set(result.items.filter(x => x.amount != null).map(x => x.price.replace(/[\d.,\s]/g, "")));
  const byPrice = currencies.size === 1 && !currencies.has("");
  const byRating = result.items.some(x => x.rating != null);
  const matches = result.items.filter(item => (!savedOnly || saved.includes(item.id)) &&
    (!similar || item.visual?.match === "similar"));
  const items = matches.filter(item => !budget || (item.amount != null && item.amount <= Number(budget)));
  const amounts = matches.flatMap(item => item.amount == null ? [] : [item.amount]);
  if (order === "price" && byPrice) items.sort((a, b) => (a.amount ?? Infinity) - (b.amount ?? Infinity));
  if (order === "rating") items.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));

  if (order === "original" && hasSimilar) {
    const score = (item: typeof items[number]) => item.visual?.match === "similar" ? 0 : item.visual?.match === "different" ? 2 : 1;
    items.sort((a, b) => score(a) - score(b));
  }
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const offset = (current - 1) * PAGE_SIZE;
  const visible = items.slice(offset, offset + PAGE_SIZE);
  const featured = visible.find(i => i.id === picked && i.image) || visible.find(i => i.image);
  const firstNumber = Math.max(1, Math.min(current - 1, totalPages - 2));
  const numbers = Array.from({ length: Math.min(totalPages, 3) }, (_, i) => firstNumber + i);
  // Older saved boards truncated merged feeds at 12. A refresh can recover
  // discarded offers, but guessing a provider offset would skip them.
  const legacy = result.nextBatch === undefined && result.items.length === 12;
  const canLoad = shopping && (result.nextBatch || legacy) && !initial.readOnly && !savedOnly && !similar;

  function goToPage(number: number) {
    setPage(number);
    setNotice("");
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    });
  }

  async function loadMore() {
    if (!canLoad || busy) return;
    setPending("more");
    setNotice("");
    try {
      const next = await runAppTool("research", {
        query: result.query, kind: result.kind, country: result.country, nextBatch: result.nextBatch,
      }) as Pick<ResearchSnapshot, "items" | "nextBatch" | "via" | "checkedAt">;
      const known = new Set(result.items.map(item => item.id));
      const fresh = next.items.filter(item => {
        if (known.has(item.id)) return false;
        known.add(item.id);
        return true;
      });
      const combined = [...result.items, ...fresh];
      const includesAmazon = (result.via + next.via).includes("Amazon");
      const source = result.via === "Monid · Amazon" ? next.via : result.via;
      setResult({
        ...result, items: combined, nextBatch: next.nextBatch ?? null,
        via: includesAmazon && !source.includes("Amazon") ? source + " + Amazon" : source,
        priceUnavailable: !combined.some(item => item.price),
      });
      const added = fresh.filter(item => !budget || (item.amount != null && item.amount <= Number(budget))).length;
      const currencyChanged = byPrice && fresh.some(item => item.amount != null && !currencies.has(item.price.replace(/[\d.,\s]/g, "")));
      if (currencyChanged) {
        setBudget("");
        if (order === "price") setOrder("original");
      }
      if (added || currencyChanged) {
        // A partially filled page gets the first newly appended records.
        goToPage(order === "original" && !currencyChanged ? Math.floor(items.length / PAGE_SIZE) + 1 : 1);
        if (currencyChanged) setNotice("Mixed currencies. Price controls are unavailable.");
        else if (order !== "original") setNotice("Updated the ranking with the new results.");
      } else {
        setNotice(next.nextBatch ? (legacy ? "Search updated. You can now load the next batch." : "No new matches in this batch.") : "No more matching listings.");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn’t load more results. Try again.");
    } finally {
      setPending(null);
    }
  }

  async function search() {
    if (!query.trim() || busy || preview || initial.readOnly) return;
    setError("");
    setPending("search");
    setNotice("");
    try {
      const next = await runAppTool("research", { query: query.trim(), kind: result.kind, country: result.country }) as ResearchSnapshot;
      if (next.priceUnavailable && result.items.length && next.query === result.query) {
        setError("Prices are temporarily unavailable.");
        return;
      }
      if (initial.pictureId && next.query === initial.query) {
        next.items = next.items.map(item => {
          const reviewed = initial.items.find(prior => prior.id === item.id && prior.image === item.image);
          return reviewed?.visual ? { ...item, visual: reviewed.visual } : item;
        });
      }
      setResult(next);
      setCompare(false);
      setBudget("");
      setSimilar(false);
      setPicked("");
      setOrder("original");
      setPage(1);
      setPriceOpen(false);
      setSavedOnly(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed. Try again.");
    } finally {
      setPending(null);
    }
  }

  const changed = query.trim() !== result.query;
  return (
    <section aria-label="Live results" aria-busy={busy} className="lr-panel">
      <div className="lr-meta">
        <strong style={{ color: K.ink }}>{result.via}{result.country && " · " + result.country.toUpperCase()}</strong>
        <time dateTime={result.checkedAt}>Checked {new Date(result.checkedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
      </div>
      {shopping && initial.pictureId && featured && !preview && !initial.readOnly &&
        <PhotoPair pictureId={initial.pictureId} item={featured} />}
      {!preview && <>
        {(!initial.readOnly || result.items.length > 0) && <div className="lr-toolbar">
          {!initial.readOnly && <div className="lr-search">
            <label className="lr-field"><Search size={17} aria-hidden />
              <input type="search" placeholder="Search" aria-label="Search terms" maxLength={300} value={query} disabled={busy}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void search(); } }} />
            </label>
            <button type="button" onClick={search} disabled={busy || !query.trim()}
              className="lr-action lr-primary">
              {pending === "search" ? "Searching…" : "Search"}
            </button>
          </div>}
          {result.items.length > 0 && <div className="lr-tools">
            {shopping && byPrice && <button type="button" className="lr-action" aria-expanded={priceOpen}
              onClick={() => setPriceOpen(!priceOpen)}>
              {budget ? "≤ " + [...currencies][0] + budget : "Price"} <ChevronDown size={15} aria-hidden />
            </button>}
            {(byPrice || byRating) && <div className="lr-sort">
              <select aria-label="Sort results" value={order} disabled={busy} onChange={e => { setOrder(e.target.value); setPage(1); setNotice(""); }}>
                <option value="original">Relevance</option>
                {byPrice && <option value="price">Lowest price</option>}
                {byRating && <option value="rating">Top rated</option>}
              </select>
              <ChevronDown size={16} aria-hidden />
            </div>}
            <button type="button" aria-pressed={savedOnly} className="lr-action"
              aria-label={"Shortlist · " + savedCount} disabled={busy}
              onClick={() => { setSavedOnly(!savedOnly); setPage(1); setNotice(""); }}>
              <Bookmark size={15} fill={savedOnly ? "currentColor" : "none"} /><span>Shortlist</span>{savedCount}</button>
          </div>}
        </div>}
        {error && <div role="alert" style={meta}>{error} Previous results kept.</div>}
        {(changed || result.query !== initial.query) && <div style={meta}>Showing “{result.query}”{result.query !== initial.query && " · This search only changes this panel."}</div>}
        {shopping && byPrice && priceOpen && <fieldset className="lr-price-filter" disabled={busy}>
          <PriceFilter budget={budget} onBudget={value => { setBudget(value); setPage(1); setNotice(""); }}
            amounts={amounts} currency={[...currencies][0]} />
        </fieldset>}
      </>}
      {result.priceUnavailable && items.length > 0 && <div style={meta}>Live prices are unavailable. Check the seller links for current prices.</div>}
      <div className="lr-status">
        <div role="status" ref={heading} tabIndex={-1}>
          {items.length ? <strong>{totalPages > 1 && !preview && (offset + 1) + "–" + (offset + visible.length) + " of "}{items.length} {items.length === 1 ? "result" : "results"}</strong> :
            result.priceUnavailable ? "Live prices are unavailable. Check the related pages or search again." :
            !result.items.length ? "No results returned. Try a broader search." :
            savedOnly && !savedCount ? "Use the bookmark on a result to shortlist it." : "No matches with these settings."}
        </div>
        {shopping && !preview && hasSimilar && <button type="button" className="lr-action" aria-pressed={similar}
          disabled={busy} onClick={() => { setSimilar(!similar); setPage(1); setNotice(""); }}>Visually similar</button>}
        {shopping && !preview && savedCount > 1 && <button type="button" className="lr-action lr-primary" aria-pressed={compare}
          onClick={() => setCompare(!compare)}>{compare ? "Hide comparison" : "Compare " + savedCount}</button>}
        {shopping && !preview && items.length > 0 && savedCount < 2 && result.items.length > 1 &&
          <span>{savedCount ? "Save one more to compare" : "Bookmark two to compare"}</span>}
        {shopping && !items.length && result.items.length > 0 &&
          <button type="button" style={{ cursor: "pointer", marginLeft: 8, textDecoration: "underline" }}
            disabled={busy} onClick={() => { setPage(1); setSavedOnly(false); setBudget(""); setSimilar(false); setNotice(""); }}>Clear filters</button>}
      </div>
      {shopping && !preview && compare && savedCount > 1 &&
        <Comparison items={selected} onRemove={id => setSaved(saved.filter(s => s !== id))} />}
      {items.length > 0 && <div className="lr-grid">
        {visible.map(item => {
          const key = item.id;
          const pinned = saved.includes(key);
          const bookmark = !preview && <button type="button" className="lr-bookmark"
            aria-label={"Shortlist " + item.title} aria-pressed={pinned}
            onClick={() => setSaved(pinned ? saved.filter(s => s !== key) : [...saved, key].slice(-120))}>
            <Bookmark size={18} fill={pinned ? "currentColor" : "none"} />
          </button>;
          return <article key={key} className="lr-card" data-saved={pinned}>
            {(shopping || item.image) && <div className="lr-media" data-product={shopping}>
              <ListingImage key={item.image} src={item.image} />
              {bookmark}
            </div>}
            <div className="lr-body">
              <div className="lr-seller">
                <span>{item.source}</span>
                {item.rating != null && <span className="lr-rating"><Star size={14} fill="currentColor" />{item.rating}</span>}
                {!shopping && !item.image && bookmark}
              </div>
              <strong className="lr-title">{item.title}</strong>
              {item.visual && <div style={{ ...meta, padding: 10, background: K.alt, borderRadius: K.radius }}>
                <strong style={{ color: K.ink, display: "block" }}>
                  {{ similar: "Visually similar", different: "Visible differences", unclear: "Uncertain match" }[item.visual.match]}
                </strong>
                {item.visual.reason}
              </div>}
              {initial.pictureId && !preview && !initial.readOnly && item.image &&
                <button type="button" aria-pressed={item.id === featured?.id} className="lr-action"
                  onClick={event => {
                    setPicked(item.id);
                    event.currentTarget.closest("section")?.scrollIntoView({ block: "start" });
                  }}>{item.id === featured?.id ? "Shown beside your photo" : "Compare with my photo"}</button>}
              {item.detail && <p style={{ ...meta, margin: 0 }}>{item.detail}</p>}
            </div>
            {(item.price || item.url || item.searchUrl) && <div className="lr-price">
              {item.price && <strong>{item.price}</strong>}
              {(item.url || item.searchUrl) && <a href={item.url || item.searchUrl} target="_blank" rel="noopener noreferrer">
                {item.url ? (shopping ? "View offer" : "Source") : "Search seller"} <ArrowUpRight size={15} />
              </a>}
            </div>}
          </article>;
        })}
      </div>}
      {!preview && (totalPages > 1 || canLoad || notice) && <nav className="lr-pager" aria-label="Results pages">
        {totalPages > 1 && <div className="lr-numbers">
          <button type="button" aria-label="Previous page" disabled={busy || current === 1}
            onClick={() => goToPage(current - 1)}><ChevronLeft size={18} /></button>
          {numbers.map(n => <button type="button" key={n} aria-label={"Page " + n}
            aria-current={n === current ? "page" : undefined} disabled={busy}
            onClick={() => goToPage(n)}>{n}</button>)}
          <button type="button" aria-label="Next page" disabled={busy || current === totalPages}
            onClick={() => goToPage(current + 1)}><ChevronRight size={18} /></button>
        </div>}
        {canLoad && current === totalPages && <button type="button" className="lr-action" disabled={busy}
          onClick={loadMore}>{pending === "more" ? "Loading…" : legacy ? "Refresh for more" : "Load more results"}</button>}
        {notice && <span role="status">{notice}</span>}
      </nav>}
      {shopping && items.length > 0 && <div style={meta}>Check the exact variant, stock and delivery with the seller.</div>}
      {shopping && !preview && <StorePages result={result} />}
    </section>
  );
}

export const LiveResults = defineComponent({
  name: "LiveResults",
  description: 'Live board only. Pass the exact quoted ref from research. Shows original cards, time, source links, search, pagination, price controls, sorting and shortlist. Do not duplicate these controls.',
  props: z.object({ reference: z.string() }),
  component: function RenderLiveResults({ props }) {
    const snapshot = useContext(ResearchContext)?.[props.reference];
    if (snapshot?.kind === "outing") return <OutingPanel key={props.reference} initial={snapshot} />;
    return snapshot ? <ResultsPanel key={props.reference} initial={snapshot} /> : <span style={meta}>Waiting for source data…</span>;
  },
});
