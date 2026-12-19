"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { type Artifact, fetchSharedArtifact, refreshSharedArtifact } from "@/lib/api";
import { ArtifactView, DeckPresenter } from "@/components/artifact/ArtifactView";
import { FormaLogoBadge, FormaMark } from "@/components/FormaLogo";
import { APP_NAME } from "@/lib/brand";

/** How often an open shared dashboard asks for fresh figures. */
const REFRESH_EVERY_MS = 60_000;

/**
 * A page opened by its public link: read-only, no sign-in. A dashboard asks
 * the server to refresh its figures; the server runs only the queries saved
 * in the page, so a visitor has nothing to send but the link itself.
 */
export default function SharedPage() {
  // The link token is read from the address in the browser.
  return (
    <Suspense fallback={null}>
      <SharedPageBody />
    </Suspense>
  );
}

function SharedPageBody() {
  const token = String(useParams<{ token: string }>().token || "");
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const results = await refreshSharedArtifact(token);
      setArtifact((prev) => (prev ? { ...prev, query_results: results } : prev));
    } catch {
      // The page keeps the figures it has.
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    fetchSharedArtifact(token)
      .then((loaded) => {
        if (!active) return;
        setArtifact(loaded);
        document.title = `${loaded.title} · ${APP_NAME}`;
      })
      .catch((err) => active && setError(err.message || "This page could not be loaded."));
    return () => {
      active = false;
    };
  }, [token]);

  // A page whose figures are bound to queries: they are read again when the
  // link is opened, and at intervals while it stays open.
  const isDashboard = Boolean(artifact && (artifact.kind === "dashboard" || Object.keys(artifact.query_results || {}).length > 0));
  const isDeck = artifact?.kind === "presentation";
  useEffect(() => {
    if (!isDashboard) return;
    void refresh();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_EVERY_MS);
    return () => window.clearInterval(id);
  }, [isDashboard, refresh]);

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#F7F8FA] px-6 text-center">
        <FormaLogoBadge size="md" animated={false} />
        <h1 className="text-[20px] font-medium tracking-[-0.02em] text-[#111113]">This page is not available</h1>
        <p className="max-w-[420px] text-[14px] leading-relaxed text-[#6B707A]">{error}</p>
      </main>
    );
  }

  if (!artifact) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F7F8FA] text-[13px] text-[#6B707A]">
        <span className="inline-flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Opening the page
        </span>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F7F8FA]">
      <div className="px-4 py-8">
        <ArtifactView artifact={artifact} />
      </div>
      {/* The only chrome on a shared page: a small badge, out of the way. */}
      <div className="fixed right-3 bottom-3 z-30 flex items-center gap-1.5 print:hidden">
        {isDeck && (
          <button
            type="button"
            onClick={() => setPresenting(true)}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[#E3E5EA] bg-white/95 px-2.5 text-[11.5px] font-medium text-[#111113] shadow-[0_4px_14px_-6px_rgba(17,17,19,0.25)] backdrop-blur transition hover:bg-white"
          >
            <Play className="h-3 w-3" />
            Present
          </button>
        )}
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[#E3E5EA] bg-white/95 pr-2.5 pl-1.5 text-[11.5px] font-medium text-[#52565E] shadow-[0_4px_14px_-6px_rgba(17,17,19,0.25)] backdrop-blur transition hover:text-[#111113]"
        >
          <FormaMark className="h-4 w-4" />
          Made with {APP_NAME}
        </a>
      </div>
      {presenting && <DeckPresenter artifact={artifact} onClose={() => setPresenting(false)} />}
    </main>
  );
}
