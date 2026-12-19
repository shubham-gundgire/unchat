"use client";

import { FolderOpen, BookOpenText, Files, Globe2 } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { API_URL, fetchCurrentUser } from "@/lib/auth";
import { FormaLogoBadge } from "@/components/FormaLogo";
import { APP_NAME } from "@/lib/brand";

const ERROR_MESSAGES: Record<string, string> = {
  oauth_not_configured:
    "Google OAuth isn't configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to backend/.env to enable sign-in.",
  invalid_oauth_state:
    "Your sign-in session expired. Please try signing in with Google again.",
  token_exchange_failed:
    "Could not verify your Google credentials. Please check your OAuth Client ID and Secret.",
  userinfo_failed:
    "Could not retrieve your Google profile. Please try again.",
  access_denied: "Google sign-in was canceled.",
  auth_failed: "Something went wrong during sign-in. Please try again.",
};

const STORAGE_KEY = "forma_draggable_offsets_v2";

// Card layout is frozen: positions come from the saved arrangement, dragging is disabled.
const DRAG_LOCKED = true;

type OffsetMap = Record<string, { x: number; y: number }>;

function GoogleIcon() {
  return (
    <svg className="h-[16px] w-[16px]" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

function DraggableCard({
  id,
  offset,
  applyOffset,
  zIndex,
  onDragStart,
  onDragMove,
  onDragEnd,
  className = "",
  children,
}: {
  id: string;
  offset: { x: number; y: number };
  applyOffset: boolean;
  zIndex: number;
  onDragStart: (id: string) => void;
  onDragMove: (id: string, x: number, y: number) => void;
  onDragEnd: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!applyOffset || DRAG_LOCKED) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onDragStart(id);
    dragOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragOriginRef.current) return;
    const dx = e.clientX - dragOriginRef.current.startX;
    const dy = e.clientY - dragOriginRef.current.startY;
    onDragMove(
      id,
      dragOriginRef.current.origX + dx,
      dragOriginRef.current.origY + dy
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragOriginRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragOriginRef.current = null;
    setDragging(false);
    onDragEnd();
  };

  return (
    <article
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        transform: applyOffset
          ? `translate3d(${offset.x}px, ${offset.y}px, 0) ${
              dragging ? "scale(1.02)" : ""
            }`
          : undefined,
        zIndex: dragging ? 999 : zIndex,
        touchAction: applyOffset && !DRAG_LOCKED ? "none" : undefined,
      }}
      className={`min-w-0 select-none transition-shadow duration-150 max-xl:mb-3.5 max-xl:inline-block max-xl:w-full max-xl:break-inside-avoid max-xl:align-top ${
        applyOffset && !DRAG_LOCKED
          ? dragging
            ? "cursor-grabbing shadow-[0_22px_48px_-12px_rgba(17,17,19,0.22)]"
            : "cursor-grab hover:shadow-[0_14px_32px_-10px_rgba(17,17,19,0.14)]"
          : ""
      } ${className}`}
    >
      {children}
    </article>
  );
}

const CASH_FLOW_BARS = [
  { month: "Jan", h: 52, active: false },
  { month: "Feb", h: 44, active: false },
  { month: "Mar", h: 86, active: true },
  { month: "Apr", h: 48, active: false },
  { month: "May", h: 64, active: false },
  { month: "Jun", h: 38, active: false },
];

const LEDGER_ROWS = [
  {
    checked: false,
    badgeBg: "bg-[#FEE2E2] text-[#DC2626]",
    badgeText: "A",
    activity: "Cloud Compute",
    orderId: "INV_0076",
    price: "$25,500",
    status: "Completed",
    dot: "bg-[#10B981]",
  },
  {
    checked: true,
    badgeBg: "bg-[#FEF3C7] text-[#D97706]",
    badgeText: "✦",
    activity: "Enterprise Plan",
    orderId: "INV_0073",
    price: "$50,200",
    status: "In Review",
    dot: "bg-[#F59E0B]",
  },
  {
    checked: false,
    badgeBg: "bg-[#DBEAFE] text-[#2563EB]",
    badgeText: "◆",
    activity: "Vector Storage",
    orderId: "INV_0069",
    price: "$15,900",
    status: "Completed",
    dot: "bg-[#10B981]",
  },
];

