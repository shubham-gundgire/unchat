"use client";

import React, { useEffect, useRef, useState } from "react";
import { Link2, Loader2, MessageSquare, Search, Sparkles } from "lucide-react";
import type { AppSummary, Artifact, StarterApp } from "@/lib/api";
import { ArtifactView } from "@/components/artifact/ArtifactView";
import { formatWhen } from "./FileTypeIcon";

/** The width an app is drawn at inside its card, before it is scaled down to fit. */
const DRAW_WIDTH = 900;
const THUMB_HEIGHT = 200;

/**
 * Every app the person has made, each shown as itself: the real app drawn small,
 * with what it remembers. Opening one starts a new chat with the app beside it,
 * so the person can use it, or ask for changes, from a clean conversation.
 */
export function AppsPage({
  apps,
  loading,
  onOpenApp,
  starters,
  starterError,
  onRetryStarters,
  openingStarter = null,
  onOpenStarter,
}: {
  apps: AppSummary[];
  loading: boolean;
  onOpenApp: (app: AppSummary) => void;
  starters: StarterApp[];
  starterError: boolean;
  onRetryStarters: () => void;
  openingStarter?: string | null;
  onOpenStarter?: (starter: StarterApp) => void;
}) {
  const [query, setQuery] = useState("");
  const normalize = (text: string) => text.toLowerCase().replace(/[-\s]+/g, " ").trim();
  const q = normalize(query);
  const shown = apps.filter((a) => !q || normalize(a.title).includes(q) || normalize(a.session_title).includes(q));
  const shownStarters = starters.filter((s) => !q || normalize(s.name).includes(q) || normalize(s.blurb).includes(q));

  return (
    <div className="animate-page-in relative z-10 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] px-6 pt-16 pb-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-medium tracking-[-0.03em] text-[#111113]">Apps</h1>
            <p className="mt-1 text-[13px] text-[#7B808A]">Open an app or ask the agent to build it by name.</p>
          </div>
          <div className="flex w-[260px] items-center gap-2 rounded-xl border border-[#E6E8EC] bg-white px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps"
              className="w-full bg-transparent text-[13px] text-[#111113] outline-none placeholder:text-[#9CA3AF]"
            />
          </div>
        </div>

        {!starters.length && (
          <div role="status" className="mt-8 flex items-center gap-3 text-[13px] text-[#636873]">
            {starterError ? (
              <>
                We couldn’t load the starter apps.
                <button type="button" onClick={onRetryStarters} className="font-medium text-[#111113] underline underline-offset-4">
                  Try again
                </button>
              </>
            ) : (
              <><Loader2 className="h-4 w-4 animate-spin" /> Loading starter apps…</>
            )}
          </div>
        )}

        {shownStarters.length > 0 && onOpenStarter && (
          <section className="mt-8">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[#7B808A]" />
              <h2 className="text-[13px] font-medium text-[#111113]">Starter apps ({shownStarters.length})</h2>
              <span className="text-[12px] text-[#9CA3AF]">Built in OpenUI. Opening one gives you your own copy in a new chat.</span>
            </div>
            <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5">
              {shownStarters.map((s) => (
                <AppCard
                  key={s.id}
                  artifact={s.preview}
                  title={s.name}
                  busy={openingStarter === s.id}
                  meta={<span className="line-clamp-2 whitespace-normal">{s.blurb}</span>}
                  onOpen={() => onOpenStarter(s)}
                />
              ))}
            </div>
          </section>
        )}

        {shownStarters.length > 0 && shown.length > 0 && onOpenStarter && (
          <h2 className="mt-10 text-[13px] font-medium text-[#111113]">Your apps</h2>
        )}

        {shown.length === 0 && (shownStarters.length > 0 || !starters.length) ? null : shown.length === 0 ? (
          <div className="flex flex-col items-center py-24 text-center text-[13px] text-[#9CA3AF]">
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading your apps…
              </span>
            ) : (
              "No apps match."
            )}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5">
            {shown.map((app) => (
              <AppCard
                key={app.id}
                artifact={app}
                title={app.title}
                onOpen={() => onOpenApp(app)}
                meta={
                  <>
                    {app.session_title && (
                      <>
                        <MessageSquare className="h-3 w-3 shrink-0" />
                        <span className="truncate">{app.session_title}</span>
                        <span>·</span>
                      </>
                    )}
                    <span className="shrink-0">{formatWhen(app.updated_at)}</span>
                    {app.shared && (
                      <span className="ml-1 inline-flex shrink-0 items-center gap-1 text-[#047857]">
                        <Link2 className="h-3 w-3" />
                        Shared
                      </span>
                    )}
                  </>
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AppCard({
  artifact,
  title,
  meta,
  onOpen,
  busy = false,
}: {
  artifact: Artifact;
  title: string;
  meta: React.ReactNode;
  onOpen: () => void;
  busy?: boolean;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // Drawn only once the card scrolls into view: a long list of apps stays light.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The actual height depends on the app, its state and loaded fonts. Measure
  // unscaled content so changing the transform cannot trigger another resize.
  useEffect(() => {
    const frame = frameRef.current;
    const preview = previewRef.current;
    if (!visible || !frame || !preview) return;
    const fit = () => {
      const width = frame.clientWidth - 16;
      const height = frame.clientHeight - 16;
      if (width <= 0 || height <= 0 || !preview.offsetHeight) return;
      const scale = Math.min(width / DRAW_WIDTH, height / preview.offsetHeight);
      preview.style.transform = `translate(-50%, -50%) scale(${scale})`;
      preview.style.visibility = "visible";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(preview);
    fit();
    return () => observer.disconnect();
  }, [visible]);

  return (
    // A div, not a button: the app drawn inside has buttons and fields of its own.
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white text-left transition hover:-translate-y-0.5 hover:border-[#D3D6DC] hover:shadow-[0_14px_36px_-14px_rgba(17,17,19,0.22)] focus-visible:outline-2 focus-visible:outline-[#111113]"
    >
      <div ref={frameRef} className="relative w-full overflow-hidden border-b border-[#EEF0F3] bg-[#F4F5F7]" style={{ height: THUMB_HEIGHT }}>
        {visible ? (
          // inert: nothing in a preview can be focused, clicked or typed into.
          <div
            ref={previewRef}
            aria-hidden
            {...({ inert: true } as Record<string, boolean>)}
            className="pointer-events-none absolute top-1/2 left-1/2"
            style={{ width: DRAW_WIDTH, visibility: "hidden" }}
          >
            <ArtifactView artifact={artifact} preview />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-[#C9CDD4]" />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1 px-4 py-3">
        <span className="flex items-center gap-2 text-[14px] font-medium tracking-[-0.01em] text-[#111113]">
          <span className="truncate">{title}</span>
          {busy && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9CA3AF]" />}
        </span>
        <span className="flex items-center gap-1.5 truncate text-[11.5px] text-[#8A8F98]">{meta}</span>
      </div>
    </div>
  );
}
