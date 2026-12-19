"use client";

/**
 * What every kit component shares: the semantic colour variables a design
 * system fills in (see openui-kits.tsx), a hook for the drawn width, and a
 * label that typesets mathematics when the text is mathematics.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
// Chemistry: \ce{2H2 + O2 -> 2H2O} and \pu{1.2 mol/L}. Registers itself on katex.
import "katex/contrib/mhchem";

export const K = {
  ink: "var(--k-ink, currentColor)",
  muted: "var(--k-ink-muted, color-mix(in srgb, currentColor 60%, transparent))",
  onInk: "var(--k-on-ink, #fff)",
  surface: "var(--k-surface, #fff)",
  alt: "var(--k-surface-alt, rgb(0 0 0 / 0.05))",
  line: "var(--k-line, rgb(0 0 0 / 0.14))",
  accent: "var(--k-accent, currentColor)",
  radius: "var(--k-radius, 8px)",
  display: "var(--k-font-display, inherit)",
};

/** The width an element is drawn at, so a drawing can be made for the real pixels. */
export function useWidth<T extends HTMLElement>(fallback = 480): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth((old) => (Math.abs(old - w) > 1 ? w : old));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const MATHY = /\\|[_^{}]|\d\s*[a-zA-Z]\b|^[a-zA-Z]$|^[a-zA-Z]\s*=|[=<>≤≥±√π∞]/;

export function texToHtml(tex: string, display = false): string | null {
  try {
    return katex.renderToString(String(tex || ""), { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "html" });
  } catch {
    return null;
  }
}

const FN_NAMES = /^(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log|exp|max|min|lim|det|gcd|arcsin|arccos|arctan)$/;

/** A label written without LaTeX ("cos(x) = slope of sin") made ready for typesetting: words stay words. */
function labelTex(text: string): string {
  if (text.includes("\\")) return text;
  return text
    .replace(/[A-Za-z]{2,}/g, (w) => (FN_NAMES.test(w) ? `\\${w} ` : w === "pi" ? "\\pi " : `\\text{${w}}`))
    .replace(/\}\s+\\text\{/g, " ")
    .replace(/\*/g, "\\cdot ");
}

/**
 * A short label. Text that reads as mathematics ("r = 3", "x^2", "\\theta")
 * is typeset; plain words are left as words.
 */
export function MathLabel({ text, style, className }: { text: string; style?: React.CSSProperties; className?: string }) {
  const html = useMemo(() => (MATHY.test(text) ? texToHtml(labelTex(text)) : null), [text]);
  if (html) return <span className={className} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <span className={className} style={style}>
      {text}
    </span>
  );
}

/** "Nice" tick positions (steps of 1, 2 or 5 times a power of ten) covering [min, max]. */
export function niceTicks(min: number, max: number, target: number): number[] {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const raw = span / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out.slice(0, 60);
}

export function tickText(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(0).replace("e+", "e");
  return String(Number(v.toPrecision(6)));
}
