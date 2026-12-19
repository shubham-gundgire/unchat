"use client";

import React, { createContext, useContext } from "react";
import {
  type ResolvedDesignSystem,
  type ResolvedEntity,
  FALLBACK_DESIGN_SYSTEM,
  resolveDesignSystem,
} from "./design-system";

// ============================================================================
// Scoped design-system context (one per rendered message)
// ============================================================================

export const DesignSystemContext = createContext<ResolvedDesignSystem>(
  resolveDesignSystem(FALLBACK_DESIGN_SYSTEM)
);

/** Sends a follow-up prompt into the chat (buttons, chips, polls, pickers). */
export const FollowUpContext = createContext<((prompt: string, say?: string) => void) | undefined>(
  undefined
);

export const NestedStackContext = createContext<boolean>(false);

/**
 * True where an interface is drawn only to be looked at (a thumbnail): nothing in
 * it runs by itself. Clocks do not tick, keys are not heard, popups do not open,
 * so a preview never changes state or calls a service.
 */
export const PreviewContext = createContext<boolean>(false);
export function usePreview() {
  return useContext(PreviewContext);
}

/**
 * The surface a component sits on. Components read it to pick readable text
 * and border colours, so a Text inside a brand-coloured Card flips on its own.
 */
export interface SurfaceInfo {
  fg: string;
  muted: string;
  border: string;
  onColor: boolean;
}
export const SurfaceContext = createContext<SurfaceInfo | null>(null);

export function useDS() {
  return useContext(DesignSystemContext);
}

export function useFollowUp() {
  return useContext(FollowUpContext);
}

export function useSurface(): SurfaceInfo {
  const ds = useDS();
  const s = useContext(SurfaceContext);
  return (
    s || {
      fg: ds.colors.surfaceContent,
      muted: ds.colors.baseNeutralContent2,
      border: ds.colors.borderDefault,
      onColor: false,
    }
  );
}

// ============================================================================
// Token helpers — every component styles itself through these
// ============================================================================

export function displayStyle(
  ds: ResolvedDesignSystem,
  size?: string
): React.CSSProperties {
  return {
    fontFamily: ds.fonts.display,
    fontWeight: 900,
    fontStyle: ds.displayItalic ? "italic" : "normal",
    ...(ds.displayUppercase ? { textTransform: "uppercase" as const } : {}),
    ...(size ? { fontSize: size } : {}),
  };
}

export function tierColor(ds: ResolvedDesignSystem, tier?: string | null): string {
  if (tier === "secondary") return ds.colors.brandSecondary;
  if (tier === "neutral") return ds.colors.surfaceHigh;
  return ds.colors.brandPrimary;
}

export type Tone =
  | "default"
  | "brand"
  | "brand2"
  | "success"
  | "error"
  | "warning"
  | "info"
  | "neutral";

export function toneColor(ds: ResolvedDesignSystem, tone?: string | null): string {
  switch (tone) {
    case "brand":
      return ds.colors.brandPrimary;
    case "brand2":
      return ds.colors.brandSecondary;
    case "success":
      return ds.colors.statusSuccess;
    case "error":
      return ds.colors.statusError;
    case "warning":
      return ds.colors.statusWarning;
    case "info":
      return ds.colors.statusInfo;
    case "neutral":
      return ds.colors.baseNeutral;
    default:
      return ds.colors.surfaceContent;
  }
}

export function toneSoft(ds: ResolvedDesignSystem, tone?: string | null): string {
  switch (tone) {
    case "brand":
      return ds.colors.overlayPrimary;
    case "brand2":
      return ds.colors.overlaySecondary;
    case "success":
      return ds.colors.overlaySuccess;
    case "error":
      return ds.colors.overlayError;
    default:
      return ds.colors.surfaceOverlay;
  }
}

/**
 * Two entities side by side need colours that can be told apart. When both
 * resolve to near-identical colours (two red clubs), the second falls back to
 * a neutral so comparison bars stay readable.
 */
export function pairColors(
  ds: ResolvedDesignSystem,
  a: ResolvedEntity | null,
  b: ResolvedEntity | null
): [string, string] {
  const first = a ? a.bg : ds.colors.brandPrimary;
  let second = b ? b.bg : ds.colors.baseWhiteFocus;
  if (colorDistance(first, second) < 90) second = ds.colors.baseWhiteFocus;
  return [legibleOn(ds, first), legibleOn(ds, second)];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(x: [number, number, number], y: [number, number, number]): number {
  const a = relLuminance(x);
  const b = relLuminance(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * An entity colour used as a mark (a bar, a line, an underline) must stand
 * out from the card it sits on. A navy club on a dark canvas, or a pale club
 * on a light one, is shifted toward the content colour until it reaches the
 * 3:1 contrast that graphical marks need. Colours that already pass are
 * returned untouched, so brand colours stay exact wherever they are legible.
 */
export function legibleOn(ds: ResolvedDesignSystem, color: string, surface?: string): string {
  const c = rgbOf(color);
  const bg = rgbOf(surface || ds.colors.surfaceElevated);
  const ink = rgbOf(ds.colors.surfaceContent);
  if (!c || !bg || !ink) return color;
  let out = c;
  for (let step = 1; step <= 8 && contrast(out, bg) < 3; step++) {
    const t = step / 10;
    out = [0, 1, 2].map((i) => Math.round(c[i] + (ink[i] - c[i]) * t)) as [number, number, number];
  }
  return out === c ? color : `rgb(${out[0]} ${out[1]} ${out[2]})`;
}

function rgbOf(css: string): [number, number, number] | null {
  const m = css.match(/(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const h = css.trim().match(/^#([0-9a-f]{6})$/i);
  if (h) {
    const n = parseInt(h[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return null;
}

function colorDistance(a: string, b: string): number {
  const x = rgbOf(a);
  const y = rgbOf(b);
  if (!x || !y) return 999;
  return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2);
}

/** Parses "58%", "2.1", "1,204" and plain numbers to a number (0 on failure). */
export function toNumber(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isNaN(n) ? 0 : n;
}

/** Decorative texture layer; renders nothing when the design system has none. */
export function Texture({
  url,
  opacity = 0.1,
  mask,
}: {
  url: string | null;
  opacity?: number;
  mask?: string;
}) {
  if (!url) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
      style={{
        backgroundImage: `url('${url}')`,
        opacity,
        ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}),
      }}
    />
  );
}

/** Entity logo with a lettered fallback so a missing asset never leaves a hole. */
export function EntityLogo({
  entity,
  label,
  size,
}: {
  entity: ResolvedEntity | null;
  label?: string;
  size: number;
}) {
  const ds = useDS();
  if (entity?.logo) {
    return (
      <img
        src={entity.logo}
        alt={entity.name}
        className="shrink-0 object-contain"
        style={{ width: size, height: size }}
      />
    );
  }
  const text = (entity?.short || label || "?").slice(0, 3).toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: ds.radius.circle,
        backgroundColor: entity ? entity.bg : ds.colors.surfaceHigh,
        color: entity ? entity.text : ds.colors.surfaceContent,
        fontFamily: ds.fonts.sans,
        fontWeight: 700,
        fontSize: Math.max(9, Math.round(size * 0.34)),
      }}
    >
      {text}
    </span>
  );
}
