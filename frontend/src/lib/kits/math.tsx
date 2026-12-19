"use client";

/**
 * Mathematics you can see: Plot draws functions, Figure draws geometry.
 *
 * Both take a description, never pixels. The model says "y = a·x² between −5
 * and 5" or "a circle of radius 3 at the origin with its radius marked", and
 * the component works out the scale, the ticks, where labels can sit and what
 * to do at a pole. Curves are compiled by lib/mathexpr.ts, so nothing the
 * model writes is ever executed as code.
 */
import React, { useId, useMemo, useState } from "react";
import { z } from "zod/v4";
import { defineComponent } from "@openuidev/react-lang";
import { useDS } from "../openui-context";
import { cleanClasses } from "../openui-canvas";
import { compile, tidy } from "../mathexpr";
import { K, MathLabel, niceTicks, tickText, useWidth } from "./shared";

const pair = z.array(z.number());

// Series colours: the accent first, then ink, then mixes that stay apart on any surface.
const SERIES = [K.accent, K.ink, `color-mix(in srgb, ${K.accent} 45%, ${K.ink})`, K.muted];

// ============================================================================
// Plot
// ============================================================================

const curveSchema = z.object({
  fn: z.string(),
  label: z.string().optional(),
  dashed: z.boolean().optional(),
  fill: pair.optional(),
});
const pointSchema = z.object({ x: z.number(), y: z.number(), label: z.string().optional() });
const sliderSchema = z.object({
  name: z.string(),
  min: z.number(),
  max: z.number(),
  value: z.number().optional(),
  step: z.number().optional(),
  label: z.string().optional(),
});

type Curve = z.infer<typeof curveSchema>;

/** An expression as typed ("sin(x) + 2*pi") written the way it is printed. */
function fnToTex(fn: string): string {
  return String(fn)
    .replace(/\b(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log|exp|min|max)\b/g, "\\$1 ")
    .replace(/\b(asin|acos|atan)\b/g, (m) => `\\arc${m.slice(1)} `)
    .replace(/\bsqrt\(([^()]*)\)/g, "\\sqrt{$1}")
    .replace(/\bpi\b/g, "\\pi ")
    .replace(/\^\(([^()]*)\)/g, "^{$1}")
    .replace(/\*/g, "\\cdot ");
}

function sample(fn: (x: number) => number, x0: number, x1: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    out.push([x, fn(x)]);
  }
  return out;
}

/** A y-range that shows the shape of the curves and is not blown up by a pole. */
function autoRange(values: number[]): [number, number] {
  const v = values.filter((y) => Number.isFinite(y)).sort((a, b) => a - b);
  if (v.length === 0) return [-1, 1];
  const q = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))];
  let lo = q(0);
  let hi = q(1);
  const mid = q(0.5);
  const spread = q(0.9) - q(0.1) || Math.abs(mid) || 1;
  // Values far outside the bulk (near an asymptote) do not set the scale.
  if (hi - mid > spread * 6) hi = q(0.95);
  if (mid - lo > spread * 6) lo = q(0.05);
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.1;
  lo -= pad;
  hi += pad;
  // Keep the x-axis in view when it is close.
  if (lo > 0 && lo < (hi - lo) * 0.6) lo = 0;
  if (hi < 0 && -hi < (hi - lo) * 0.6) hi = 0;
  return [lo, hi];
}

