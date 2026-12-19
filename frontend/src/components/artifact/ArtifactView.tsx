"use client";

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronLeft, ChevronRight, Loader2, MousePointerClick, Plus, Sparkles, Trash2, X } from "lucide-react";
import { ResearchContext } from "@/lib/kits/research";
import { ThemedOpenUIRenderer } from "@/lib/openui-library";
import { PreviewContext } from "@/lib/openui-context";
import { noteBoardState, type Artifact, type ArtifactSection } from "@/lib/api";
import { type DesignSystem, FALLBACK_DESIGN_SYSTEM } from "@/lib/design-system";

/** The widest a page of text is drawn: wider lines are hard to read. */
const MAX_PAGE_WIDTH = 760;
/** The widest an app is drawn. The app itself may ask for less with its own max width. */
const MAX_APP_WIDTH = 1200;

/** A board with behaviour: it keeps state and changes it (the same test the server uses). */
export function isAppCode(code: string | undefined | null): boolean {
  const c = code || "";
  return /\b(?:Showcase|LiveResults|StoryDeck|RangeLens)\s*\(/.test(c) || (/^\$\w+\s*=/m.test(c) && /@Set\(|\bprompt\s*:|Mutation\(/.test(c));
}

export interface ArtifactEditing {
  /** The section being rewritten or written right now, if any. */
  busySectionId: string | null;
  /** Change one section. `pointed` is the text of the part the person clicked, if they clicked one. */
  onRevise: (sectionId: string, instruction: string, pointed: string) => void;
  /** Write a new section after this one (null puts it first). */
  onAdd: (afterId: string | null, instruction: string) => void;
  onDelete: (sectionId: string) => void;
  /** Write every section that has no content (after an interruption or a failure). */
  onResume: () => void;
  onMove: (sectionId: string, direction: "up" | "down") => void;
}

/**
 * A page: its sections, top to bottom, each drawn by its own renderer with
 * the design system the page was made with. `live` holds the text of sections
 * that are still being written. With `editing`, every section can be pointed
 * at and changed; without it the page is read-only (the shared link).
 */
export function ArtifactView({
  artifact,
  live,
  editing,
  onFollowUp,
  keepState,
  preview = false,
}: {
  artifact: Artifact;
  live?: Record<string, string>;
  editing?: ArtifactEditing;
  onFollowUp?: (prompt: string, say?: string) => void;
  /** The owner's own view: what they do on the board is saved and sent to the assistant. */
  keepState?: boolean;
  /** Drawn only to be looked at (a thumbnail): nothing in it runs by itself. */
  preview?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const isApp = artifact.kind !== "presentation" && (artifact.sections || []).some((s) => isAppCode(s.code));
  const widest = isApp ? MAX_APP_WIDTH : MAX_PAGE_WIDTH;
  const [pageWidth, setPageWidth] = useState(widest);

  // The page is as wide as the panel allows, up to its natural width. Steps
  // of 20px keep the design system from being re-resolved on every pixel.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const measure = () => {
      // A host that is not laid out yet reports no width: keep what we have.
      if (host.clientWidth < 40) return;
      const room = Math.floor((host.clientWidth - 8) / 20) * 20;
      setPageWidth(Math.max(320, Math.min(widest, room)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener("resize", measure);
    // The page may be revealed after it is mounted; look again once it has settled.
    const again = [window.setTimeout(measure, 120), window.setTimeout(measure, 600)];
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      again.forEach((id) => window.clearTimeout(id));
    };
  }, [widest]);

  const designSystem = useMemo<DesignSystem>(() => {
    const base = (artifact.design_system_snapshot || FALLBACK_DESIGN_SYSTEM) as DesignSystem;
    const tokens = (base.tokens || {}) as DesignSystem["tokens"] & { roles?: Record<string, unknown> };
    return {
      ...base,
      tokens: { ...tokens, roles: { ...(tokens.roles || {}), cardWidth: `${pageWidth}px` } },
    } as DesignSystem;
  }, [artifact.design_system_snapshot, pageWidth]);

  const sections = useMemo(() => artifact.sections || [], [artifact.sections]);

  // A design system may paint one backdrop behind the whole page; its
  // sections then sit on it without a card of their own.
  const backdrop = useMemo<React.CSSProperties>(() => {
    // A board whose parts draw their own card needs no backdrop behind them.
    if (sections.length > 0 && sections.every((s) => s.card)) return {};
    return backdropOf(designSystem);
  }, [designSystem, sections]);

  // A deck: every section is a slide in its own 16:9 frame.
  const isDeck = artifact.kind === "presentation";
  const slideHeight = Math.round((pageWidth * 9) / 16);

  return (
    <PreviewContext.Provider value={preview}>
    <div ref={hostRef} className="w-full">
      <div className="mx-auto flex flex-col" style={{ width: pageWidth, maxWidth: "100%", ...(isDeck ? {} : backdrop) }}>
        {editing && <AddSection afterId={null} editing={editing} first />}
        {sections.map((section, index) => (
          <React.Fragment key={section.id}>
            {isDeck && (
              <div className="mb-1.5 flex items-baseline gap-2 px-1 text-[11px] text-[#8A8F98]">
                <span className="font-medium text-[#52565E]">{index + 1}</span>
                <span className="truncate">{section.heading}</span>
              </div>
            )}
            <div
              className={isDeck ? "flex flex-col justify-center overflow-hidden bg-white shadow-[0_1px_2px_rgba(17,17,19,0.06),0_8px_24px_rgba(17,17,19,0.06)] ring-1 ring-[#E7E9ED]" : undefined}
              style={isDeck ? { minHeight: slideHeight, borderRadius: 18, ...backdrop } : undefined}
            >
              <SectionBlock
                section={section}
                liveText={live?.[section.id]}
                designSystem={designSystem}
                queryResults={artifact.query_results}
                editing={editing}
                isFirst={index === 0}
                isLast={index === sections.length - 1}
                onlyOne={sections.length === 1}
                onFollowUp={onFollowUp}
                state={artifact.state?.[section.id]}
                pushSeq={artifact.statePush?.state[section.id] ? artifact.statePush.seq : undefined}
                pushValues={artifact.statePush?.state[section.id]}
                stateOf={keepState ? artifact.id : undefined}
              />
            </div>
            {editing ? <AddSection afterId={section.id} editing={editing} /> : <div className="h-4" />}
          </React.Fragment>
        ))}
      </div>
    </div>
    </PreviewContext.Provider>
  );
}

/** The backdrop a design system paints behind a whole page (or behind each slide of a deck). */
function backdropOf(designSystem: DesignSystem): React.CSSProperties {
  const tokens = (designSystem.tokens || {}) as DesignSystem["tokens"];
  const key = tokens.roles?.pageBackdrop;
  if (!key) return {};
  const gradient = tokens.gradients?.[key];
  const colour = tokens.colors?.[key];
  const background = gradient || (colour ? (/^[\d.\s/%]+$/.test(colour.trim()) ? `rgb(${colour.trim()})` : colour) : "");
  // The frame's corner follows the design system's largest radius.
  const corner = tokens.radius?.["2xl"] || "28px";
  return background ? { background, borderRadius: corner, padding: 12 } : {};
}

/**
 * A deck shown full screen, one slide at a time. Each slide is drawn at its
 * natural width and scaled to fill the screen. Arrow keys, space and a click
 * move through it; Escape closes it.
 */
export function DeckPresenter({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const slides = useMemo(() => (artifact.sections || []).filter((s) => s.code), [artifact.sections]);
  const [at, setAt] = useState(0);
  const [fit, setFit] = useState({ scale: 1, height: Math.round((MAX_PAGE_WIDTH * 9) / 16) });
  const frameRef = useRef<HTMLDivElement | null>(null);
  const last = Math.max(0, slides.length - 1);

  const designSystem = useMemo<DesignSystem>(() => {
    const base = (artifact.design_system_snapshot || FALLBACK_DESIGN_SYSTEM) as DesignSystem;
    const tokens = (base.tokens || {}) as DesignSystem["tokens"] & { roles?: Record<string, unknown> };
    return { ...base, tokens: { ...tokens, roles: { ...(tokens.roles || {}), cardWidth: `${MAX_PAGE_WIDTH}px` } } } as DesignSystem;
  }, [artifact.design_system_snapshot]);
  const backdrop = useMemo(() => backdropOf(designSystem), [designSystem]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        setAt((n) => Math.min(last, n + 1));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        setAt((n) => Math.max(0, n - 1));
      } else if (e.key === "Home") setAt(0);
      else if (e.key === "End") setAt(last);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, onClose]);

  // Scale the slide to the screen, measured from the slide as it is really drawn.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => {
      const height = Math.max(frame.offsetHeight, Math.round((MAX_PAGE_WIDTH * 9) / 16));
      const scale = Math.min((window.innerWidth - 48) / MAX_PAGE_WIDTH, (window.innerHeight - 96) / height);
      setFit({ scale: Math.max(0.2, scale), height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [at]);

  const slide = slides[Math.min(at, last)];
  if (!slide) return null;
  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-[#0B0B0D]" role="dialog" aria-label={`${artifact.title}, slide ${at + 1} of ${slides.length}`}>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden" onClick={() => setAt((n) => Math.min(last, n + 1))}>
        <div style={{ width: MAX_PAGE_WIDTH * fit.scale, height: fit.height * fit.scale }}>
          <div
            ref={frameRef}
            className="flex flex-col justify-center overflow-hidden bg-white"
            style={{
              width: MAX_PAGE_WIDTH,
              minHeight: Math.round((MAX_PAGE_WIDTH * 9) / 16),
              borderRadius: 18,
              transform: `scale(${fit.scale})`,
              transformOrigin: "top left",
              ...backdrop,
            }}
          >
            <SectionBlock
              key={slide.id}
              section={slide}
              designSystem={designSystem}
              queryResults={artifact.query_results}
              isFirst={at === 0}
              isLast={at === last}
              onlyOne={slides.length === 1}
            />
          </div>
        </div>
      </div>
      <div className="flex h-12 shrink-0 items-center justify-between px-4 text-[12.5px] text-white/70">
        <span className="min-w-0 truncate">{artifact.title}</span>
        <div className="flex items-center gap-1">
          <button type="button" title="Previous slide" onClick={() => setAt((n) => Math.max(0, n - 1))} disabled={at === 0} className="cursor-pointer rounded-lg p-1.5 transition hover:bg-white/10 disabled:cursor-default disabled:opacity-30">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[56px] text-center tabular-nums">
            {at + 1} / {slides.length}
          </span>
          <button type="button" title="Next slide" onClick={() => setAt((n) => Math.min(last, n + 1))} disabled={at === last} className="cursor-pointer rounded-lg p-1.5 transition hover:bg-white/10 disabled:cursor-default disabled:opacity-30">
            <ChevronRight className="h-4 w-4" />
          </button>
          <button type="button" title="Stop presenting (Esc)" onClick={onClose} className="ml-2 cursor-pointer rounded-lg p-1.5 transition hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Only whole lines of a program that is still arriving are drawn. */
function partialProgram(raw: string): string {
  const start = raw.indexOf("<openui>");
  if (start < 0) return "";
  const from = start + "<openui>".length;
  const end = raw.indexOf("</openui>", from);
  if (end >= 0) return raw.slice(from, end).trim();
  const body = raw.slice(from);
  const lastBreak = body.lastIndexOf("\n");
  return lastBreak >= 0 ? body.slice(0, lastBreak).trim() : "";
}

const SectionBlock = memo(function SectionBlock({
  section,
  liveText,
  designSystem,
  queryResults,
  editing,
  isFirst,
  isLast,
  onlyOne,
  onFollowUp,
  state,
  pushSeq,
  pushValues,
  stateOf,
}: {
  section: ArtifactSection;
  liveText?: string;
  designSystem: DesignSystem;
  queryResults?: Record<string, unknown> | null;
  editing?: ArtifactEditing;
  isFirst: boolean;
  isLast: boolean;
  onlyOne: boolean;
  onFollowUp?: (prompt: string, say?: string) => void;
  /** The section's saved state, to start from. */
  state?: Record<string, unknown> | null;
  /** Values the assistant has just set: applied when pushSeq changes. */
  pushSeq?: number;
  pushValues?: Record<string, unknown>;
  /** The board whose state this section's changes are saved to; none on a shared page. */
  stateOf?: string;
}) {
  const sectionId = section.id;
  const onState = useCallback(
    (snapshot: Record<string, unknown>) => {
      if (stateOf) noteBoardState(stateOf, sectionId, snapshot);
    },
    [stateOf, sectionId]
  );
  const busy = editing?.busySectionId === section.id;
  const writing = section.status === "pending" || busy;
  const liveCode = liveText ? partialProgram(liveText) : "";
  // While a section is being rewritten, the old version stays until the new one has something to show.
  const code = writing ? liveCode || section.code : section.code;

  const [asking, setAsking] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [pointed, setPointed] = useState("");
  const [hoverBox, setHoverBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [pickedBox, setPickedBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (asking) inputRef.current?.focus();
  }, [asking]);

  function closeEditor() {
    setAsking(false);
    setPointed("");
    setHoverBox(null);
    setPickedBox(null);
  }

  /** The element under the pointer that is worth pointing at: not a bare wrapper the size of the section. */
  const targetOf = (event: React.MouseEvent): HTMLElement | null => {
    const host = contentRef.current;
    let el = event.target as HTMLElement | null;
    if (!host || !el || !host.contains(el)) return null;
    const hostRect = host.getBoundingClientRect();
    while (el && el !== host) {
      const r = el.getBoundingClientRect();
      const tiny = r.width < 24 || r.height < 14;
      const whole = r.width > hostRect.width * 0.97 && r.height > hostRect.height * 0.9;
      if (!tiny && !whole) return el;
      el = el.parentElement;
    }
    return null;
  };
  const boxOf = (el: HTMLElement) => {
    const host = contentRef.current!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { top: r.top - host.top, left: r.left - host.left, width: r.width, height: r.height };
  };
  const describe = (el: HTMLElement): string => {
    const text = (el.innerText || "").replace(/\s+/g, " ").trim();
    if (text) return text.slice(0, 220);
    const img = el.tagName === "IMG" ? (el as HTMLImageElement) : el.querySelector("img");
    if (img) return `the picture ${img.alt ? `"${img.alt}"` : ""}`.trim();
    if (el.querySelector("svg") || el.tagName.toLowerCase() === "svg") return "the chart or graphic";
    return "";
  };

  const send = () => {
    const text = instruction.trim();
    if (!text || !editing) return;
    editing.onRevise(section.id, text, pointed);
    setInstruction("");
    closeEditor();
  };

  return (
    <div className="group/section relative">
      {/* Tools for this section: shown on hover, hidden while it is being written */}
      {editing && !writing && !asking && code && (
        <div className="pointer-events-none absolute -top-3 right-2 z-20 flex translate-y-1 items-center gap-0.5 rounded-full border border-[#E3E5EA] bg-white p-0.5 opacity-0 shadow-[0_6px_20px_rgba(17,17,19,0.12)] transition group-hover/section:pointer-events-auto group-hover/section:translate-y-0 group-hover/section:opacity-100">
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#111113] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#2A2B30]"
          >
            <MousePointerClick className="h-3.5 w-3.5" />
            Ask to change
          </button>
          {!isFirst && (
            <ToolButton title="Move up" onClick={() => editing.onMove(section.id, "up")}>
              <ArrowUp className="h-3.5 w-3.5" />
            </ToolButton>
          )}
          {!isLast && (
            <ToolButton title="Move down" onClick={() => editing.onMove(section.id, "down")}>
              <ArrowDown className="h-3.5 w-3.5" />
            </ToolButton>
          )}
          {!onlyOne && (
            <ToolButton title="Remove this section" onClick={() => editing.onDelete(section.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </ToolButton>
          )}
        </div>
      )}

      <div
        ref={contentRef}
        className={`relative rounded-[14px] transition ${
          asking
            ? "cursor-crosshair ring-2 ring-[#2563EB] ring-offset-4 ring-offset-transparent"
            : editing && !writing
              ? "ring-0 ring-[#2563EB]/0 ring-offset-4 ring-offset-transparent group-hover/section:ring-1 group-hover/section:ring-[#2563EB]/35"
              : ""
        }`}
        onMouseMove={
          asking
            ? (e) => {
                const el = targetOf(e);
                setHoverBox(el ? boxOf(el) : null);
              }
            : undefined
        }
        onMouseLeave={asking ? () => setHoverBox(null) : undefined}
        onClickCapture={
          asking
            ? (e) => {
                // While pointing, a click chooses a part; it does not press the part.
                e.preventDefault();
                e.stopPropagation();
                const el = targetOf(e);
                if (el) {
                  setPointed(describe(el));
                  setPickedBox(boxOf(el));
                } else {
                  setPointed("");
                  setPickedBox(null);
                }
                inputRef.current?.focus();
              }
            : undefined
        }
      >
        {code ? (
          <ResearchContext.Provider value={section.research}>
            <ThemedOpenUIRenderer
              code={code}
              designSystem={designSystem}
              onFormSubmit={asking ? undefined : onFollowUp}
              isStreaming={writing}
              queryResults={queryResults}
              state={state}
              pushSeq={pushSeq}
              pushValues={pushValues}
              onState={stateOf ? onState : undefined}
            />
          </ResearchContext.Provider>
        ) : section.status === "error" || section.status === "interrupted" ? (
          <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[#F3D2D2] bg-[#FFF8F8] px-4 py-3 text-[13px] text-[#9B2C2C]">
            <span>
              <span className="font-medium">{section.heading}</span>{" "}
              {section.status === "interrupted" ? "was not written: writing stopped early." : "could not be written."}
              {section.status === "error" && section.error ? ` ${section.error}` : ""}
            </span>
            {editing && (
              <button
                type="button"
                onClick={editing.onResume}
                disabled={Boolean(editing.busySectionId)}
                className="shrink-0 rounded-full bg-[#111] px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
              >
                Write it now
              </button>
            )}
          </div>
        ) : (
          <SectionSkeleton heading={section.heading} />
        )}

        {asking && hoverBox && <Outline box={hoverBox} tone="hover" />}
        {asking && pickedBox && <Outline box={pickedBox} tone="picked" />}

        {writing && code && (
          <div className="pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1.5 rounded-full bg-[#111113]/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
            <Loader2 className="h-3 w-3 animate-spin" />
            {busy ? "Rewriting" : "Writing"}
          </div>
        )}
      </div>

      {asking && (
        <div className="relative z-20 mt-3 rounded-2xl border border-[#DADDE3] bg-white p-2.5 shadow-[0_10px_34px_rgba(17,17,19,0.14)]">
          <div className="mb-2 flex items-center gap-2 px-1 text-[12px] text-[#52565E]">
            <MousePointerClick className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
            {pointed ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-[#EFF6FF] py-0.5 pr-1 pl-2.5 text-[#1D4ED8]">
                <span className="truncate">Pointing at: {pointed}</span>
                <button
                  type="button"
                  title="Point at the whole section instead"
                  onClick={() => {
                    setPointed("");
                    setPickedBox(null);
                  }}
                  className="shrink-0 cursor-pointer rounded-full p-0.5 hover:bg-[#DBEAFE]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <span>Click any part above to point at it, or describe a change to the whole section.</span>
            )}
          </div>
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                } else if (e.key === "Escape") {
                  closeEditor();
                }
              }}
              rows={1}
              placeholder="What should change? e.g. turn this into a chart, add last year for comparison"
              className="max-h-32 min-h-[38px] flex-1 resize-none rounded-xl bg-[#F6F7F9] px-3 py-2 text-[13.5px] leading-relaxed text-[#111113] outline-none placeholder:text-[#9AA0A9] focus:bg-[#F1F3F6]"
            />
            <button
              type="button"
              onClick={closeEditor}
              className="h-[38px] cursor-pointer rounded-xl px-3 text-[13px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={send}
              disabled={!instruction.trim()}
              className="inline-flex h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Change
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

function ToolButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="cursor-pointer rounded-full p-1.5 text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
    >
      {children}
    </button>
  );
}

function Outline({ box, tone }: { box: { top: number; left: number; width: number; height: number }; tone: "hover" | "picked" }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute z-10 rounded-md ${
        tone === "picked" ? "bg-[#2563EB]/10 outline-2 outline-[#2563EB]" : "outline-2 outline-dashed outline-[#2563EB]/60"
      }`}
      style={{ top: box.top - 3, left: box.left - 3, width: box.width + 6, height: box.height + 6 }}
    />
  );
}

/** The place between two sections where a new one can be asked for. */
function AddSection({ afterId, editing, first = false }: { afterId: string | null; editing: ArtifactEditing; first?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  const send = () => {
    const value = text.trim();
    if (!value) return;
    editing.onAdd(afterId, value);
    setText("");
    setOpen(false);
  };

  if (!open) {
    return (
      <div className={`group/add relative flex items-center justify-center ${first ? "h-3" : "h-6"}`}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={Boolean(editing.busySectionId)}
          className="absolute z-10 inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E3E5EA] bg-white px-2.5 py-0.5 text-[11.5px] font-medium text-[#52565E] opacity-0 shadow-sm transition group-hover/add:opacity-100 hover:border-[#111113] hover:text-[#111113] focus-visible:opacity-100 disabled:hidden"
        >
          <Plus className="h-3 w-3" />
          Add a section here
        </button>
      </div>
    );
  }
  return (
    <div className="my-3 flex items-center gap-2 rounded-2xl border border-[#DADDE3] bg-white p-2 shadow-[0_10px_34px_rgba(17,17,19,0.12)]">
      <Plus className="ml-1.5 h-4 w-4 shrink-0 text-[#2563EB]" />
      <input
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") send();
          else if (e.key === "Escape") setOpen(false);
        }}
        placeholder="What should this new section show?"
        className="h-9 min-w-0 flex-1 rounded-xl bg-[#F6F7F9] px-3 text-[13.5px] text-[#111113] outline-none placeholder:text-[#9AA0A9]"
      />
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="h-9 cursor-pointer rounded-xl px-3 text-[13px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6]"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={send}
        disabled={!text.trim()}
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ArrowUpRight className="h-3.5 w-3.5" />
        Write it
      </button>
    </div>
  );
}

/** Shown in a section's place until its first lines arrive. */
function SectionSkeleton({ heading }: { heading: string }) {
  return (
    <div className="rounded-[14px] border border-[#ECEEF2] bg-[#FAFBFD] p-5">
      <div className="mb-4 flex items-center gap-2 text-[12.5px] font-medium text-[#6B707A]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
        <span className="truncate">Writing “{heading}”</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="h-16 animate-pulse rounded-xl bg-[#EEF1F6]" />
        <div className="h-16 animate-pulse rounded-xl bg-[#EEF1F6] [animation-delay:0.15s]" />
        <div className="h-16 animate-pulse rounded-xl bg-[#EEF1F6] [animation-delay:0.3s]" />
      </div>
      <div className="mt-3 h-24 animate-pulse rounded-xl bg-[#EEF1F6] [animation-delay:0.2s]" />
    </div>
  );
}