export function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [checkingSession, setCheckingSession] = useState(true);
  const [redirecting, setRedirecting] = useState(false);

  const [offsets, setOffsets] = useState<OffsetMap>({});
  const [zIndices, setZIndices] = useState<Record<string, number>>({});
  const [isXl, setIsXl] = useState(false);
  const topZRef = useRef(20);

  const errorCode = searchParams.get("error");
  const errorMessage = errorCode
    ? ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.auth_failed
    : null;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setOffsets(JSON.parse(saved));
      }
    } catch {
      // ignore storage errors
    }

    const mqXl = window.matchMedia("(min-width: 1280px)");
    const update = () => setIsXl(mqXl.matches);
    update();
    mqXl.addEventListener("change", update);
    return () => mqXl.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let active = true;
    fetchCurrentUser().then((user) => {
      if (!active) return;
      if (user) {
        router.replace("/chat");
      } else {
        setCheckingSession(false);
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  const handleDragStart = useCallback((id: string) => {
    topZRef.current += 1;
    const nextZ = topZRef.current;
    setZIndices((prev) => ({ ...prev, [id]: nextZ }));
  }, []);

  const handleDragMove = useCallback((id: string, x: number, y: number) => {
    setOffsets((prev) => ({ ...prev, [id]: { x, y } }));
  }, []);

  const handleDragEnd = useCallback(() => {
    setOffsets((current) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
      } catch {
        // ignore storage errors
      }
      return current;
    });
  }, []);

  const handleResetLayout = () => {
    setOffsets({});
    setZIndices({});
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const hasCustomPositions = Object.keys(offsets).length > 0;
  const getOffset = (id: string) => offsets[id] ?? { x: 0, y: 0 };
  const getZ = (id: string) => zIndices[id] ?? 10;

  const handleGoogleSignIn = () => {
    setRedirecting(true);
    window.location.href = `${API_URL}/api/auth/google`;
  };

  // While we check for an existing session, show a quiet loader instead of flashing the login page.
  if (checkingSession) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-white">
        <div className="animate-pulse">
          <FormaLogoBadge size="md" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden bg-white text-[#111113] xl:h-screen xl:overflow-hidden">
      {/* Soft matte background: a few faint, separate pastel washes + paper grain */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -top-28 -left-24 h-[520px] w-[560px] rounded-full blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, rgba(165,212,252,0.62) 0%, rgba(255,255,255,0) 72%)",
          }}
        />
        <div
          className="absolute top-[22%] -right-28 h-[440px] w-[520px] rounded-full blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, rgba(178,238,210,0.58) 0%, rgba(255,255,255,0) 72%)",
          }}
        />
        <div
          className="absolute -bottom-32 left-[30%] h-[380px] w-[620px] rounded-full blur-[120px]"
          style={{
            background:
              "radial-gradient(circle, rgba(196,222,255,0.52) 0%, rgba(255,255,255,0) 74%)",
          }}
        />
        <div
          className="absolute top-[48%] left-[6%] h-[260px] w-[320px] rounded-full blur-[100px]"
          style={{
            background:
              "radial-gradient(circle, rgba(250,214,234,0.44) 0%, rgba(255,255,255,0) 72%)",
          }}
        />
        <div className="matte-grain absolute inset-0" />
      </div>

      {/* Floating Reset pill while arranging draggable cards */}
      {isXl && hasCustomPositions && !DRAG_LOCKED && (
        <button
          type="button"
          onClick={handleResetLayout}
          className="fixed right-4 bottom-4 z-[1000] cursor-pointer rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#111113] shadow-[0_8px_24px_-8px_rgba(17,17,19,0.2)] transition hover:bg-[#F6F7F8]"
        >
          Reset card positions
        </button>
      )}

      {/* =====================================================================
          HERO / CONTINUE WITH GOOGLE SECTION (KEPT AS-IS)
      ====================================================================== */}
      <main className="relative z-20 mx-auto flex w-full max-w-[780px] shrink-0 flex-col items-center justify-center px-4 pt-[52px] pb-8 text-center sm:px-6 sm:pt-[60px] sm:pb-10 xl:pt-[48px] xl:pb-2 xl:max-[1500px]:-translate-y-[46px] min-[1501px]:translate-y-[64px]">
        <FormaLogoBadge size="md" />

        <h1 className="mt-4 text-[30px] leading-[1.14] font-medium tracking-[-0.035em] text-[#111113] sm:text-[42px] lg:text-[52px] lg:leading-[1.08]">
          Ask your files anything.
          <br />
          Get answers as living UI.
        </h1>

        <p className="mt-3 max-w-[490px] text-[12.5px] leading-[1.6] font-normal text-[#6E727A] sm:text-[13.5px]">
          Drop PDFs, query multiple CSVs, pull entire folders into a chat
          session, or paste any URL — {APP_NAME} responds with interactive charts,
          tables, and pages instead of walls of text.
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-left text-xs text-amber-900"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-5 flex w-full justify-center">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={checkingSession || redirecting}
            className="group inline-flex w-full max-w-[272px] cursor-pointer items-center justify-center gap-2.5 rounded-full bg-[#111113] px-6 py-3 text-[13.5px] font-medium tracking-[-0.01em] text-white shadow-[0_8px_20px_-8px_rgba(17,17,19,0.4)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#222327] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[244px]"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
              <GoogleIcon />
            </span>
            <span>
              {redirecting
                ? "Redirecting to Google..."
                : checkingSession
                ? "Checking session..."
                : "Continue with Google"}
            </span>
          </button>
        </div>
      </main>

      {/* =====================================================================
          14 DRAGGABLE TWINKLE-THEMED COMPONENTS (6 Specified + 8 New Relevant)
      ====================================================================== */}
      <section
        aria-label={`Draggable ${APP_NAME} interactive UI showcase`}
        className="relative z-10 mx-auto w-full max-w-[1520px] shrink-0 columns-1 gap-3.5 px-4 pt-12 pb-12 sm:columns-2 sm:px-5 lg:columns-3 xl:columns-auto xl:flex xl:flex-col xl:gap-3 xl:pt-11 xl:pb-6 xl:max-[1500px]:-translate-y-[100px]"
      >
        {/* ======================== ROW 1 (5 Cards) ======================== */}
        <div className="contents xl:flex xl:items-start xl:justify-center xl:gap-3.5">
          {/* 1. FOLDER COMPONENT (Nano Banana 3D folder render) */}
          <DraggableCard
            id="c1-pocket-folder"
            offset={getOffset("c1-pocket-folder")}
            applyOffset={isXl}
            zIndex={getZ("c1-pocket-folder")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card overflow-hidden rounded-[22px] p-2 xl:w-[196px] xl:shrink-0"
          >
            <div className="overflow-hidden rounded-[16px] bg-white">
              <div className="grid aspect-[4/3] w-full place-items-center bg-linear-to-br from-blue-50 to-sky-100 text-blue-500"><FolderOpen aria-hidden="true" className="h-1/2 w-1/2" strokeWidth={1.4} /></div>
            </div>
            <div className="flex items-center justify-between px-1.5 pt-1.5 pb-1">
              <div className="min-w-0">
                <h2 className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-[#111113]">
                  Q4 Financials
                </h2>
                <p className="text-[10px] text-[#7A7F89]">8 files · In session</p>
              </div>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3F4F6] text-[11px] text-[#111113]">
                ↗
              </span>
            </div>
          </DraggableCard>

          {/* 2. CASH FLOW CHART COMPONENT (Modeled directly on Reference Image 2!) */}
          <DraggableCard
            id="c2-cash-flow"
            offset={getOffset("c2-cash-flow")}
            applyOffset={isXl}
            zIndex={getZ("c2-cash-flow")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-4 xl:w-[372px] xl:shrink-0"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px] font-medium text-[#6B7280]">
                  Cash Flow · cashflow_26.csv
                </span>
                <div className="mt-0.5 text-[23px] leading-tight font-semibold tracking-[-0.03em] text-[#111113] tabular-nums">
                  $342,323.44
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-[#F4F5F7] p-0.5 text-[10px] font-medium">
                <span className="rounded-full px-2.5 py-1 text-[#5F636B]">
                  Monthly
                </span>
                <span className="rounded-full bg-[#0E7C5B] px-2.5 py-1 text-white">
                  • Yearly
                </span>
              </div>
            </div>

            {/* Bars + Y-axis + Floating Dark Tooltip */}
            <div className="relative mt-3.5 flex items-end gap-2.5 pt-3">
              {/* Y-axis labels */}
              <div className="flex h-[104px] flex-col justify-between pb-4 text-[9.5px] text-[#9CA3AF] tabular-nums">
                <span>50k</span>
                <span>30k</span>
                <span>10k</span>
                <span>0k</span>
              </div>

              {/* 6 Monthly Rounded Fade Bars */}
              <div className="relative grid flex-1 grid-cols-6 items-end gap-2">
                {CASH_FLOW_BARS.map((bar) => (
                  <div
                    key={bar.month}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <div className="flex h-[88px] w-full items-end">
                      <div
                        style={{ height: `${bar.h}%` }}
                        className={`relative w-full rounded-t-[10px] ${
                          bar.active
                            ? "bg-gradient-to-b from-[#0E7C5B] via-[#179C73] to-[#D1FAE5]/40"
                            : "bg-gradient-to-b from-[#DCECE5] to-[#F3F8F6]/40"
                        }`}
                      >
                        {bar.active && (
                          <>
                            <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-white bg-[#0E7C5B] shadow-xs" />

                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-[9.5px] ${
                        bar.active
                          ? "font-semibold text-[#111113]"
                          : "text-[#8A8F98]"
                      }`}
                    >
                      {bar.month}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </DraggableCard>

          {/* 3. INTERACTIVE OPENUI FORM COMPONENT (User Input Simulation Form!) */}
          <DraggableCard
            id="c3-openui-form"
            offset={getOffset("c3-openui-form")}
            applyOffset={isXl}
            zIndex={getZ("c3-openui-form")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-4 xl:w-[272px] xl:shrink-0"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#111113]">
                Run Forecast Form
              </h2>
              <span className="rounded-full bg-[#E8F8EE] px-2 py-0.5 text-[9.5px] font-semibold text-[#0E7C5B]">
                OpenUI Form
              </span>
            </div>

            <div className="mt-2.5 space-y-2.5">
              {/* Mini 2-column form selects */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9.5px] font-medium text-[#6B7280]">
                    Horizon
                  </label>
                  <div className="mt-0.5 flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[10.5px] font-medium text-[#111113]">
                    <span>Q1 2027</span>
                    <span className="text-[#9CA3AF]">▾</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[9.5px] font-medium text-[#6B7280]">
                    Scenario
                  </label>
                  <div className="mt-0.5 flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[10.5px] font-medium text-[#111113]">
                    <span>Upside</span>
                    <span className="text-[#9CA3AF]">▾</span>
                  </div>
                </div>
              </div>

              {/* Growth slider input */}
              <div>
                <div className="flex items-center justify-between text-[9.5px]">
                  <span className="font-medium text-[#6B7280]">
                    Target ARR Growth
                  </span>
                  <span className="font-semibold text-[#111113] tabular-nums">
                    +24%
                  </span>
                </div>
                <div className="relative mt-1.5 h-1.5 w-full rounded-full bg-[#ECEEF1]">
                  <div className="h-full w-[68%] rounded-full bg-[#111113]" />
                  <span className="absolute top-1/2 left-[68%] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#111113] bg-white shadow-2xs" />
                </div>
              </div>

              {/* Check pill + Submit CTA */}
              <div className="flex items-center justify-between pt-0.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#4B5563]">
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-[#111113] text-[8px] text-white">
                    ✓
                  </span>
                  Include churn
                </span>
                <span className="rounded-full bg-[#111113] px-3 py-1 text-[10px] font-medium text-white">
                  Generate UI →
                </span>
              </div>
            </div>
          </DraggableCard>

          {/* 4. WIKIPEDIA COMPONENT (Kept!) */}
          <DraggableCard
            id="c4-wikipedia"
            offset={getOffset("c4-wikipedia")}
            applyOffset={isXl}
            zIndex={getZ("c4-wikipedia")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3 xl:w-[244px] xl:shrink-0"
          >
            <div className="relative overflow-hidden rounded-[14px] border border-[#EBECEE] bg-[#F7F8FA]">
              <div className="absolute top-2 right-2 left-2 z-10 flex items-center justify-between">
                <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[9.5px] font-medium text-[#111113] shadow-2xs">
                  wikipedia.org/wiki/Bauhaus
                </span>
                <span className="rounded-full bg-[#EF4444] px-2 py-0.5 text-[8.5px] font-semibold text-white">
                  Live
                </span>
              </div>
              <div className="grid aspect-[16/10] w-full place-items-center bg-linear-to-br from-stone-50 to-orange-100 text-orange-600"><BookOpenText aria-hidden="true" className="h-1/2 w-1/2" strokeWidth={1.4} /></div>
            </div>
            <div className="mt-2.5 px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="rounded-md bg-[#E0F2FE] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#0369A1]">
                  Timeline UI
                </span>
                <span className="rounded-md bg-[#86EFAC] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#064E3B]">
                  22 Sections
                </span>
              </div>
              <p className="mt-1.5 text-[12px] leading-snug font-medium tracking-[-0.01em] text-[#111113]">
                Pulled Wikipedia link &amp; built interactive page
                <span className="animate-caret ml-1 inline-block h-3 w-[1.5px] translate-y-0.5 bg-[#111113]" />
              </p>
            </div>
          </DraggableCard>

          {/* 5. AUDITED P&L BALANCE CARD WITH "See breakdown →" FOOTER (Modeled on Ref 2 Top-Left Emerald Card!) */}
          <DraggableCard
            id="c5-pnl-balance"
            offset={getOffset("c5-pnl-balance")}
            applyOffset={isXl}
            zIndex={getZ("c5-pnl-balance")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card overflow-hidden rounded-[22px] p-1.5 xl:w-[238px] xl:shrink-0"
          >
            <div className="rounded-[16px] bg-gradient-to-br from-[#0E7C5B] via-[#0B6B4E] to-[#064E3B] p-3.5 text-white">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-xs font-bold text-[#0E7C5B]">
                  $
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-[12px] font-semibold">
                    Net Operating Cash
                  </h2>
                  <p className="truncate text-[10px] text-white/75">
                    annual_pnl_2026.pdf
                  </p>
                </div>
              </div>
              <div className="mt-3.5 flex items-center gap-2">
                <span className="text-[20px] font-semibold tracking-[-0.02em] tabular-nums">
                  $148,920
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[9.5px] font-semibold text-[#0E7C5B]">
                  +14.2% ↑
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between px-3 py-2 text-[11px] font-medium text-[#374151]">
              <span>View P&amp;L breakdown</span>
              <span>→</span>
            </div>
          </DraggableCard>
        </div>

        {/* ======================== ROW 2 (5 Cards) ======================== */}
        <div className="contents xl:flex xl:items-start xl:justify-center xl:gap-3.5">
          {/* 6. COMPACT RECENT ACTIVITIES / INVOICE LEDGER TABLE (Modeled directly on Ref 2 Table!) */}
          <DraggableCard
            id="c6-ledger-table"
            offset={getOffset("c6-ledger-table")}
            applyOffset={isXl}
            zIndex={getZ("c6-ledger-table")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3.5 xl:w-[382px] xl:shrink-0"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#111113]">
                Extracted Invoices
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[9.5px] text-[#6B7280]">
                  🔍 Search
                </span>
                <span className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-0.5 text-[9.5px] font-medium text-[#374151]">
                  Filter ≡
                </span>
              </div>
            </div>

            <div className="mt-2.5 overflow-hidden rounded-[14px] border border-[#ECEEF1]">
              <div className="grid grid-cols-[16px_1.5fr_0.75fr_0.7fr_0.8fr] items-center gap-1.5 border-b border-[#ECEEF1] bg-[#F9FAFB] px-2.5 py-1.5 text-[9px] font-medium text-[#8A8F98]">
                <span className="h-3 w-3 rounded-[3px] border border-[#D1D5DB] bg-white" />
                <span>Activity</span>
                <span>Invoice</span>
                <span className="text-right">Amount</span>
                <span className="text-right">Status</span>
              </div>
              <div className="divide-y divide-[#F1F3F5] text-[10.5px]">
                {LEDGER_ROWS.map((row) => (
                  <div
                    key={row.orderId}
                    className={`grid grid-cols-[16px_1.5fr_0.75fr_0.7fr_0.8fr] items-center gap-1.5 px-2.5 py-2 ${
                      row.checked ? "bg-[#F7F9FC]" : "bg-white"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] text-[8px] ${
                        row.checked
                          ? "bg-[#111113] text-white"
                          : "border border-[#D1D5DB] bg-white"
                      }`}
                    >
                      {row.checked ? "✓" : ""}
                    </span>
                    <span className="flex items-center gap-1.5 truncate font-medium text-[#111113]">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[8.5px] font-bold ${row.badgeBg}`}
                      >
                        {row.badgeText}
                      </span>
                      <span className="truncate">{row.activity}</span>
                    </span>
                    <span className="truncate text-[9.5px] text-[#6B7280] tabular-nums">
                      {row.orderId}
                    </span>
                    <span className="text-right font-semibold text-[#111113] tabular-nums">
                      {row.price}
                    </span>
                    <span className="flex items-center justify-end gap-1 text-[9.5px] font-medium text-[#374151]">
                      <span className={`h-1.5 w-1.5 rounded-full ${row.dot}`} />
                      {row.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </DraggableCard>

          {/* 7. 2x2 MULTI-SOURCE WORKSPACE GRID (Modeled on Ref 2 "My Wallet" 2x2 Card!) */}
          <DraggableCard
            id="c7-sources-grid"
            offset={getOffset("c7-sources-grid")}
            applyOffset={isXl}
            zIndex={getZ("c7-sources-grid")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3.5 xl:w-[252px] xl:shrink-0"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[12.5px] font-semibold text-[#111113]">
                  Session Context
                </h2>
                <p className="text-[10px] text-[#7A7F89]">
                  4 live sources linked
                </p>
              </div>
              <span className="rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-[9.5px] font-medium text-[#111113]">
                + Add File
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {[
                {
                  tag: "CSV",
                  tagColor: "bg-[#DBEAFE] text-[#1D4ED8]",
                  name: "revenue.csv",
                  meta: "48.2k rows",
                  state: "Synced",
                  stateColor: "text-[#059669]",
                },
                {
                  tag: "CSV",
                  tagColor: "bg-[#DBEAFE] text-[#1D4ED8]",
                  name: "opex_q4.csv",
                  meta: "19.4k rows",
                  state: "Synced",
                  stateColor: "text-[#059669]",
                },
                {
                  tag: "PDF",
                  tagColor: "bg-[#FCE7F3] text-[#BE185D]",
                  name: "10k_filing.pdf",
                  meta: "86 pages",
                  state: "Indexed",
                  stateColor: "text-[#059669]",
                },
                {
                  tag: "URL",
                  tagColor: "bg-[#FEF3C7] text-[#B45309]",
                  name: "sec.gov/data",
                  meta: "4 tables",
                  state: "Live",
                  stateColor: "text-[#2563EB]",
                },
              ].map((src) => (
                <div
                  key={src.name}
                  className="rounded-xl bg-[#F7F8FA] p-2 ring-1 ring-[#ECEEF1]"
                >
                  <span
                    className={`inline-block rounded px-1.5 py-0.5 text-[8.5px] font-bold ${src.tagColor}`}
                  >
                    {src.tag}
                  </span>
                  <div className="mt-1 truncate text-[11px] font-semibold text-[#111113]">
                    {src.name}
                  </div>
                  <div className="flex items-center justify-between pt-0.5 text-[9px]">
                    <span className="text-[#7A7F89]">{src.meta}</span>
                    <span className={`font-semibold ${src.stateColor}`}>
                      {src.state}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </DraggableCard>

          {/* 8. AI AGENT CHAT COMPOSER CARD (Modeled on Twinkle Ref 1 Hero Chat Box!) */}
          <DraggableCard
            id="c8-ai-composer"
            offset={getOffset("c8-ai-composer")}
            applyOffset={isXl}
            zIndex={getZ("c8-ai-composer")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-sky-card rounded-[22px] p-3.5 xl:w-[252px] xl:shrink-0"
          >
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#0369A1]">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#0284C7] text-[8px] text-white">
                ✦
              </span>
              <span>{APP_NAME} Agent · Context Ready</span>
            </div>

            <div className="mt-2 rounded-2xl border border-[#E5EBF3] bg-white p-3 shadow-xs">
              <p className="text-[11.5px] leading-snug font-medium text-[#111113]">
                &ldquo;Compare Q3 vs Q4 burn and render an interactive variance
                chart&rdquo;
              </p>
              <div className="mt-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F3F4F6] font-medium text-[#111113]">
                    +
                  </span>
                  <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[9.5px] font-medium text-[#374151]">
                    2 CSVs
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full border border-[#E5E7EB] px-2.5 py-0.5 text-[9.5px] font-medium text-[#111113]">
                    Auto-UI
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111113] text-[10px] text-white">
                    ↑
                  </span>
                </div>
              </div>
            </div>
          </DraggableCard>

          {/* 9. MATH FORMULA UI COMPONENT (Kept!) */}
          <DraggableCard
            id="c9-math-formula"
            offset={getOffset("c9-math-formula")}
            applyOffset={isXl}
            zIndex={getZ("c9-math-formula")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3.5 xl:w-[254px] xl:shrink-0"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#E0F2FE] font-serif text-[13px] font-bold italic text-[#0369A1]">
                  fx
                </span>
                <h2 className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#111113]">
                  Math Formula UI
                </h2>
              </div>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[10px] font-medium text-[#5F636B]">
                notes.pdf
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-center rounded-[14px] border border-[#EBECEE] bg-[#F7F8FA] px-3 py-2.5 text-[#111113]">
              <div className="flex items-center gap-1.5 font-serif text-[14.5px] tracking-wide">
                <span className="italic">J</span>
                <span>(θ) = −</span>
                <span className="inline-flex flex-col items-center leading-none text-[10.5px]">
                  <span className="border-b border-[#111113]/75 px-1 pb-0.5">
                    1
                  </span>
                  <span className="pt-0.5 italic">N</span>
                </span>
                <span className="text-[19px] leading-none font-normal text-[#0284C7]">
                  ∑
                </span>
                <span className="italic">
                  y<sub className="text-[9.5px] not-italic">i</sub>
                </span>
                <span className="text-[12.5px]">log(</span>
                <span className="italic">
                  ŷ<sub className="text-[9.5px] not-italic">i</sub>
                </span>
                <span className="text-[12.5px]">)</span>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[10px]">
              <span className="font-medium text-[#6B7280]">
                Cross-entropy · p.12
              </span>
              <span className="rounded-full bg-[#111113] px-2.5 py-0.5 text-[9.5px] font-medium text-white">
                Solve steps
              </span>
            </div>
          </DraggableCard>

          {/* 10. EXTRACTED PDF BENCHMARKS LIST (Modeled on Twinkle Ref 1 Industry Benchmarks!) */}
          <DraggableCard
            id="c10-benchmarks"
            offset={getOffset("c10-benchmarks")}
            applyOffset={isXl}
            zIndex={getZ("c10-benchmarks")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3.5 xl:w-[202px] xl:shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#111113]">
                Report Insights
              </span>
              <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[9px] font-medium text-[#4B5563]">
                RAG
              </span>
            </div>

            <div className="mt-2.5 space-y-2">
              {[
                {
                  iconBg: "bg-[#DCFCE7] text-[#15803D]",
                  icon: "✦",
                  stat: "98.4%",
                  desc: "Citation grounding",
                },
                {
                  iconBg: "bg-[#EDE9FE] text-[#6D28D9]",
                  icon: "◈",
                  stat: "14 Tables",
                  desc: "Parsed from PDF",
                },
                {
                  iconBg: "bg-[#E0F2FE] text-[#0369A1]",
                  icon: "⚡",
                  stat: "3.4x",
                  desc: "Faster Q&A review",
                },
              ].map((b) => (
                <div key={b.stat} className="flex items-center gap-2.5">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${b.iconBg}`}
                  >
                    {b.icon}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[13px] font-semibold text-[#111113] tabular-nums">
                      {b.stat}
                    </div>
                    <div className="truncate text-[10px] text-[#7A7F89]">
                      {b.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </DraggableCard>
        </div>

        {/* ======================== ROW 3 (4 Cards) ======================== */}
        <div className="contents xl:flex xl:items-start xl:justify-center xl:gap-3.5">
          {/* 11. PDF → INTERACTIVE STUDY QUIZ CARD (Modeled on Twinkle Ref 1 Quiz Card!) */}
          <DraggableCard
            id="c11-quiz-card"
            offset={getOffset("c11-quiz-card")}
            applyOffset={isXl}
            zIndex={getZ("c11-quiz-card")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-stone-card rounded-[22px] p-3.5 xl:w-[292px] xl:shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-[#DBEAFE] px-2.5 py-0.5 text-[9.5px] font-semibold text-[#1D4ED8]">
                Interactive Quiz UI
              </span>
              <span className="text-[9.5px] text-[#7A7F89]">paper.pdf · p.7</span>
            </div>
            <p className="mt-2 text-[11.5px] leading-snug font-semibold text-[#111113]">
              Which attention method shrinks KV-cache memory in LLMs?
            </p>
            <div className="mt-2 space-y-1.5 text-[10.5px]">
              <div className="flex items-center justify-between rounded-xl border border-[#34D399] bg-[#E8F8EE] px-2.5 py-1.5 font-medium text-[#065F46]">
                <span>✓ Grouped-Query Attention</span>
                <span className="text-[9px] font-semibold">Correct</span>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[#6B7280]">
                ○ Standard Multi-Head
              </div>
            </div>
          </DraggableCard>

          {/* 12. MINT DATASET CARD (Twinkle "Nike Air Experience" card pattern) */}
          <DraggableCard
            id="c12-mint-dataset"
            offset={getOffset("c12-mint-dataset")}
            applyOffset={isXl}
            zIndex={getZ("c12-mint-dataset")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="overflow-hidden rounded-[22px] border border-[#A9EBCF] bg-[#C6F4DF] shadow-[0_2px_6px_rgba(17,17,19,0.05),0_12px_28px_-8px_rgba(17,17,19,0.1)] xl:w-[262px] xl:shrink-0"
          >
            <div className="m-1.5 rounded-[17px] bg-white p-2.5">
              <div className="flex items-center gap-2.5">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#F3F4F6]">
                  <div className="grid aspect-[1/1] w-full place-items-center bg-linear-to-br from-violet-50 to-purple-100 text-violet-600"><Files aria-hidden="true" className="h-1/2 w-1/2" strokeWidth={1.4} /></div>
                </div>
                <div className="min-w-0">
                  <div className="text-[9px] font-medium text-[#6B7280]">
                    ★ Verified dataset
                  </div>
                  <div className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-[#111113]">
                    customers_2026.csv
                  </div>
                  <div className="text-[9.5px] text-[#8A8F98]">
                    42 columns · 18 MB
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between">
                <div className="flex -space-x-1.5">
                  {[
                    { i: "SJ", c: "bg-[#DBEAFE] text-[#1D4ED8]" },
                    { i: "MR", c: "bg-[#FCE7F3] text-[#BE185D]" },
                    { i: "AL", c: "bg-[#E8F8EE] text-[#047857]" },
                  ].map((a) => (
                    <span
                      key={a.i}
                      className={`flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[8.5px] font-semibold ${a.c}`}
                    >
                      {a.i}
                    </span>
                  ))}
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#111113] text-[8.5px] font-semibold text-white">
                    +3
                  </span>
                </div>
                <span className="rounded-full bg-[#111113] px-3 py-1 text-[10px] font-medium text-white">
                  + Share
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 px-4 pt-1.5 pb-3">
              <div>
                <div className="text-[17px] font-medium tracking-[-0.02em] text-[#111113] tabular-nums">
                  1.5 Million
                </div>
                <div className="text-[9.5px] text-[#2F5E4B]">Rows analyzed</div>
              </div>
              <div>
                <div className="text-[17px] font-medium tracking-[-0.02em] text-[#111113] tabular-nums">
                  137
                </div>
                <div className="text-[9.5px] text-[#2F5E4B]">
                  Charts generated
                </div>
              </div>
            </div>
          </DraggableCard>

          {/* 13. ARTICLE DIGEST CARD (Twinkle "Latest from our blog" card pattern) */}
          <DraggableCard
            id="c13-article-digest"
            offset={getOffset("c13-article-digest")}
            applyOffset={isXl}
            zIndex={getZ("c13-article-digest")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-2.5 xl:w-[232px] xl:shrink-0"
          >
            <div className="relative overflow-hidden rounded-[15px] bg-[#F3F4F6]">
              <div className="grid aspect-[21/9] w-full place-items-center bg-linear-to-br from-teal-50 to-sky-100 text-teal-600"><Globe2 aria-hidden="true" className="h-1/2 w-1/2" strokeWidth={1.4} /></div>
              <span className="absolute top-2 left-2 rounded-full bg-white/95 px-2 py-0.5 text-[9px] font-medium text-[#111113] shadow-2xs">
                URL → Digest
              </span>
            </div>
            <div className="px-1 pt-2">
              <div className="flex items-center gap-2 text-[9px] text-[#8A8F98]">
                <span>DEC 09, 2026</span>
                <span className="h-0.5 w-0.5 rounded-full bg-[#C4C7CC]" />
                <span>6 MIN READ</span>
              </div>
              <p className="mt-1 text-[12px] leading-snug font-medium tracking-[-0.01em] text-[#111113]">
                Rate cuts &amp; SaaS valuations
              </p>
              <div className="mt-2 flex items-center justify-between border-t border-[#F0F1F3] pt-1.5 text-[10px] font-medium text-[#374151]">
                <span>Read summary</span>
                <span>↗</span>
              </div>
            </div>
          </DraggableCard>

          {/* 14. ANSWER WITH CITATIONS CARD (grounded RAG answer) */}
          <DraggableCard
            id="c14-cited-answer"
            offset={getOffset("c14-cited-answer")}
            applyOffset={isXl}
            zIndex={getZ("c14-cited-answer")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[22px] p-3.5 xl:w-[276px] xl:shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#6B7280]">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#111113] text-[8px] text-white">
                  ✦
                </span>
                Answer · 3 sources
              </span>
              <span className="rounded-full bg-[#E8F8EE] px-2 py-0.5 text-[9px] font-semibold text-[#047857]">
                Grounded
              </span>
            </div>
            <p className="mt-2 text-[11.5px] leading-[1.55] text-[#111113]">
              Gross margin rose to{" "}
              <span className="font-semibold">78.4%</span>
              <sup className="ml-0.5 text-[8px] font-semibold text-[#0284C7]">
                1
              </sup>
              , driven by lower cloud costs
              <sup className="ml-0.5 text-[8px] font-semibold text-[#0284C7]">
                2
              </sup>{" "}
              and enterprise mix.
              <sup className="ml-0.5 text-[8px] font-semibold text-[#0284C7]">
                3
              </sup>
            </p>
            <div className="mt-2.5 space-y-1">
              {[
                { n: "1", src: "annual_report.pdf", ref: "p.14" },
                { n: "2", src: "opex_q4.csv", ref: "row 2,104" },
                { n: "3", src: "sec.gov/10-k", ref: "§ 7" },
              ].map((s) => (
                <div
                  key={s.n}
                  className="flex items-center justify-between rounded-lg bg-[#F7F8FA] px-2 py-1 text-[10px]"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium text-[#111113]">
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#E0F2FE] text-[8.5px] font-semibold text-[#0369A1]">
                      {s.n}
                    </span>
                    <span className="truncate">{s.src}</span>
                  </span>
                  <span className="shrink-0 text-[9.5px] text-[#8A8F98]">
                    {s.ref}
                  </span>
                </div>
              ))}
            </div>
          </DraggableCard>
        </div>

        {/* ======================== ROW 4 (3 Small Cards) ======================== */}
        <div className="contents xl:flex xl:items-start xl:justify-center xl:gap-3.5">
          {/* 15. SMALL FILE DROP ZONE */}
          <DraggableCard
            id="c15-drop-zone"
            offset={getOffset("c15-drop-zone")}
            applyOffset={isXl}
            zIndex={getZ("c15-drop-zone")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[20px] p-2 xl:w-[190px] xl:shrink-0"
          >
            <div className="flex items-center gap-2.5 rounded-[14px] border border-dashed border-[#BFDDF7] bg-[#F5FAFF] px-3 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[14px] font-medium text-[#0284C7] shadow-2xs">
                +
              </span>
              <div className="min-w-0 leading-tight">
                <div className="text-[11.5px] font-semibold text-[#111113]">
                  Drop files here
                </div>
                <div className="text-[9.5px] text-[#7A7F89]">
                  PDF, CSV, XLSX, URL
                </div>
              </div>
            </div>
          </DraggableCard>

          {/* 16. SMALL PARSING PROGRESS */}
          <DraggableCard
            id="c16-parsing"
            offset={getOffset("c16-parsing")}
            applyOffset={isXl}
            zIndex={getZ("c16-parsing")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[20px] px-3.5 py-3 xl:w-[212px] xl:shrink-0"
          >
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="truncate font-medium text-[#111113]">
                Parsing 10k_filing.pdf
              </span>
              <span className="shrink-0 font-semibold text-[#111113] tabular-nums">
                72%
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF0F3]">
              <div className="h-full w-[72%] rounded-full bg-[#38A3F1]" />
            </div>
            <div className="mt-1.5 text-[9.5px] text-[#8A8F98]">
              62 of 86 pages · 9 tables found
            </div>
          </DraggableCard>

          {/* 17. SMALL EXPORT OPTIONS */}
          <DraggableCard
            id="c17-export"
            offset={getOffset("c17-export")}
            applyOffset={isXl}
            zIndex={getZ("c17-export")}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            className="tw-white-card rounded-[20px] px-3.5 py-3 xl:w-[196px] xl:shrink-0"
          >
            <div className="text-[10px] font-medium text-[#6B7280]">
              Export this view
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="rounded-full bg-[#111113] px-2.5 py-1 text-[10px] font-medium text-white">
                PDF
              </span>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[10px] font-medium text-[#374151]">
                PNG
              </span>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[10px] font-medium text-[#374151]">
                CSV
              </span>
              <span className="rounded-full bg-[#E8F8EE] px-2 py-1 text-[10px] font-medium text-[#047857]">
                Link
              </span>
            </div>
          </DraggableCard>
        </div>
      </section>
    </div>
  );
}
