"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  Database,
  BookOpenText,
  FileSearch,
  FileText,
  FolderSearch,
  Globe,
  LayoutDashboard,
  Loader2,
  LayoutGrid,
  ListChecks,
  MapPin,
  PanelRight,
  PencilLine,
  Play,
} from "lucide-react";
import { ThemedOpenUIRenderer } from "@/lib/openui-library";
import { FormaLogoBadge } from "@/components/FormaLogo";
import type { ChatMessage, ToolActivity, ToolCallTrace } from "@/lib/api";
import {
  type DesignSystem,
  FALLBACK_DESIGN_SYSTEM,
} from "@/lib/design-system";

function GoogleMark({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.200 3.500-8.800Z" />
      <path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.700-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600H1.300a12 12 0 0 0 0 10.800l4-3.100Z" />
      <path fill="#EA4335" d="M12 4.800c1.800 0 3.300.600 4.600 1.800l3.400-3.400A12 12 0 0 0 1.300 6.600l4 3.100c.900-2.900 3.600-4.900 6.700-4.900Z" />
    </svg>
  );
}

type IconType = React.ComponentType<{ className?: string }>;

/** How each step is named: while it runs, once it is done, and in one grey line. */
const STEPS: Record<string, { Icon: IconType; running: string; done: string; describe: (detail?: string) => string }> = {
  compare_photo: {
    Icon: FileSearch,
    running: "Comparing listing photos",
    done: "Compared listing photos",
    describe: () => "Checked product shape, colours and visible details",
  },
  research: {
    Icon: FileSearch,
    running: "Checking live sources",
    done: "Checked live sources",
    describe: (detail) => detail || "Compared matching results",
  },
  web_search: {
    Icon: GoogleMark,
    running: "Searching the web",
    done: "Searched the web",
    describe: (d) => (d ? `Looked up “${d}” for current facts.` : "Looked up current facts on the web."),
  },
  find_places: {
    Icon: MapPin,
    running: "Finding places",
    done: "Found places",
    describe: (d) => (d ? `Pulled real places, ratings and photos for “${d}”.` : "Pulled real places with ratings and photos."),
  },
  find_videos: {
    Icon: Play,
    running: "Finding videos",
    done: "Found videos",
    describe: (d) => (d ? `Picked videos that match “${d}”.` : "Picked videos that match the question."),
  },
  search_documents: {
    Icon: FileSearch,
    running: "Searching your documents",
    done: "Searched your documents",
    describe: (d) => (d ? `Read the passages closest to “${d}”.` : "Read the passages closest to the question."),
  },
  read_document: {
    Icon: BookOpenText,
    running: "Reading your document",
    done: "Read your document",
    describe: (d) => (d ? `Read ${d.replace(" · ", ", parts ")} in full.` : "Read part of the document in full."),
  },
  query_csv_sql: {
    Icon: Database,
    running: "Querying your data",
    done: "Queried your data",
    describe: (d) => (d ? d : "Ran a read-only query on the uploaded tables."),
  },
  list_session_sources: {
    Icon: FolderSearch,
    running: "Checking attached files",
    done: "Checked attached files",
    describe: () => "Looked at which tables and documents this chat can use.",
  },
  fetch_url: {
    Icon: Globe,
    running: "Reading a web page",
    done: "Read a web page",
    describe: (d) => (d ? d.replace(/^https?:\/\//, "") : "Opened the page and took its text."),
  },
  plan_app: {
    Icon: ListChecks,
    running: "Planning the app",
    done: "Planned the app",
    describe: (d) => (d ? d : "Worked out the screens, state and actions before writing it."),
  },
  get_forecast: {
    Icon: Globe,
    running: "Checking the forecast",
    done: "Checked the forecast",
    describe: (d) => d || "Daily observations from Open-Meteo via Monid",
  },
  review_app: {
    Icon: ListChecks,
    running: "Reviewing the app",
    done: "Reviewed the app",
    describe: (d) => d || "Checked the workflow against your request.",
  },
  verify_app: {
    Icon: ListChecks,
    running: "Testing the app",
    done: "Tested app interactions",
    describe: (d) => d || "Checked how the controls respond.",
  },
  load_kits: {
    Icon: LayoutGrid,
    running: "Picking components",
    done: "Picked components",
    describe: () => "Loaded the extra building blocks this answer needs.",
  },
  open_board: {
    Icon: PanelRight,
    running: "Writing the live board",
    done: "Wrote the live board",
    describe: (d) => (d ? `“${d}” is open beside the chat.` : "Opened a board beside the chat."),
  },
  edit_board: {
    Icon: PencilLine,
    running: "Updating the live board",
    done: "Updated the live board",
    describe: (d) => (d ? `Changed only what moved on “${d}”.` : "Changed only the parts that moved."),
  },
  create_artifact: {
    Icon: FileText,
    running: "Writing the page",
    done: "Wrote the page",
    describe: (d) => (d ? `“${d}”, written section by section.` : "Written section by section."),
  },
};
const FALLBACK_STEP = { Icon: LayoutGrid, running: "Working", done: "Finished a step", describe: (d?: string) => d || "" };
const stepOf = (tool: string) => STEPS[tool] || FALLBACK_STEP;

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-[2.5px] pl-0.5" aria-hidden="true">
      <span className="thinking-dot h-[2.5px] w-[2.5px] rounded-full bg-current" />
      <span className="thinking-dot h-[2.5px] w-[2.5px] rounded-full bg-current" />
      <span className="thinking-dot h-[2.5px] w-[2.5px] rounded-full bg-current" />
    </span>
  );
}

