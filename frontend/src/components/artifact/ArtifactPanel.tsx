"use client";

import { useNarrow } from "@/lib/useNarrow";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, Eye, ExternalLink, FileText, LayoutDashboard, Link2, Loader2, Play, Presentation, RefreshCw, Share2, Table2, X } from "lucide-react";
import { OpenUICode } from "./OpenUICode";
import { SourceEditor, type EditorTable } from "@/components/sources/SourceEditor";
import {
  type Artifact,
  type ArtifactSection,
  type ArtifactStreamHandlers,
  type ModelId,
  deleteArtifactSection,
  fetchArtifact,
  fetchPageTables,
  moveArtifactSection,
  refreshArtifact, setBoardAutoRefresh,
  resumeArtifact,
  reviseArtifact,
  setArtifactShared,
} from "@/lib/api";
import { ArtifactView, DeckPresenter, type ArtifactEditing } from "./ArtifactView";

/**
 * The state of the page beside the chat: the page itself, the text of
 * sections still being written, and which section is being changed. The chat
 * stream writes into it through `handlers`; the panel edits through it.
 */
export function useArtifactPanel(onError: (message: string) => void) {
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<Record<string, string>>({});
  const [busySectionId, setBusySectionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Text arrives many times a second for several sections at once. It is
  // collected here and drawn once per frame.
  const liveBuffer = useRef<Record<string, string>>({});
  const frame = useRef<number | null>(null);
  const flush = useCallback(() => {
    frame.current = null;
    setLive({ ...liveBuffer.current });
  }, []);
  const resetLive = useCallback(() => {
    liveBuffer.current = {};
    setLive({});
  }, []);

  const handlers = useMemo<ArtifactStreamHandlers>(
    () => ({
      onArtifactStart: (started) => {
        resetLive();
        setArtifact(started);
        setOpen(true);
      },
      onArtifactDelta: (sectionId, text) => {
        liveBuffer.current[sectionId] = (liveBuffer.current[sectionId] || "") + text;
        if (frame.current === null) frame.current = window.requestAnimationFrame(flush);
      },
      onArtifactSection: (section) => {
        delete liveBuffer.current[section.id];
        setArtifact((prev) =>
          prev ? { ...prev, sections: prev.sections.map((s) => (s.id === section.id ? { ...s, ...section } : s)) } : prev
        );
      },
      onArtifactSections: (sections, keep) =>
        setArtifact((prev) => {
          if (!prev) return prev;
          // `keep`: the outline was corrected while sections were being written; what is already written stays.
          const known = new Map(prev.sections.map((s) => [s.id, s]));
          const next = sections.map((s: ArtifactSection) =>
            keep && known.get(s.id)?.status === "ready" ? { ...s, ...known.get(s.id)! } : { ...known.get(s.id), ...s }
          );
          return { ...prev, sections: next as ArtifactSection[] };
        }),
      onArtifactState: (changed) =>
        setArtifact((prev) => {
          if (!prev) return prev;
          const state = { ...(prev.state || {}) };
          for (const [sectionId, values] of Object.entries(changed || {})) state[sectionId] = { ...(state[sectionId] || {}), ...values };
          // The values are also handed over as a push: they must be applied even when they
          // equal what the assistant set last time (putting a piece back where it was).
          return { ...prev, state, statePush: { seq: (prev.statePush?.seq || 0) + 1, state: changed || {} } };
        }),
      onArtifactData: (key, result) =>
        setArtifact((prev) => (prev ? { ...prev, query_results: { ...(prev.query_results || {}), [key]: result } } : prev)),
    }),
    [flush, resetLive]
  );

  /** The saved page replaces whatever was streamed. */
  const settle = useCallback(
    (saved: Artifact) => {
      resetLive();
      setArtifact(saved);
    },
    [resetLive]
  );

  const show = useCallback(
    async (id: string) => {
      setOpen(true);
      if (artifact?.id === id) return;
      setLoading(true);
      resetLive();
      try {
        setArtifact(await fetchArtifact(id));
      } catch (err: any) {
        onError(err.message || "The page could not be opened");
        setOpen(false);
      } finally {
        setLoading(false);
      }
    },
    [artifact?.id, onError, resetLive]
  );

  const close = useCallback(() => setOpen(false), []);
  const clear = useCallback(() => {
    setOpen(false);
    setArtifact(null);
    resetLive();
  }, [resetLive]);

  return { artifact, open, live, busySectionId, loading, handlers, settle, show, close, clear, setArtifact, setBusySectionId, resetLive };
}

export type ArtifactPanelState = ReturnType<typeof useArtifactPanel>;

const MIN_PANEL = 360;
const MIN_CHAT = 380;

/** How old a board's facts may be before "Auto" refreshes it on opening. */
const STALE_MS = 30 * 60 * 1000;

function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

export function ArtifactPanel({
  panel,
  modelId,
  generating,
  onError,
  onFollowUp,
  onRefreshLive,
  chatBusy,
}: {
  panel: ArtifactPanelState;
  modelId: ModelId;
  /** True while the chat turn that is writing this page is still running. */
  generating: boolean;
  onError: (message: string) => void;
  onFollowUp?: (prompt: string, say?: string) => void;
  /** Look up again everything the board was made from (a chat turn). */
  onRefreshLive?: () => void;
  /** True while any chat turn is running. */
  chatBusy?: boolean;
}) {
  const { artifact, live, busySectionId, loading, close, setArtifact, setBusySectionId, handlers, settle } = panel;
  const [shareOpen, setShareOpen] = useState(false);
  // What the panel shows: the board itself, or the OpenUI program it is drawn from.
  const [mode, setMode] = useState<"preview" | "code">("preview");
  useEffect(() => setMode("preview"), [artifact?.id]);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const shareRef = useRef<HTMLDivElement | null>(null);

  // The panel opens beside the chat at half the room (see the aside below).
  // Dragging its left edge changes that for as long as it stays open; a
  // double-click goes back to half.
  const [width, setWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  // The open sidebar takes room too: the chat keeps MIN_CHAT beside it, never less.
  const [sidebarWidth, setSidebarWidth] = useState(0);
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-sidebar]");
    if (!el) return;
    const read = () => setSidebarWidth(el.getBoundingClientRect().width);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    setDragging(true);
    let latest = width;
    const move = (ev: PointerEvent) => {
      // Leave room for the chat: it never gets narrower than MIN_CHAT beside the sidebar.
      const side = document.querySelector<HTMLElement>("[data-sidebar]")?.getBoundingClientRect().width || 0;
      const max = Math.max(MIN_PANEL, window.innerWidth - MIN_CHAT - side);
      latest = Math.min(max, Math.max(MIN_PANEL, window.innerWidth - ev.clientX));
      setWidth(latest);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setDragging(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  useEffect(() => {
    if (!shareOpen) return;
    const onDown = (e: MouseEvent) => {
      if (shareRef.current && !shareRef.current.contains(e.target as Node)) setShareOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [shareOpen]);

  const narrow = useNarrow();
  const locked = generating || Boolean(busySectionId);
  const artifactId = artifact?.id;
  const fixed = artifact?.editable === false;

  const editing = useMemo<ArtifactEditing | undefined>(() => {
    // The agent decides whether the person may change this board themselves.
    if (!artifactId || generating || fixed) return undefined;
    const revise = async (body: { sectionId?: string; afterId?: string | null; instruction: string; pointed?: string }) => {
      setBusySectionId(body.sectionId || "new");
      try {
        const saved = await reviseArtifact(
          artifactId,
          { ...body, modelId },
          {
            ...handlers,
            // A new section gets its id from the server: follow it once it is known.
            onArtifactSections: (sections, keep) => {
              handlers.onArtifactSections?.(sections, keep);
              const pending = sections.find((s) => s.status === "pending");
              if (pending) setBusySectionId(pending.id);
            },
          }
        );
        settle(saved);
      } catch (err: any) {
        onError(err.message || "The change could not be made");
        // Put the page back as it is saved.
        try {
          settle(await fetchArtifact(artifactId));
        } catch {
          // The page keeps what it shows.
        }
      } finally {
        setBusySectionId(null);
      }
    };
    const resume = async () => {
      setBusySectionId("all");
      try {
        settle(await resumeArtifact(artifactId, modelId, handlers));
      } catch (err: any) {
        onError(err.message || "The page could not be finished");
        try {
          settle(await fetchArtifact(artifactId));
        } catch {
          // The page keeps what it shows.
        }
      } finally {
        setBusySectionId(null);
      }
    };
    return {
      busySectionId,
      onResume: () => void resume(),
      onRevise: (sectionId, instruction, pointed) => void revise({ sectionId, instruction, pointed }),
      onAdd: (afterId, instruction) => void revise({ afterId, instruction }),
      onDelete: async (sectionId) => {
        try {
          setArtifact(await deleteArtifactSection(artifactId, sectionId));
        } catch (err: any) {
          onError(err.message || "The section could not be removed");
        }
      },
      onMove: async (sectionId, direction) => {
        try {
          setArtifact(await moveArtifactSection(artifactId, sectionId, direction));
        } catch (err: any) {
          onError(err.message || "The section could not be moved");
        }
      },
    };
  }, [artifactId, generating, fixed, busySectionId, modelId, handlers, settle, setArtifact, setBusySectionId, onError]);

  const toggleShare = async (next: boolean) => {
    if (!artifact) return;
    setSharing(true);
    try {
      const saved = await setArtifactShared(artifact.id, next);
      setArtifact({ ...artifact, shared: saved.shared, share_url: saved.share_url });
    } catch (err: any) {
      onError(err.message || "The link could not be changed");
    } finally {
      setSharing(false);
    }
  };

  const copyLink = async () => {
    if (!artifact?.share_url) return;
    try {
      await navigator.clipboard.writeText(artifact.share_url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onError("Copy failed. Select the link and copy it by hand.");
    }
  };

  const refresh = async () => {
    if (!artifact) return;
    setRefreshing(true);
    try {
      const results = await refreshArtifact(artifact.id);
      setArtifact({ ...artifact, query_results: results });
    } catch (err: any) {
      onError(err.message || "The data could not be refreshed");
    } finally {
      setRefreshing(false);
    }
  };

  // "Edit source": the tables this dashboard's figures are read from, in the editor.
  const [sources, setSources] = useState<EditorTable[] | null>(null);
  const [openingSources, setOpeningSources] = useState(false);
  const openSources = async () => {
    if (!artifact) return;
    setOpeningSources(true);
    try {
      const tables = await fetchPageTables(artifact.id);
      if (tables.length === 0) onError("This dashboard is not built on any CSV file.");
      else setSources(tables.map((t) => ({ id: t.id, name: t.name })));
    } catch (err: any) {
      onError(err.message || "The tables could not be listed");
    } finally {
      setOpeningSources(false);
    }
  };

  const written = artifact ? artifact.sections.filter((s) => s.status !== "pending").length : 0;
  const total = artifact ? artifact.sections.length : 0;
  const isDeck = artifact?.kind === "presentation";
  const KindIcon = artifact?.kind === "dashboard" ? LayoutDashboard : isDeck ? Presentation : FileText;
  const kindLabel = artifact?.kind === "dashboard" ? "Dashboard" : isDeck ? "Presentation" : "Live board";
  // A page whose figures are bound to queries over the person's tables.
  const bound = Boolean(artifact && (artifact.kind === "dashboard" || Object.keys(artifact.query_results || {}).length > 0));

  // Opening a bound page reads its figures again from the tables, so what is
  // on screen is the data as it is now, not as it was when the page was made.
  const refreshedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!artifact || !bound || generating || busySectionId) return;
    if (refreshedFor.current === artifact.id) return;
    refreshedFor.current = artifact.id;
    const id = artifact.id;
    setRefreshing(true);
    refreshArtifact(id)
      .then((results) => setArtifact((prev) => (prev && prev.id === id ? { ...prev, query_results: results } : prev)))
      .catch(() => {
        // The page keeps the figures it was saved with.
      })
      .finally(() => setRefreshing(false));
  }, [artifact, bound, generating, busySectionId, setArtifact]);

  // A board made from live lookups can be brought up to date; with "Auto" on,
  // opening one whose facts are older than STALE_MS does it without being asked.
  const liveCount = artifact?.live_sources?.length || 0;
  const canRefreshLive = Boolean(artifact && liveCount > 0 && onRefreshLive);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!canRefreshLive) return undefined;
    const t = window.setInterval(() => tick((n) => n + 1), 30000);
    return () => window.clearInterval(t);
  }, [canRefreshLive]);
  const autoRanFor = useRef<string | null>(null);
  useEffect(() => {
    if (!artifact || !canRefreshLive || !artifact.auto_refresh || chatBusy || generating || busySectionId) return;
    if (autoRanFor.current === artifact.id) return;
    autoRanFor.current = artifact.id;
    const at = artifact.refreshed_at ? new Date(artifact.refreshed_at).getTime() : 0;
    if (Date.now() - at > STALE_MS) onRefreshLive?.();
  }, [artifact, canRefreshLive, chatBusy, generating, busySectionId, onRefreshLive]);
  const toggleAuto = async () => {
    if (!artifact) return;
    const on = !artifact.auto_refresh;
    setArtifact({ ...artifact, auto_refresh: on });
    try {
      await setBoardAutoRefresh(artifact.id, on);
    } catch (err: any) {
      setArtifact({ ...artifact, auto_refresh: !on });
      onError(err.message || "The setting could not be saved");
    }
  };

  return (
    <aside data-board-panel=""
      style={
        narrow
          ? undefined
          : {
              // About 60% of the room beside the sidebar (the chat keeps the rest) unless the person dragged the edge.
              width: width ?? `max(${MIN_PANEL}px, calc((100% - ${sidebarWidth}px) * 0.6))`,
              maxWidth: `calc(100% - ${MIN_CHAT + sidebarWidth}px)`,
            }
      }
      className={`animate-panel-in flex flex-col bg-[#F7F8FA] ${
        narrow ? "fixed inset-0 z-40 w-full" : "relative z-20 h-full shrink-0 border-l border-[#E9EBEF]"
      } ${dragging ? "select-none" : ""}`}
    >
      {/* Drag this edge to make the board wider or narrower; double-click to reset. On a phone the board covers the chat and has no edge to drag. */}
      {!narrow && <div
        role="separator"
        aria-orientation="vertical"
        title="Drag to resize"
        onPointerDown={startDrag}
        onDoubleClick={() => {
          setWidth(null);
        }}
        className="group absolute inset-y-0 -left-[5px] z-40 w-[10px] cursor-col-resize touch-none"
      >
        <span
          className={`absolute inset-y-0 left-[4px] w-[2px] transition-colors ${
            dragging ? "bg-[#111113]" : "bg-transparent group-hover:bg-[#B9BEC8]"
          }`}
        />
      </div>}
      {/* While dragging, nothing inside the board should take the pointer. */}
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}

      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-[#E9EBEF] bg-white pr-2 pl-3.5">
        <KindIcon className="h-3.5 w-3.5 shrink-0 text-[#52565E]" />
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <div className="min-w-0 truncate text-[13px] font-medium tracking-[-0.01em] text-[#111113]">
            {artifact?.title || (loading ? "Opening…" : "Live board")}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-[#8A8F98]">
            {artifact && (
              <>
                <span>{kindLabel}</span>
                {generating && written < total ? (
                  <span className="inline-flex items-center gap-1 text-[#2563EB]">
                    · <Loader2 className="h-3 w-3 animate-spin" />
                    {total > 1 ? `${written} of ${total} sections` : "writing"}
                  </span>
                ) : (
                  total > 1 && <span>· {total} {isDeck ? "slides" : "sections"}</span>
                )}
                {canRefreshLive && artifact.refreshed_at && <span>· Updated {ago(artifact.refreshed_at)}</span>}
                {artifact.shared && (
                  <span className="inline-flex items-center gap-1 text-[#047857]">
                    · <Link2 className="h-3 w-3" />
                    Shared
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {isDeck && (
          <button
            type="button"
            onClick={() => setPresenting(true)}
            disabled={generating || written === 0}
            title="Show the slides full screen"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Present
          </button>
        )}

        {bound && (
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing || locked}
            title="Run the queries again"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        )}

        {bound && artifact?.session_id && (
          <button
            type="button"
            onClick={openSources}
            disabled={openingSources || locked}
            title="Edit or replace the CSV files this dashboard is built on"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {openingSources ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Table2 className="h-3.5 w-3.5" />}
            Edit source
          </button>
        )}

        {canRefreshLive && artifact && (
          <div className="inline-flex h-7 items-center rounded-lg border border-[#E3E5EA] bg-white">
            <button
              type="button"
              onClick={() => onRefreshLive?.()}
              disabled={chatBusy || locked}
              title={`Look up again the ${liveCount} ${liveCount === 1 ? "search" : "searches"} this board was made from`}
              className="inline-flex h-full cursor-pointer items-center gap-1.5 rounded-l-lg px-2 text-[12px] font-medium text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={toggleAuto}
              aria-pressed={Boolean(artifact.auto_refresh)}
              title={artifact.auto_refresh ? "Auto is on: opening this board refreshes it when it is over 30 minutes old" : "Turn on to refresh this board by itself when you open it"}
              className={`inline-flex h-full cursor-pointer items-center gap-1 rounded-r-lg border-l border-[#E3E5EA] px-2 text-[11.5px] font-medium transition ${
                artifact.auto_refresh ? "bg-[#111113] text-white" : "text-[#8A8F98] hover:bg-[#F3F4F6] hover:text-[#111113]"
              }`}
            >
              {artifact.auto_refresh && <Check className="h-3 w-3" />}
              Auto
            </button>
          </div>
        )}

        {artifact && (
          <div className="inline-flex h-7 items-center rounded-lg bg-[#F0F1F4] p-0.5" role="tablist" aria-label="Show the board or its code">
            {(
              [
                { id: "preview", label: "Preview", Icon: Eye },
                { id: "code", label: "OpenUI code", Icon: Code2 },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                aria-label={label}
                onClick={() => setMode(id)}
                title={id === "code" ? "See the OpenUI Lang this board is drawn from" : "See the board"}
                className={`inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-md transition ${
                  mode === id ? "bg-white text-[#111113] shadow-[0_1px_2px_rgba(17,17,19,0.12)]" : "text-[#6B707A] hover:text-[#111113]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        )}

        <div ref={shareRef} className="relative">
          <button
            type="button"
            onClick={() => setShareOpen((v) => !v)}
            disabled={!artifact || generating}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111113] px-2.5 text-[12px] font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Share2 className="h-3 w-3" />
            Share
          </button>
          {shareOpen && artifact && (
            <div className="absolute top-9 right-0 z-30 w-[320px] rounded-2xl border border-[#E3E5EA] bg-white p-4 shadow-[0_18px_50px_rgba(17,17,19,0.18)]">
              <div className="text-[13.5px] font-medium text-[#111113]">Share this {artifact.kind === "dashboard" ? "dashboard" : isDeck ? "presentation" : "live board"}</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B707A]">
                {artifact.shared ? "Anyone with the link can view it." : "Anyone with the link can view. No account needed."}
                {artifact.kind === "dashboard" ? " Figures stay live." : ""}
              </p>
              {artifact.shared && artifact.share_url ? (
                <>
                  <div className="mt-3 flex items-center gap-1.5 rounded-xl border border-[#E3E5EA] bg-[#F6F7F9] p-1 pl-3">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#111113]">{artifact.share_url}</span>
                    <button
                      type="button"
                      onClick={copyLink}
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111113] px-2.5 text-[12px] font-medium text-white transition hover:bg-[#2A2B30]"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <a
                      href={artifact.share_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#2563EB] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open the shared page
                    </a>
                    <button
                      type="button"
                      onClick={() => toggleShare(false)}
                      disabled={sharing}
                      className="cursor-pointer rounded-lg px-2 py-1 text-[12.5px] font-medium text-[#B42318] transition hover:bg-[#FEF3F2] disabled:opacity-50"
                    >
                      Stop sharing
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => toggleShare(true)}
                  disabled={sharing}
                  className="mt-3 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#111113] text-[13px] font-medium text-white transition hover:bg-[#2A2B30] disabled:opacity-50"
                >
                  {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                  Create a public link
                </button>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={close}
          title="Close the panel"
          className="cursor-pointer rounded-lg p-1 text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* data-popup-host: an app's Popup is drawn over this area (the part of the board the person sees). */}
      <div className="relative min-h-0 flex-1" data-popup-host>
      <div className="absolute inset-0 overflow-y-auto px-5 py-5">
        {artifact && mode === "code" ? (
          <OpenUICode artifact={artifact} live={live} />
        ) : artifact ? (
          <ArtifactView artifact={artifact} live={live} editing={editing}
            onFollowUp={chatBusy ? undefined : onFollowUp} keepState />
        ) : (
          <div className="flex h-full items-center justify-center text-[13px] text-[#7B808A]">
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Opening the live board
              </span>
            ) : (
              "No live board is open."
            )}
          </div>
        )}
      </div>
      </div>
      {presenting && artifact && <DeckPresenter artifact={artifact} onClose={() => setPresenting(false)} />}
      {sources && artifact && (
        <SourceEditor
          title={artifact.title}
          pageId={artifact.id}
          tables={sources}
          onClose={() => setSources(null)}
          onSaved={(result) => {
            // The server already ran this dashboard's figures again; show them.
            if (!result.pages.some((p) => p.id === artifact.id)) return;
            const id = artifact.id;
            refreshArtifact(id)
              .then((results) => setArtifact((prev) => (prev && prev.id === id ? { ...prev, query_results: results } : prev)))
              .catch(() => onError("Saved, but the dashboard could not be reloaded. Press Refresh."));
          }}
        />
      )}
    </aside>
  );
}