export const Plot = defineComponent({
  name: "Plot",
  description:
    'A graph of one or more functions of x, drawn to scale with axes, grid and tick labels; the person can move over it to read values. curves is a list of {fn, label?, dashed?, fill?}: fn is an expression in x written as plain text, e.g. "x^2 - 4", "sin(x)", "2x + 1", "e^(-x^2)", "1/x", "sqrt(x)", "|x|", "a*x^2 + b" (functions: sin cos tan asin acos atan sqrt cbrt abs ln log exp floor ceil min max; constants pi, e); fill: [from, to] shades the area between the curve and the x-axis over that interval (an integral). x is [min, max] (default [-10, 10]); y is [min, max] and is chosen automatically when omitted. points marks {x, y, label?} (roots, a vertex, an intersection). sliders is a list of {name, min, max, value?, step?}: each name used in a curve becomes a slider under the graph, and the curve redraws as the person drags it, with no request. Use sliders whenever seeing a parameter change is the lesson.',
  props: z.object({
    curves: z.array(curveSchema),
    x: pair.optional(),
    y: pair.optional(),
    points: z.array(pointSchema).optional(),
    sliders: z.array(sliderSchema).optional(),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [ref, width] = useWidth<HTMLDivElement>(480);
    const sliders = useMemo(() => (props.sliders || []).filter((s) => s && s.name && Number.isFinite(s.min) && Number.isFinite(s.max) && s.max > s.min).slice(0, 4), [props.sliders]);
    const [moved, setMoved] = useState<Record<string, number>>({});
    const [hoverX, setHoverX] = useState<number | null>(null);
    const clipId = `plot-clip-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

    const scope = useMemo(() => {
      const s: Record<string, number> = {};
      for (const sl of sliders) s[sl.name] = moved[sl.name] ?? sl.value ?? (sl.min + sl.max) / 2;
      return s;
    }, [sliders, moved]);

    const curves = useMemo(
      () =>
        (props.curves || [])
          .filter((c): c is Curve => Boolean(c && typeof c.fn === "string" && c.fn.trim()))
          .slice(0, 6)
          .map((c) => ({ ...c, compiled: compile(c.fn) })),
      [props.curves]
    );

    const H = Math.round(Math.min(380, Math.max(220, width * 0.62)));
    const M = { l: 8, r: 8, t: 8, b: 8 };
    const x0 = Number.isFinite(props.x?.[0]) ? props.x![0] : -10;
    const x1 = Number.isFinite(props.x?.[1]) && props.x![1] > x0 ? props.x![1] : x0 + 20;

    const drawn = useMemo(() => {
      const n = Math.max(120, Math.min(900, Math.round(width)));
      const series = curves.map((c) => {
        if (!c.compiled) return [] as [number, number][];
        const local = { ...scope };
        return sample((x) => {
          local.x = x;
          return c.compiled!.evaluate(local);
        }, x0, x1, n);
      });
      let yr: [number, number];
      if (Number.isFinite(props.y?.[0]) && Number.isFinite(props.y?.[1]) && props.y![1] > props.y![0]) yr = [props.y![0], props.y![1]];
      else yr = autoRange([...series.flat().map((p) => p[1]), ...(props.points || []).map((p) => p?.y).filter((v) => Number.isFinite(v))]);
      return { series, yr };
    }, [curves, scope, x0, x1, width, props.y, props.points]);

    const [y0, y1] = drawn.yr;
    // The card can be measured while it is still opening (a few pixels wide): the plot area never goes negative.
    const pw = Math.max(1, width - M.l - M.r);
    const ph = Math.max(1, H - M.t - M.b);
    const sx = (x: number) => M.l + ((x - x0) / (x1 - x0)) * pw;
    const sy = (y: number) => M.t + (1 - (y - y0) / (y1 - y0)) * ph;
    const axisY = Math.min(M.t + ph, Math.max(M.t, sy(0)));
    const axisX = Math.min(M.l + pw, Math.max(M.l, sx(0)));
    const xt = niceTicks(x0, x1, Math.max(4, Math.round(pw / 64)));
    const yt = niceTicks(y0, y1, Math.max(3, Math.round(ph / 48)));

    const paths = drawn.series.map((pts) => {
      let d = "";
      let pen = false;
      let prev: number | null = null;
      for (const [x, y] of pts) {
        // Off the graph by more than its height, or a jump across it: lift the pen (a pole, not a line).
        const ok = Number.isFinite(y) && y > y0 - (y1 - y0) * 2 && y < y1 + (y1 - y0) * 2;
        const jump = prev !== null && ok && Math.abs(y - prev) > (y1 - y0) * 1.5;
        if (!ok || jump) pen = false;
        if (ok) {
          d += `${pen ? "L" : "M"}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`;
          pen = true;
          prev = y;
        } else prev = null;
      }
      return d;
    });

    const fills = curves.map((c, i) => {
      if (!c.compiled || !Array.isArray(c.fill) || c.fill.length < 2) return "";
      const a = Math.max(x0, Math.min(c.fill[0], c.fill[1]));
      const b = Math.min(x1, Math.max(c.fill[0], c.fill[1]));
      if (!(b > a)) return "";
      const local = { ...scope };
      const pts = sample((x) => {
        local.x = x;
        return c.compiled!.evaluate(local);
      }, a, b, 80).filter((p) => Number.isFinite(p[1]));
      if (pts.length < 2) return "";
      const clamp = (y: number) => Math.min(y1, Math.max(y0, y));
      return `M${sx(a).toFixed(1)} ${sy(clamp(0)).toFixed(1)}${pts.map(([x, y]) => `L${sx(x).toFixed(1)} ${sy(clamp(y)).toFixed(1)}`).join("")}L${sx(b).toFixed(1)} ${sy(clamp(0)).toFixed(1)}Z`;
    });

    const cls = cleanClasses(props.cls, ds) || "w-full";
    const readAt = (x: number) =>
      curves.map((c) => {
        if (!c.compiled) return NaN;
        return c.compiled.evaluate({ ...scope, x });
      });
    const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const box = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - box.left;
      if (px < M.l || px > M.l + pw) return setHoverX(null);
      setHoverX(x0 + ((px - M.l) / pw) * (x1 - x0));
    };
    const hoverVals = hoverX === null ? [] : readAt(hoverX);
    const bad = curves.filter((c) => !c.compiled);

    return (
      <div className={`flex min-w-0 flex-col gap-2 ${cls}`} style={{ color: K.ink }}>
        {curves.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1" style={{ fontSize: 12 }}>
            {curves.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                <svg width="18" height="8" aria-hidden>
                  <line x1="0" y1="4" x2="18" y2="4" stroke={SERIES[i % SERIES.length]} strokeWidth="2.5" strokeDasharray={c.dashed ? "4 3" : undefined} strokeLinecap="round" />
                </svg>
                <MathLabel text={c.label || `y = ${fnToTex(c.fn)}`} />
              </span>
            ))}
          </div>
        ) : null}
        <div ref={ref} className="relative w-full overflow-hidden" style={{ height: H, borderRadius: K.radius, background: K.surface, border: `1px solid ${K.line}` }}>
          <svg width={width} height={H} role="img" aria-label={`Graph of ${curves.map((c) => c.fn).join(", ")}`} onPointerMove={onMove} onPointerLeave={() => setHoverX(null)} style={{ display: "block", touchAction: "pan-y" }}>
            {xt.map((v) => (
              <line key={`gx${v}`} x1={sx(v)} x2={sx(v)} y1={M.t} y2={M.t + ph} style={{ stroke: K.line }} strokeWidth="1" />
            ))}
            {yt.map((v) => (
              <line key={`gy${v}`} y1={sy(v)} y2={sy(v)} x1={M.l} x2={M.l + pw} style={{ stroke: K.line }} strokeWidth="1" />
            ))}
            <line x1={M.l} x2={M.l + pw} y1={axisY} y2={axisY} style={{ stroke: K.ink }} strokeWidth="1.5" />
            <line y1={M.t} y2={M.t + ph} x1={axisX} x2={axisX} style={{ stroke: K.ink }} strokeWidth="1.5" />
            {xt.filter((v) => v !== 0 && sx(v) > M.l + 14 && sx(v) < M.l + pw - 14).map((v) => (
              <text key={`tx${v}`} x={sx(v)} y={axisY > M.t + ph - 18 ? axisY - 6 : axisY + 14} textAnchor="middle" style={{ fontSize: 10.5, fill: K.muted, paintOrder: "stroke", stroke: K.surface, strokeWidth: 3 }}>
                {tickText(v)}
              </text>
            ))}
            {yt.filter((v) => v !== 0 && sy(v) > M.t + 10 && sy(v) < M.t + ph - 10).map((v) => (
              <text key={`ty${v}`} x={axisX < M.l + 30 ? axisX + 6 : axisX - 6} y={sy(v) + 3.5} textAnchor={axisX < M.l + 30 ? "start" : "end"} style={{ fontSize: 10.5, fill: K.muted, paintOrder: "stroke", stroke: K.surface, strokeWidth: 3 }}>
                {tickText(v)}
              </text>
            ))}
            <clipPath id={clipId}>
              <rect x={M.l} y={M.t} width={pw} height={ph} />
            </clipPath>
            <g clipPath={`url(#${clipId})`}>
              {fills.map((d, i) => (d ? <path key={`f${i}`} d={d} style={{ fill: SERIES[i % SERIES.length] }} opacity="0.16" /> : null))}
              {paths.map((d, i) => (
                <path key={`c${i}`} d={d} fill="none" style={{ stroke: SERIES[i % SERIES.length] }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={curves[i].dashed ? "6 5" : undefined} />
              ))}
            </g>
            {(props.points || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 12).map((p, i) => (
              <circle key={`p${i}`} cx={sx(p.x)} cy={sy(p.y)} r="4.5" style={{ fill: K.surface, stroke: K.ink }} strokeWidth="2" />
            ))}
            {hoverX !== null ? (
              <g pointerEvents="none">
                <line x1={sx(hoverX)} x2={sx(hoverX)} y1={M.t} y2={M.t + ph} style={{ stroke: K.ink }} strokeWidth="1" strokeDasharray="3 3" opacity="0.5" />
                {hoverVals.map((v, i) => (Number.isFinite(v) && v >= y0 && v <= y1 ? <circle key={i} cx={sx(hoverX)} cy={sy(v)} r="4" style={{ fill: SERIES[i % SERIES.length], stroke: K.surface }} strokeWidth="2" /> : null))}
              </g>
            ) : null}
          </svg>
          {(props.points || []).filter((p) => p && p.label && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 12).map((p, i) => (
            <MathLabel
              key={`pl${i}`}
              text={p.label!}
              className="pointer-events-none absolute whitespace-nowrap"
              style={{ left: Math.min(width - 8, sx(p.x) + 8), top: sy(p.y) - 22, fontSize: 12, fontWeight: 600, color: K.ink, background: K.surface, borderRadius: 4, padding: "0 3px", transform: sx(p.x) > width * 0.75 ? "translateX(calc(-100% - 16px))" : undefined }}
            />
          ))}
          {props.xLabel ? <MathLabel text={props.xLabel} className="pointer-events-none absolute" style={{ right: 10, top: Math.min(H - 22, axisY + 4) + (axisY > H - 40 ? -26 : 12), fontSize: 11, color: K.muted }} /> : null}
          {props.yLabel ? <MathLabel text={props.yLabel} className="pointer-events-none absolute" style={{ left: Math.min(width - 60, axisX + 8), top: 8, fontSize: 11, color: K.muted }} /> : null}
          {hoverX !== null ? (
            <div className="pointer-events-none absolute flex flex-col gap-0.5 whitespace-nowrap" style={{ left: sx(hoverX) > width * 0.6 ? undefined : sx(hoverX) + 10, right: sx(hoverX) > width * 0.6 ? width - sx(hoverX) + 10 : undefined, top: 10, background: K.ink, color: K.onInk, borderRadius: 8, padding: "6px 9px", fontSize: 11.5, fontVariantNumeric: "tabular-nums" }}>
              <span style={{ opacity: 0.7 }}>x = {tidy(hoverX, 2)}</span>
              {hoverVals.map((v, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  <span style={{ width: 8, height: 8, borderRadius: 8, background: SERIES[i % SERIES.length], outline: `1.5px solid ${K.onInk}` }} />
                  {Number.isFinite(v) ? tidy(v, 3) : "undefined"}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        {sliders.length > 0 ? (
          <div className="grid gap-x-5 gap-y-2" style={{ gridTemplateColumns: sliders.length > 1 && width > 380 ? "1fr 1fr" : "1fr" }}>
            {sliders.map((s) => {
              const v = scope[s.name];
              const step = s.step && s.step > 0 ? s.step : (s.max - s.min) / 100;
              return (
                <label key={s.name} className="flex min-w-0 items-center gap-3" style={{ fontSize: 12.5 }}>
                  <span className="shrink-0" style={{ minWidth: 68, fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                    <MathLabel text={`${s.label || s.name} = ${tidy(v, 2)}`} />
                  </span>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={step}
                    value={v}
                    onChange={(e) => setMoved((m) => ({ ...m, [s.name]: Number(e.target.value) }))}
                    className="h-1.5 min-w-0 flex-1 cursor-pointer"
                    style={{ accentColor: K.accent }}
                    aria-label={s.label || s.name}
                  />
                </label>
              );
            })}
          </div>
        ) : null}
        {bad.length > 0 ? (
          <span style={{ fontSize: 11.5, color: K.muted }}>Could not read: {bad.map((c) => c.fn).join(", ")}</span>
        ) : null}
      </div>
    );
  },
});

// ============================================================================
// Figure
// ============================================================================

const shapeSchema = z.object({
  t: z.enum(["point", "segment", "line", "ray", "vector", "circle", "ellipse", "arc", "polygon", "angle", "label", "curve"]),
  at: pair.optional(),
  from: pair.optional(),
  to: pair.optional(),
  pts: z.array(pair).optional(),
  r: z.number().optional(),
  rx: z.number().optional(),
  ry: z.number().optional(),
  fn: z.string().optional(),
  x: pair.optional(),
  label: z.string().optional(),
  tone: z.enum(["ink", "accent", "muted"]).optional(),
  dashed: z.boolean().optional(),
  fill: z.boolean().optional(),
});
type Shape = z.infer<typeof shapeSchema>;

const P = (v: unknown): [number, number] | null => (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [Number(v[0]), Number(v[1])] : null);
const toneOf = (t?: string) => (t === "accent" ? K.accent : t === "muted" ? K.muted : K.ink);

export const Figure = defineComponent({
  name: "Figure",
  description:
    'A geometry figure drawn to scale from coordinates (x to the right, y up; any unit, the figure is fitted to the card). shapes is a list of objects, each with t and its own fields: {t:"point", at:[x,y], label?}; {t:"segment", from:[x,y], to:[x,y], label?} (label sits at the middle: a length, a name); {t:"vector", from, to, label?} (arrow head); {t:"line", from, to} (extends past both points); {t:"ray", from, to}; {t:"circle", at:[cx,cy], r, label?}; {t:"ellipse", at, rx, ry}; {t:"arc", at, r, from:[x,y], to:[x,y]} (part of a circle, counter-clockwise between the two directions); {t:"polygon", pts:[[x,y],...], label?} (triangle, rectangle, any closed shape); {t:"angle", at:[vertex], from:[x,y], to:[x,y], label?} (marks the angle at the vertex between the two points; a right angle is drawn as a square); {t:"curve", fn:"x^2", x:[from,to]}; {t:"label", at, label}. Every shape also takes tone ("ink" default, "accent" for the one thing being explained, "muted" for helpers), dashed (construction lines) and fill (true tints the inside of a circle, ellipse or polygon). Labels are typeset as mathematics: "r = 3", "\\theta", "A", "5\\,cm". grid true draws a unit grid, axes true the x and y axes. Compute the coordinates so the figure is exact: a 3-4-5 triangle really has those sides.',
  props: z.object({
    shapes: z.array(shapeSchema),
    grid: z.boolean().optional(),
    axes: z.boolean().optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [ref, width] = useWidth<HTMLDivElement>(420);
    const shapes = useMemo(() => (props.shapes || []).filter((s): s is Shape => Boolean(s && s.t)).slice(0, 60), [props.shapes]);

    const geo = useMemo(() => {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      const add = (p: [number, number] | null, rx = 0, ry = rx) => {
        if (!p) return;
        minX = Math.min(minX, p[0] - rx);
        maxX = Math.max(maxX, p[0] + rx);
        minY = Math.min(minY, p[1] - ry);
        maxY = Math.max(maxY, p[1] + ry);
      };
      const curves = new Map<number, [number, number][]>();
      shapes.forEach((s, i) => {
        if (s.t === "circle" || s.t === "arc") add(P(s.at), Math.abs(s.r || 0));
        else if (s.t === "ellipse") add(P(s.at), Math.abs(s.rx || 0), Math.abs(s.ry || 0));
        else if (s.t === "polygon") (s.pts || []).forEach((q) => add(P(q)));
        else if (s.t === "curve") {
          const c = compile(s.fn || "");
          const a = P(s.x);
          if (c && a && a[1] > a[0]) {
            const pts: [number, number][] = [];
            for (let k = 0; k <= 120; k++) {
              const x = a[0] + ((a[1] - a[0]) * k) / 120;
              const y = c.evaluate({ x });
              if (Number.isFinite(y)) pts.push([x, y]);
            }
            pts.forEach((q) => add(q));
            curves.set(i, pts);
          }
        } else {
          add(P(s.at));
          add(P(s.from));
          add(P(s.to));
        }
      });
      if (props.axes) add([0, 0]);
      if (!Number.isFinite(minX)) return null;
      const span = Math.max(maxX - minX, maxY - minY, 1e-6);
      // Room for labels around the outside.
      const pad = span * 0.16;
      return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad, curves };
    }, [shapes, props.axes]);

    const cls = cleanClasses(props.cls, ds) || "w-full";
    if (!geo) return <div ref={ref} className={cls} />;

    const w = geo.maxX - geo.minX;
    const h = geo.maxY - geo.minY;
    const maxH = 400;
    const scale = Math.min(width / w, maxH / h);
    const W = width;
    const H = Math.max(120, Math.round(h * scale));
    const ox = (W - w * scale) / 2;
    const X = (x: number) => ox + (x - geo.minX) * scale;
    const Y = (y: number) => H - (y - geo.minY) * scale;
    const cx = (geo.minX + geo.maxX) / 2;
    const cy = (geo.minY + geo.maxY) / 2;

    type Lbl = { x: number; y: number; text: string; color: string; ax: number; ay: number };
    const labels: Lbl[] = [];
    // What is already taken, in pixels: every point's dot, then each label as it is placed.
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (const s of shapes) {
      const a = s.t === "point" ? P(s.at) : null;
      if (a) taken.push({ x: X(a[0]), y: Y(a[1]), w: 14, h: 14 });
    }
    const widthOf = (text: string) => Math.max(14, text.replace(/\\[a-zA-Z]+/g, "x").replace(/[{}\\^_,\s]/g, "").length * 8 + 6);
    const free = (x: number, y: number, w: number) => !taken.some((t) => Math.abs(t.x - x) < (t.w + w) / 2 && Math.abs(t.y - y) < (t.h + 18) / 2);
    /** Places a label at the first of its candidate spots (pixels) that is free; the first one when none is. */
    const place = (text: string | undefined, color: string, spots: [number, number][]) => {
      if (!text || spots.length === 0) return;
      const w = widthOf(text);
      const spot = spots.find(([x, y]) => free(x, y, w) && x > w / 2 - 4 && x < W - w / 2 + 4) || spots.find(([x, y]) => free(x, y, w)) || spots[0];
      taken.push({ x: spot[0], y: spot[1], w, h: 18 });
      labels.push({ x: spot[0], y: spot[1], text, color, ax: 0, ay: 0 });
    };
    const lbl = (x: number, y: number, text: string | undefined, color: string, ax = 0, ay = 0) => {
      if (!text) return;
      const w = widthOf(text);
      // The offset is a direction: the label is pushed along it until it clears what it labels.
      const d = Math.hypot(ax, ay);
      if (d < 0.5) return place(text, color, [[X(x), Y(y)]]);
      const ux = ax / d;
      const uy = ay / d;
      const reach = 10 + Math.abs(ux) * (w / 2) + Math.abs(uy) * 9;
      place(text, color, [1, -1, 1.9].map((k) => [X(x) + ux * reach * k, Y(y) + uy * reach * k] as [number, number]));
    };
    /** Unit vector pointing from the middle of the figure towards (x, y): where a label has room. */
    const away = (x: number, y: number): [number, number] => {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      return d < 1e-9 ? [0.7, 0.7] : [dx / d, dy / d];
    };

    const below: React.ReactNode[] = [];
    const lines: React.ReactNode[] = [];
    const dots: React.ReactNode[] = [];
    const stroke = (s: Shape) => ({ style: { stroke: toneOf(s.tone), fill: "none" as const }, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeDasharray: s.dashed ? "6 5" : undefined });
    const tint = (s: Shape) => (s.fill ? { style: { fill: toneOf(s.tone), stroke: "none" as const }, opacity: 0.13 } : null);

    shapes.forEach((s, i) => {
      const color = toneOf(s.tone);
      if (s.t === "point") {
        const a = P(s.at);
        if (!a) return;
        dots.push(<circle key={i} cx={X(a[0])} cy={Y(a[1])} r="4" style={{ fill: color }} />);
        const [ux, uy] = away(a[0], a[1]);
        if (s.label) {
          const w = widthOf(s.label);
          const spots: [number, number][] = [[ux, uy], [ux, -uy], [-ux, uy], [0, 1], [0, -1]].map(([dx, dy]) => {
            const d = Math.hypot(dx, dy) || 1;
            const reach = 9 + Math.abs(dx / d) * (w / 2) + Math.abs(dy / d) * 9;
            return [X(a[0]) + (dx / d) * reach, Y(a[1]) - (dy / d) * reach];
          });
          place(s.label, color, spots);
        }
      } else if (s.t === "segment" || s.t === "vector" || s.t === "line" || s.t === "ray") {
        let a = P(s.from);
        let b = P(s.to);
        if (!a || !b) return;
        const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const dir: [number, number] = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(dir[0], dir[1]) || 1;
        if (s.t === "line" || s.t === "ray") {
          const far = (w + h) * 2;
          const u: [number, number] = [dir[0] / len, dir[1] / len];
          b = [b[0] + u[0] * far, b[1] + u[1] * far];
          if (s.t === "line") a = [a[0] - u[0] * far, a[1] - u[1] * far];
        }
        lines.push(<line key={i} x1={X(a[0])} y1={Y(a[1])} x2={X(b[0])} y2={Y(b[1])} {...stroke(s)} markerEnd={s.t === "vector" ? `url(#fig-arrow-${s.tone || "ink"})` : undefined} />);
        // The label sits beside the line, on the side away from the figure's centre; if that spot is
        // taken (a point, another label) it moves along the line or to the other side.
        if (s.label) {
          const from = P(s.from)!;
          const nx = -dir[1] / len;
          const ny = dir[0] / len;
          const side = (mid[0] - cx) * nx + (mid[1] - cy) * ny >= 0 ? 1 : -1;
          const w = widthOf(s.label);
          const reach = 11 + Math.abs(nx) * (w / 2) + Math.abs(ny) * 9;
          const spots: [number, number][] = [];
          for (const t of [0.5, 0.3, 0.7])
            for (const k of [side, -side]) spots.push([X(from[0] + dir[0] * t) + nx * k * reach, Y(from[1] + dir[1] * t) - ny * k * reach]);
          place(s.label, color, spots);
        }
      } else if (s.t === "circle" || s.t === "ellipse") {
        const a = P(s.at);
        const rx = Math.abs(s.t === "circle" ? s.r || 0 : s.rx || 0);
        const ry = Math.abs(s.t === "circle" ? s.r || 0 : s.ry || 0);
        if (!a || !(rx > 0) || !(ry > 0)) return;
        const t = tint(s);
        if (t) below.push(<ellipse key={`f${i}`} cx={X(a[0])} cy={Y(a[1])} rx={rx * scale} ry={ry * scale} {...t} />);
        lines.push(<ellipse key={i} cx={X(a[0])} cy={Y(a[1])} rx={rx * scale} ry={ry * scale} {...stroke(s)} />);
        lbl(a[0] + rx * 0.72, a[1] + ry * 0.72, s.label, color, 12, -12);
      } else if (s.t === "arc") {
        const a = P(s.at);
        const f = P(s.from);
        const t = P(s.to);
        const r = Math.abs(s.r || 0);
        if (!a || !f || !t || !(r > 0)) return;
        const a0 = Math.atan2(f[1] - a[1], f[0] - a[0]);
        let a1 = Math.atan2(t[1] - a[1], t[0] - a[0]);
        if (a1 <= a0) a1 += Math.PI * 2;
        const p0 = [a[0] + r * Math.cos(a0), a[1] + r * Math.sin(a0)];
        const p1 = [a[0] + r * Math.cos(a1), a[1] + r * Math.sin(a1)];
        lines.push(<path key={i} d={`M${X(p0[0])} ${Y(p0[1])} A${r * scale} ${r * scale} 0 ${a1 - a0 > Math.PI ? 1 : 0} 0 ${X(p1[0])} ${Y(p1[1])}`} {...stroke(s)} />);
        const am = (a0 + a1) / 2;
        lbl(a[0] + r * Math.cos(am), a[1] + r * Math.sin(am), s.label, color, Math.cos(am) * 13, -Math.sin(am) * 13);
      } else if (s.t === "polygon") {
        const pts = (s.pts || []).map(P).filter((q): q is [number, number] => Boolean(q));
        if (pts.length < 2) return;
        const d = pts.map((q) => `${X(q[0])},${Y(q[1])}`).join(" ");
        const t = tint(s);
        if (t) below.push(<polygon key={`f${i}`} points={d} {...t} />);
        lines.push(<polygon key={i} points={d} {...stroke(s)} />);
        const gx = pts.reduce((sum, q) => sum + q[0], 0) / pts.length;
        const gy = pts.reduce((sum, q) => sum + q[1], 0) / pts.length;
        lbl(gx, gy, s.label, color);
      } else if (s.t === "angle") {
        const v = P(s.at);
        const f = P(s.from);
        const t = P(s.to);
        if (!v || !f || !t) return;
        let a0 = Math.atan2(f[1] - v[1], f[0] - v[0]);
        let a1 = Math.atan2(t[1] - v[1], t[0] - v[0]);
        // Always the smaller of the two angles between the rays.
        let sweep = a1 - a0;
        while (sweep <= -Math.PI) sweep += Math.PI * 2;
        while (sweep > Math.PI) sweep -= Math.PI * 2;
        if (sweep < 0) {
          [a0, a1] = [a1, a0];
          sweep = -sweep;
        }
        a1 = a0 + sweep;
        const reach = Math.min(Math.hypot(f[0] - v[0], f[1] - v[1]), Math.hypot(t[0] - v[0], t[1] - v[1])) * scale;
        const rp = Math.max(12, Math.min(26, reach * 0.3));
        const px = X(v[0]);
        const py = Y(v[1]);
        const at = (ang: number, r: number) => [px + r * Math.cos(ang), py - r * Math.sin(ang)];
        if (Math.abs(sweep - Math.PI / 2) < 0.012) {
          const q = rp * 0.72;
          const p1 = at(a0, q);
          const p3 = at(a1, q);
          const p2 = [p1[0] + p3[0] - px, p1[1] + p3[1] - py];
          lines.push(<path key={i} d={`M${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}L${p3[0]} ${p3[1]}`} {...stroke(s)} strokeWidth={1.5} />);
        } else {
          const p0 = at(a0, rp);
          const p1 = at(a1, rp);
          below.push(<path key={`f${i}`} d={`M${px} ${py}L${p0[0]} ${p0[1]}A${rp} ${rp} 0 0 0 ${p1[0]} ${p1[1]}Z`} style={{ fill: color }} opacity="0.14" />);
          lines.push(<path key={i} d={`M${p0[0]} ${p0[1]}A${rp} ${rp} 0 0 0 ${p1[0]} ${p1[1]}`} {...stroke(s)} strokeWidth={1.5} />);
        }
        if (s.label) {
          const am = (a0 + a1) / 2;
          const lp = at(am, rp + 14);
          labels.push({ x: lp[0], y: lp[1], text: s.label, color, ax: 0, ay: 0 });
        }
      } else if (s.t === "curve") {
        const pts = geo.curves.get(i);
        if (!pts || pts.length < 2) return;
        lines.push(<path key={i} d={pts.map((q, k) => `${k ? "L" : "M"}${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join("")} {...stroke(s)} />);
        const last = pts[pts.length - 1];
        lbl(last[0], last[1], s.label, color, 10, -10);
      } else if (s.t === "label") {
        const a = P(s.at);
        if (a) lbl(a[0], a[1], s.label, color);
      }
    });

    const gridLines: React.ReactNode[] = [];
    if (props.grid || props.axes) {
      const xs = niceTicks(geo.minX, geo.maxX, Math.max(4, Math.round(W / 56)));
      const ys = niceTicks(geo.minY, geo.maxY, Math.max(3, Math.round(H / 56)));
      if (props.grid) {
        xs.forEach((v) => gridLines.push(<line key={`gx${v}`} x1={X(v)} x2={X(v)} y1={0} y2={H} style={{ stroke: K.line }} strokeWidth="1" />));
        ys.forEach((v) => gridLines.push(<line key={`gy${v}`} y1={Y(v)} y2={Y(v)} x1={0} x2={W} style={{ stroke: K.line }} strokeWidth="1" />));
      }
      if (props.axes) {
        gridLines.push(<line key="ax" x1={0} x2={W} y1={Y(0)} y2={Y(0)} style={{ stroke: K.muted }} strokeWidth="1.25" />);
        gridLines.push(<line key="ay" y1={0} y2={H} x1={X(0)} x2={X(0)} style={{ stroke: K.muted }} strokeWidth="1.25" />);
        xs.filter((v) => v !== 0).forEach((v) => gridLines.push(<text key={`tx${v}`} x={X(v)} y={Y(0) + 13} textAnchor="middle" style={{ fontSize: 10, fill: K.muted }}>{tickText(v)}</text>));
        ys.filter((v) => v !== 0).forEach((v) => gridLines.push(<text key={`ty${v}`} x={X(0) - 5} y={Y(v) + 3.5} textAnchor="end" style={{ fontSize: 10, fill: K.muted }}>{tickText(v)}</text>));
      }
    }

    return (
      <div ref={ref} className={`relative ${cls}`} style={{ height: H, color: K.ink }}>
        <svg width={W} height={H} role="img" aria-label="Geometry figure" style={{ display: "block", overflow: "visible" }}>
          <defs>
            {(["ink", "accent", "muted"] as const).map((t) => (
              <marker key={t} id={`fig-arrow-${t}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0.5L10 5L0 9.5z" style={{ fill: toneOf(t) }} />
              </marker>
            ))}
          </defs>
          {gridLines}
          {below}
          {lines}
          {dots}
        </svg>
        {labels.map((l, i) => (
          <MathLabel
            key={i}
            text={l.text}
            className="pointer-events-none absolute whitespace-nowrap"
            style={{ left: l.x + l.ax, top: l.y + l.ay, transform: "translate(-50%, -50%)", fontSize: 13.5, fontWeight: 600, color: l.color, textShadow: `0 0 3px ${K.surface}, 0 0 3px ${K.surface}, 0 0 3px ${K.surface}` }}
          />
        ))}
      </div>
    );
  },
});