/** The logo mark with its border running, then what is happening, then three dots in turn. */
function Working({ label, detail }: { label: string; detail?: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5 text-[13px] font-medium text-[#3F434B]">
      <FormaLogoBadge size="xs" animated />
      <span className="inline-flex min-w-0 items-baseline gap-1">
        <span className="shrink-0">{label}</span>
        {detail && <span className="truncate font-normal text-[#8A8F98]">{detail}</span>}
        <ThinkingDots />
      </span>
    </span>
  );
}

function seconds(ms: number) {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The steps behind an answer: one line while they run, a timeline when opened. */
function ToolThread({ tools, activity, running }: { tools: ToolCallTrace[]; activity?: ToolActivity | null; running: boolean }) {
  const [open, setOpen] = useState(false);
  const current = running && activity ? stepOf(activity.tool) : null;
  const monid = tools.filter(t => t.status === "ok" && t.label?.startsWith("Monid ·"));
  const resultCount = monid.reduce((n, t) => n + Number(t.label?.match(/(\d+) results/)?.[1] || 0), 0);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={tools.length === 0}
        className="group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full py-1 pr-2 text-left disabled:cursor-default"
      >
        {running ? (
          <Working label={current ? current.running : "Thinking"} detail={resultCount ? `${resultCount} results via Monid` : undefined} />
        ) : (
          <span className="text-[12.5px] font-medium text-[#6B707A] transition group-hover:text-[#111113]">
            Used {tools.length} tool{tools.length === 1 ? "" : "s"}{monid.length > 0 && " · Monid"}
          </span>
        )}
        {tools.length > 0 && (
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#9CA3AF] transition-transform duration-300 group-hover:text-[#111113] ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>

      <div className="slide-fold" data-open={open && tools.length > 0}>
        <div>
          <ol className="pt-2 pb-1">
            {tools.map((t, idx) => {
              const step = stepOf(t.tool);
              const failed = t.status !== "ok";
              const last = idx === tools.length - 1;
              return (
                <li key={idx} className="relative flex gap-3 pb-4 last:pb-0">
                  {!last && <span className="absolute top-7 bottom-0 left-[13px] w-px bg-[#E6E8EC]" aria-hidden="true" />}
                  <span
                    className={`relative z-10 flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full border bg-white ${
                      failed ? "border-[#FCA5A5] text-[#DC2626]" : "border-[#E6E8EC] text-[#3F434B]"
                    }`}
                  >
                    {failed ? <AlertCircle className="h-3.5 w-3.5" /> : <step.Icon className="h-3.5 w-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1 pt-[3px]">
                    <span className="block text-[13px] font-medium leading-snug text-[#111113]">
                      {failed ? t.tool === "verify_app" ? "Some checks didn’t pass" : `${step.running} did not work` : step.done}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-snug text-[#8A8F98]">
                      <span className="truncate">{failed ? t.detail || "This step did not work, so the agent tried again." : t.detail?.startsWith("Monid ·") ? t.detail : step.describe(t.detail)}</span>
                      <span className="shrink-0">·</span>
                      <span className="shrink-0 tabular-nums">{seconds(t.durationMs)}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

export function MessageFeed({
  messages,
  designSystems,
  sending,
  lastUserMsgRef,
  onFormSubmit,
  onOpenArtifact,
  openArtifactId,
}: {
  messages: ChatMessage[];
  designSystems: DesignSystem[];
  sending: boolean;
  lastUserMsgRef: React.RefObject<HTMLDivElement | null>;
  onFormSubmit: (prompt: string, say?: string) => void;
  /** Opens a page (document or dashboard) beside the chat. */
  onOpenArtifact?: (artifactId: string) => void;
  /** The page that is open now, so its card can show it. */
  openArtifactId?: string | null;
}) {
  // Find index of the latest user message so we can attach the 10%-from-top scroll target
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  // A board edited over many turns gets one link, on the latest turn that touched it.
  const lastTurnOfBoard = new Map<string, string>();
  for (const m of messages) if (m.artifact?.id) lastTurnOfBoard.set(m.artifact.id, m.id);

  const answerStarted = messages.some(
    (m) => m.streaming && (m.content || m.openui_code || m.artifact || m.activity || (m.tool_calls || []).length > 0)
  );

  // The latest turn (the question and its answer) is always at least one
  // screen tall, so the question can sit near the top while the answer
  // arrives below it. The height does not depend on whether the agent is
  // still working, so nothing jumps when the answer finishes.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [viewHeight, setViewHeight] = useState(0);
  useLayoutEffect(() => {
    const view = rootRef.current?.parentElement;
    if (!view) return;
    const read = () => setViewHeight(view.clientHeight);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(view);
    return () => ro.disconnect();
  }, []);
  // The question sits 10% from the top (see scrollLatestUserToTenPercent); the list ends with 40px of padding.
  const turnMinHeight = viewHeight ? Math.max(0, Math.round(viewHeight * 0.9) - 40) : undefined;
  const splitAt = lastUserIdx >= 0 ? lastUserIdx : messages.length;

  const renderMessage = (msg: ChatMessage, idx: number) =>
        msg.role === "user" ? (
          <div
            key={msg.id}
            ref={idx === lastUserIdx ? lastUserMsgRef : undefined}
            className="flex flex-col items-end gap-1.5"
          >
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="flex max-w-[82%] flex-wrap justify-end gap-1.5">
                {msg.attachments.map((a) => (
                  <a key={a.id} href={a.url} target="_blank" rel="noreferrer" title={a.name} className="block cursor-zoom-in">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={a.url}
                      alt={a.name}
                      className="max-h-[180px] max-w-[260px] rounded-2xl border border-[#E3E5EA] bg-white object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
            <div className="max-w-[82%] rounded-2xl rounded-tr-md bg-[#F3F4F6] px-4 py-2.5 text-[14px] leading-relaxed text-[#111113] whitespace-pre-wrap">
              {msg.content}
            </div>
          </div>
        ) : (
          <AssistantTurn
            key={msg.id}
            message={msg}
            designSystems={designSystems}
            onFormSubmit={onFormSubmit}
            onOpenArtifact={onOpenArtifact}
            openArtifactId={openArtifactId}
            showBoardLink={!!msg.artifact && lastTurnOfBoard.get(msg.artifact.id) === msg.id}
          />
        );

  return (
    <div ref={rootRef} className="mx-auto w-full max-w-[900px] space-y-6 px-4 pt-4 pb-10 sm:px-6">
      {messages.slice(0, splitAt).map((msg, idx) => renderMessage(msg, idx))}
      {(splitAt < messages.length || sending) && (
        <div className="space-y-6" style={{ minHeight: turnMinHeight }}>
          {messages.slice(splitAt).map((msg, i) => renderMessage(msg, splitAt + i))}
          {/* Shown only until the first sign of the answer arrives */}
          {sending && !answerStarted && (
            <div className="py-1">
              <Working label="Thinking" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AssistantTurn({
  message,
  designSystems,
  onFormSubmit,
  onOpenArtifact,
  openArtifactId,
  showBoardLink,
}: {
  message: ChatMessage;
  designSystems: DesignSystem[];
  onFormSubmit: (prompt: string, say?: string) => void;
  onOpenArtifact?: (artifactId: string) => void;
  openArtifactId?: string | null;
  /** False on older turns of a board that a later turn also changed. */
  showBoardLink: boolean;
}) {
  const tools = (message.tool_calls || []) as ToolCallTrace[];

  // STRICT SNAPSHOT ISOLATION:
  // Always render using the frozen design_system_snapshot stored on this message.
  // Switching the active chat theme NEVER alters previously generated UI.
  const lockedDesignSystem =
    message.design_system_snapshot ||
    designSystems.find(
      (ds) => ds.slug === message.theme_id || ds.id === message.theme_id
    ) ||
    designSystems[0] ||
    FALLBACK_DESIGN_SYSTEM;

  return (
    <div className="space-y-3">
      {(tools.length > 0 || (message.streaming && message.activity)) && (
        <ToolThread
          tools={tools}
          activity={message.activity}
          running={!!message.streaming && !message.content && !message.openui_code && (!message.artifact || !!message.activity)}
        />
      )}

      {message.streaming && message.researchPreview && !message.artifact && (
        <aside aria-label="First results" className="max-w-full rounded-2xl border border-[#e6e8ec] bg-white p-4 text-[#191b20]">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#626772]">
            <span className="inline-flex items-center gap-1.5"><span className="size-1.5 animate-pulse rounded-full bg-emerald-600" />
              {message.researchPreview.type === "places" ? "Places found" : message.researchPreview.type === "offers" ? "Listings found" : "Pages found"}
            </span>
            <span>{message.researchPreview.via}</span>
          </div>
          <h3 className="mb-2 line-clamp-2 text-[15px] font-medium">{message.researchPreview.query}</h3>
          {message.researchPreview.items.map((item, index) => (
            <div key={index} className="flex items-center gap-3 border-t border-[#eff0f3] py-2 text-[13px]">
              {item.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.image} alt="" referrerPolicy="no-referrer" className="size-12 shrink-0 rounded-lg object-contain" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs text-[#6b707a]">{item.source}</div>
                {item.url ? <a className="flex items-center gap-1 hover:underline" href={item.url} target="_blank" rel="noopener noreferrer">
                  <span className="truncate">{item.title}</span><ArrowUpRight className="size-3.5 shrink-0" />
                </a> : <div className="truncate">{item.title}</div>}
              </div>
              {item.price && <strong className="font-medium tabular-nums">{item.price}</strong>}
            </div>
          ))}
          <p className="pt-1 text-xs text-[#6b707a]">{message.researchPreview.type === "places" ? "Checking nearby options and arranging your route…" : "Still checking options. These results may include other variants."}</p>
        </aside>
      )}

      {message.content && (
        <p className="pl-[5px] text-[14.5px] leading-relaxed text-[#1F2937]">
          {message.content}
        </p>
      )}

      {message.artifact && showBoardLink && (
        <button
          type="button"
          onClick={() => onOpenArtifact?.(message.artifact!.id)}
          title={openArtifactId === message.artifact.id ? "Open beside the chat" : "Open the live board"}
          className={`group inline-flex h-8 max-w-[340px] cursor-pointer items-center gap-2 rounded-full border bg-white pr-2.5 pl-2 text-left transition hover:border-[#111113] ${
            openArtifactId === message.artifact.id ? "border-[#C9CDD5]" : "border-[#E3E5EA]"
          }`}
        >
          {message.streaming ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9CA3AF]" />
          ) : message.artifact.kind === "dashboard" ? (
            <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-[#52565E]" />
          ) : (
            <PanelRight className="h-3.5 w-3.5 shrink-0 text-[#52565E]" />
          )}
          <span className="min-w-0 truncate text-[12.5px] font-medium text-[#111113]">{message.artifact.title}</span>
          <span className="shrink-0 text-[11.5px] text-[#8A8F98]">
            {message.streaming ? "updating" : message.artifact.kind === "dashboard" ? "Dashboard" : "Live board"}
          </span>
          {!message.streaming && (
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF] transition group-hover:text-[#111113]" />
          )}
        </button>
      )}

      {message.openui_code && (
        <div className="space-y-1.5">
          <ThemedOpenUIRenderer
            code={message.openui_code}
            designSystem={lockedDesignSystem}
            onFormSubmit={onFormSubmit}
            isStreaming={!!message.streaming}
            queryResults={message.query_results}
          />
        </div>
      )}
    </div>
  );
}
