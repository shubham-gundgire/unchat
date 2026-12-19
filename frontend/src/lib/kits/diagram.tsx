"use client";

/**
 * Diagrams the way a person sketches them on a whiteboard.
 *
 * The model never places anything. It names the boxes, what connects to what
 * and which boxes belong together; the ELK layout engine decides every
 * position, with fixed minimum distances between boxes, between a box and a
 * passing arrow, and between arrows, and routes arrows at right angles
 * around the boxes. That is what keeps a diagram from turning into a web.
 * rough.js then draws the result with a hand-drawn line.
 *
 * ELK is about 450 KB gzipped, so it is loaded only when a diagram is
 * actually drawn. If it cannot be loaded, a simple layered layout is used.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { defineComponent } from "@openuidev/react-lang";
import rough from "roughjs";
import { useDS } from "../openui-context";
import { cleanClasses } from "../openui-canvas";
import { createPortal } from "react-dom";
import { DynamicIcon, iconNames } from "lucide-react/dynamic";

const ICON_NAMES = new Set<string>(iconNames as readonly string[]);
import { K, useWidth } from "./shared";

// ---------------------------------------------------------------------------
// Look
// ---------------------------------------------------------------------------

const HAND_FONT = "Kalam";
const HAND_STACK = `"${HAND_FONT}", "Comic Sans MS", "Segoe Print", cursive`;
const INK = "#1e1e1e";
const PAPER = "#fffdf8";

/** A whiteboard marker set: a soft fill and a strong outline per colour. */
const TONES: Record<string, { fill: string; stroke: string }> = {
  blue: { fill: "#a5d8ff", stroke: "#1971c2" },
  green: { fill: "#b2f2bb", stroke: "#2f9e44" },
  yellow: { fill: "#ffec99", stroke: "#e67700" },
  red: { fill: "#ffc9c9", stroke: "#e03131" },
  purple: { fill: "#d0bfff", stroke: "#6741d9" },
  orange: { fill: "#ffd8a8", stroke: "#e8590c" },
  pink: { fill: "#fcc2d7", stroke: "#c2255c" },
  teal: { fill: "#96f2d7", stroke: "#0c8599" },
  gray: { fill: "#e9ecef", stroke: "#495057" },
  white: { fill: "#ffffff", stroke: INK },
};
const TONE_NAMES = ["blue", "green", "yellow", "red", "purple", "orange", "pink", "teal", "gray", "white"] as const;

let fontRequested = false;
function loadHandFont(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (!fontRequested) {
    fontRequested = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${HAND_FONT}:wght@400;700&display=swap`;
    document.head.appendChild(link);
  }
  // Text is measured to size its box, so the face must be there before the layout runs.
  const wait = Promise.all([document.fonts.load(`400 16px "${HAND_FONT}"`), document.fonts.load(`700 16px "${HAND_FONT}"`)]).then(() => undefined);
  return Promise.race([wait, new Promise<void>((r) => setTimeout(r, 1500))]).catch(() => undefined);
}

let canvas: HTMLCanvasElement | null = null;
function textWidth(text: string, font: string): number {
  if (typeof document === "undefined") return text.length * 8;
  canvas ||= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return text.length * 8;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/** Breaks a label into lines no wider than maxWidth, measured in the real font. */
function wrapText(text: string, font: string, maxWidth: number, maxLines: number): { lines: string[]; width: number } {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && textWidth(next, font) > maxWidth) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  const kept = lines.slice(0, maxLines);
  if (lines.length > maxLines) kept[maxLines - 1] = `${kept[maxLines - 1].replace(/.{2}$/, "")}…`;
  return { lines: kept, width: Math.max(0, ...kept.map((l) => textWidth(l, font))) };
}

function hash(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) + 1;
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SHAPES = ["box", "round", "pill", "diamond", "circle", "cylinder", "doc", "io", "hex", "cloud", "actor", "note", "text"] as const;

const nodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  shape: z.enum(SHAPES).optional(),
  tone: z.enum(TONE_NAMES).optional(),
  sub: z.string().optional(),
  group: z.string().optional(),
  icon: z.string().optional(),
  iconTone: z.enum(TONE_NAMES).optional(),
});
const edgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  style: z.enum(["solid", "dashed", "dotted"]).optional(),
  arrow: z.enum(["end", "both", "none"]).optional(),
});
const groupSchema = z.object({
  id: z.string(),
  label: z.string(),
  tone: z.enum(TONE_NAMES).optional(),
  group: z.string().optional(),
});

type DNode = z.infer<typeof nodeSchema>;
type DEdge = z.infer<typeof edgeSchema>;
type DGroup = z.infer<typeof groupSchema>;

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

type Box = { id: string; x: number; y: number; w: number; h: number };
type PlacedNode = Box & { node: DNode; lines: string[]; subLines: string[] };
type PlacedGroup = Box & { group: DGroup; depth: number };
type PlacedEdge = { edge: DEdge; points: [number, number][]; label?: { x: number; y: number; w: number; h: number; text: string } };
type Layout = { nodes: PlacedNode[]; groups: PlacedGroup[]; edges: PlacedEdge[]; width: number; height: number };

const FS = 16;
const SUB_FS = 13;
const LH = 21;
const SUB_LH = 17;

function sizeNode(n: DNode, font: (size: number, bold?: boolean) => string) {
  const shape = n.shape || "box";
  const label = wrapText(n.label, font(FS, true), shape === "diamond" ? 130 : 170, 4);
  const sub = n.sub ? wrapText(n.sub, font(SUB_FS), 180, 3) : { lines: [], width: 0 };
  const tw = Math.max(label.width, sub.width);
  const th = label.lines.length * LH + sub.lines.length * SUB_LH + (sub.lines.length ? 2 : 0);
  let w = Math.max(96, tw + 36);
  let h = Math.max(48, th + 24);
  if (shape === "diamond") {
    w = Math.max(130, tw * 1.55 + 40);
    h = Math.max(84, th * 1.6 + 44);
  } else if (shape === "circle") {
    w = h = Math.max(84, Math.max(tw, th) + 44);
  } else if (shape === "cylinder") h += 18;
  else if (shape === "hex" || shape === "io") w += 28;
  else if (shape === "cloud") {
    w += 36;
    h += 22;
  } else if (shape === "actor") {
    w = Math.max(72, tw + 16);
    h = 62 + th;
  } else if (shape === "text") {
    w = tw + 12;
    h = th + 8;
  } else if (shape === "doc") h += 10;
  // An icon badge sits at the lower right: the centred text keeps clear of it on both sides.
  if (n.icon && ICON_NAMES.has(String(n.icon).trim().toLowerCase()) && shape !== "actor" && shape !== "text" && shape !== "circle" && shape !== "diamond") w = Math.max(w, tw + 84);
  return { w: Math.ceil(w), h: Math.ceil(h), lines: label.lines, subLines: sub.lines };
}

type ElkNode = { id: string; x?: number; y?: number; width?: number; height?: number; children?: ElkNode[]; layoutOptions?: Record<string, string>; labels?: { text: string; width: number; height: number; x?: number; y?: number }[] };
type ElkEdge = { id: string; sources: string[]; targets: string[]; container?: string; labels?: { text: string; width: number; height: number; x?: number; y?: number }[]; sections?: { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }[] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let elkPromise: Promise<any> | null = null;
function loadElk() {
  elkPromise ||= import("elkjs/lib/elk.bundled.js").then((m) => new (m.default || m)());
  return elkPromise;
}

const DIRECTION: Record<string, string> = { down: "DOWN", right: "RIGHT", up: "UP", left: "LEFT" };

async function layoutWithElk(
  nodes: DNode[],
  edges: DEdge[],
  groups: DGroup[],
  kind: string,
  direction: string,
  font: (size: number, bold?: boolean) => string,
  loops: "DEPTH_FIRST" | "GREEDY" = "DEPTH_FIRST"
): Promise<Layout> {
  const sized = new Map(nodes.map((n) => [n.id, sizeNode(n, font)]));
  const groupIds = new Set(groups.map((g) => g.id));
  const flat = kind !== "flow";
  const elkNode = (n: DNode): ElkNode => ({ id: `n:${n.id}`, width: sized.get(n.id)!.w, height: sized.get(n.id)!.h });
  // The groups a node sits in, innermost first. A group that names itself as an ancestor ends the chain.
  const groupOf = new Map(groups.map((g) => [g.id, g.group && groupIds.has(g.group) && g.group !== g.id ? g.group : null]));
  const chainOf = (n: DNode): string[] => {
    const chain: string[] = [];
    let g = n.group && groupIds.has(n.group) ? n.group : null;
    while (g && !chain.includes(g)) {
      chain.push(g);
      g = groupOf.get(g) || null;
    }
    return chain;
  };
  const chains = new Map(nodes.map((n) => [n.id, chainOf(n)]));
  // Everything is handed to the layout in the order it was written, a group standing where its
  // first member stands: the layout keeps that order wherever it is free to.
  const build = (parent: string | null): ElkNode[] => {
    const kids: ElkNode[] = [];
    const done = new Set<string>();
    for (const n of nodes) {
      const chain = chains.get(n.id)!;
      const at = parent === null ? chain.length : chain.indexOf(parent);
      if (at < 0) continue;
      if (at === 0) {
        kids.push(elkNode(n));
        continue;
      }
      const g = chain[at - 1];
      if (done.has(g)) continue;
      done.add(g);
      kids.push({ id: `g:${g}`, children: build(g), layoutOptions: { "elk.padding": "[top=44,left=22,bottom=22,right=22]" } });
    }
    return kids;
  };
  const children = flat ? nodes.map(elkNode) : build(null);

  const labelFont = font(14);
  const elkEdges: ElkEdge[] = edges.map((e, i) => {
    const text = e.label ? String(e.label).slice(0, 40) : "";
    return {
      id: `e:${i}`,
      sources: [`n:${e.from}`],
      targets: [`n:${e.to}`],
      ...(text ? { labels: [{ text, width: Math.ceil(textWidth(text, labelFont)) + 14, height: 22 }] } : {}),
    };
  });

  const options: Record<string, string> =
    kind === "tree"
      ? { "elk.algorithm": "mrtree", "elk.direction": DIRECTION[direction] || "DOWN", "elk.spacing.nodeNode": "36", "elk.mrtree.spacing.nodeNode": "36" }
      : kind === "radial"
        ? { "elk.algorithm": "radial", "elk.spacing.nodeNode": "40", "elk.radial.compactor": "WEDGE_COMPACTION", "elk.radial.radius": "0" }
        : {
            "elk.algorithm": "layered",
            "elk.direction": DIRECTION[direction] || "DOWN",
            "elk.hierarchyHandling": "INCLUDE_CHILDREN",
            "elk.edgeRouting": "ORTHOGONAL",
            // The distances that keep a diagram readable: between neighbours, between ranks, and around every arrow.
            "elk.spacing.nodeNode": "44",
            "elk.layered.spacing.nodeNodeBetweenLayers": "60",
            "elk.spacing.edgeNode": "28",
            "elk.spacing.edgeEdge": "18",
            "elk.layered.spacing.edgeNodeBetweenLayers": "28",
            "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
            "elk.spacing.edgeLabel": "6",
            "elk.edgeLabels.inline": "true",
            "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
            "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
            "elk.layered.thoroughness": "24",
            // Things are drawn in the order they were written whenever that costs no crossing.
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
            "elk.layered.feedbackEdges": "true",
            // Which arrow of a loop is drawn going back. Both ways are tried: see bestFlow.
            "elk.layered.cycleBreaking.strategy": loops,
            "elk.padding": "[top=16,left=16,bottom=16,right=16]",
          };

  const elk = await loadElk();
  const out = (await elk.layout({ id: "root", layoutOptions: options, children, edges: elkEdges })) as ElkNode & { edges?: ElkEdge[] };

  const abs = new Map<string, { x: number; y: number }>([["root", { x: 0, y: 0 }]]);
  const placedNodes: PlacedNode[] = [];
  const placedGroups: PlacedGroup[] = [];
  const byNode = new Map(nodes.map((n) => [n.id, n]));
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const walk = (list: ElkNode[] | undefined, ox: number, oy: number, depth: number) => {
    for (const c of list || []) {
      const x = ox + (c.x || 0);
      const y = oy + (c.y || 0);
      abs.set(c.id, { x, y });
      const id = c.id.slice(2);
      if (c.id.startsWith("g:")) {
        placedGroups.push({ id, x, y, w: c.width || 0, h: c.height || 0, group: byGroup.get(id)!, depth });
        walk(c.children, x, y, depth + 1);
      } else {
        const s = sized.get(id)!;
        placedNodes.push({ id, x, y, w: c.width || s.w, h: c.height || s.h, node: byNode.get(id)!, lines: s.lines, subLines: s.subLines });
      }
    }
  };
  walk(out.children, 0, 0, 0);

  const centre = new Map(placedNodes.map((n) => [n.id, n]));
  const placedEdges: PlacedEdge[] = [];
  (out.edges || []).forEach((e) => {
    const edge = edges[Number(e.id.slice(2))];
    if (!edge) return;
    const o = abs.get(e.container || "root") || { x: 0, y: 0 };
    let points: [number, number][] = [];
    const sec = e.sections?.[0];
    if (sec) points = [sec.startPoint, ...(sec.bendPoints || []), sec.endPoint].map((p) => [p.x + o.x, p.y + o.y]);
    else {
      // Tree and radial layouts give no route: draw centre to centre, cut at the box edges.
      const a = centre.get(edge.from);
      const b = centre.get(edge.to);
      if (a && b) points = clipLine(a, b);
    }
    if (points.length < 2) return;
    if (sec) {
      // The router ends an arrow on the box around a shape. A diamond or a circle is narrower than
      // its box away from the middle, so the arrow is carried on to the outline itself.
      const a = centre.get(edge.from);
      const b = centre.get(edge.to);
      if (a) points[0] = toOutline(points[0], points[1], a);
      if (b) points[points.length - 1] = toOutline(points[points.length - 1], points[points.length - 2], b);
    }
    const l = e.labels?.[0];
    const mid = points[Math.floor(points.length / 2)];
    placedEdges.push({
      edge,
      points,
      ...(l ? { label: { x: l.x !== undefined ? l.x + o.x : mid[0] - l.width / 2, y: l.y !== undefined ? l.y + o.y : mid[1] - l.height / 2, w: l.width, h: l.height, text: l.text } } : {}),
    });
  });
  if (flat) {
    // These layouts place no labels: put each on the middle of its line.
    for (const pe of placedEdges) {
      if (!pe.edge.label || pe.label) continue;
      const text = String(pe.edge.label).slice(0, 40);
      const w = Math.ceil(textWidth(text, labelFont)) + 14;
      const a = pe.points[0];
      const b = pe.points[pe.points.length - 1];
      pe.label = { x: (a[0] + b[0]) / 2 - w / 2, y: (a[1] + b[1]) / 2 - 11, w, h: 22, text };
    }
  }

  return finish(placedNodes, placedGroups, placedEdges);
}

/** How much arrow a layout draws: the measure of how tangled it looks. */
function arrowLength(l: Layout): number {
  let total = 0;
  for (const e of l.edges) for (let i = 1; i < e.points.length; i++) total += Math.abs(e.points[i][0] - e.points[i - 1][0]) + Math.abs(e.points[i][1] - e.points[i - 1][1]);
  return total;
}

/**
 * A flow is laid out twice, with the two ways the engine has of deciding which
 * arrow goes "back". The first follows the order things were written in, which
 * draws a loop the way a person would. The second can be far tidier on a graph
 * with groups (measured on a 16-box architecture: a third less arrow). The
 * second is used only when it is clearly tidier.
 */
async function bestFlow(nodes: DNode[], edges: DEdge[], groups: DGroup[], direction: string, font: (size: number, bold?: boolean) => string): Promise<Layout> {
  const natural = await layoutWithElk(nodes, edges, groups, "flow", direction, font, "DEPTH_FIRST");
  if (edges.length < 4) return natural;
  try {
    const tidy = await layoutWithElk(nodes, edges, groups, "flow", direction, font, "GREEDY");
    return arrowLength(tidy) < arrowLength(natural) * 0.85 ? tidy : natural;
  } catch {
    return natural;
  }
}

/** Moves the end of an arrow from the box around a diamond or circle onto the shape's own outline. */
function toOutline(end: [number, number], prev: [number, number], n: PlacedNode): [number, number] {
  const shape = n.node.shape;
  if (shape !== "diamond" && shape !== "circle") return end;
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const vertical = Math.abs(end[0] - prev[0]) < Math.abs(end[1] - prev[1]);
  // How far across the shape the arrow arrives, 0 at the middle and 1 at the corner of the box.
  const off = Math.min(1, vertical ? Math.abs(end[0] - cx) / (n.w / 2) : Math.abs(end[1] - cy) / (n.h / 2));
  const inset = (shape === "diamond" ? off : 1 - Math.sqrt(Math.max(0, 1 - off * off))) * (vertical ? n.h / 2 : n.w / 2);
  if (inset < 1) return end;
  return vertical ? [end[0], end[1] + (end[1] < cy ? inset : -inset)] : [end[0] + (end[0] < cx ? inset : -inset), end[1]];
}

/** The straight line between two boxes, from edge to edge. */
function clipLine(a: Box, b: Box): [number, number][] {
  const ca: [number, number] = [a.x + a.w / 2, a.y + a.h / 2];
  const cb: [number, number] = [b.x + b.w / 2, b.y + b.h / 2];
  const cut = (box: Box, from: [number, number], to: [number, number]): [number, number] => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    if (dx === 0 && dy === 0) return from;
    const t = Math.min(dx !== 0 ? (box.w / 2 + 4) / Math.abs(dx) : Infinity, dy !== 0 ? (box.h / 2 + 4) / Math.abs(dy) : Infinity);
    return [from[0] + dx * Math.min(1, t), from[1] + dy * Math.min(1, t)];
  };
  return [cut(a, ca, cb), cut(b, cb, ca)];
}

/** Moves everything so the drawing starts at a small margin, and measures it. */
function finish(nodes: PlacedNode[], groups: PlacedGroup[], edges: PlacedEdge[]): Layout {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const see = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const b of [...nodes, ...groups]) {
    see(b.x, b.y);
    see(b.x + b.w, b.y + b.h);
  }
  for (const e of edges) {
    e.points.forEach((p) => see(p[0], p[1]));
    if (e.label) {
      see(e.label.x, e.label.y);
      see(e.label.x + e.label.w, e.label.y + e.label.h);
    }
  }
  if (!Number.isFinite(minX)) return { nodes, groups, edges, width: 0, height: 0 };
  const m = 14;
  const dx = m - minX;
  const dy = m - minY;
  for (const b of [...nodes, ...groups]) {
    b.x += dx;
    b.y += dy;
  }
  for (const e of edges) {
    e.points = e.points.map((p) => [p[0] + dx, p[1] + dy]);
    if (e.label) {
      e.label.x += dx;
      e.label.y += dy;
    }
  }
  return { nodes, groups, edges, width: Math.ceil(maxX - minX + m * 2), height: Math.ceil(maxY - minY + m * 2) };
}

/** Used only when ELK cannot be loaded: ranks by longest path, straight arrows. */
function layoutFallback(nodes: DNode[], edges: DEdge[], horizontal: boolean, font: (size: number, bold?: boolean) => string): Layout {
  const rank = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false;
    for (const e of edges) {
      const want = (rank.get(e.from) || 0) + 1;
      if (want > (rank.get(e.to) || 0) && want < nodes.length) {
        rank.set(e.to, want);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const rows: DNode[][] = [];
  for (const n of nodes) (rows[rank.get(n.id) || 0] ||= []).push(n);
  const placed: PlacedNode[] = [];
  let main = 0;
  for (const row of rows) {
    if (!row) continue;
    const sizes = row.map((n) => sizeNode(n, font));
    let cross = 0;
    row.forEach((n, i) => {
      const s = sizes[i];
      placed.push({ id: n.id, node: n, lines: s.lines, subLines: s.subLines, w: s.w, h: s.h, x: horizontal ? main : cross, y: horizontal ? cross : main });
      cross += (horizontal ? s.h : s.w) + 44;
    });
    main += Math.max(...sizes.map((s) => (horizontal ? s.w : s.h))) + 72;
  }
  const at = new Map(placed.map((p) => [p.id, p]));
  const placedEdges: PlacedEdge[] = edges.flatMap((edge) => {
    const a = at.get(edge.from);
    const b = at.get(edge.to);
    return a && b ? [{ edge, points: clipLine(a, b) }] : [];
  });
  return finish(placed, [], placedEdges);
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

type RoughPath = { d: string; stroke: string; strokeWidth: number; fill?: string };
const gen = rough.generator();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const paths = (drawable: any): RoughPath[] => gen.toPaths(drawable) as RoughPath[];

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const q = Math.min(r, w / 2, h / 2);
  return `M${x + q} ${y}L${x + w - q} ${y}Q${x + w} ${y} ${x + w} ${y + q}L${x + w} ${y + h - q}Q${x + w} ${y + h} ${x + w - q} ${y + h}L${x + q} ${y + h}Q${x} ${y + h} ${x} ${y + h - q}L${x} ${y + q}Q${x} ${y} ${x + q} ${y}Z`;
}

/** An orthogonal route with its corners rounded off. */
function routePath(pts: [number, number][], r = 10): string {
  if (pts.length < 3) return `M${pts[0][0]} ${pts[0][1]}L${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const d1 = Math.hypot(cx - px, cy - py) || 1;
    const d2 = Math.hypot(nx - cx, ny - cy) || 1;
    const q = Math.min(r, d1 / 2, d2 / 2);
    d += `L${cx - ((cx - px) / d1) * q} ${cy - ((cy - py) / d1) * q}Q${cx} ${cy} ${cx + ((nx - cx) / d2) * q} ${cy + ((ny - cy) / d2) * q}`;
  }
  const last = pts[pts.length - 1];
  return `${d}L${last[0]} ${last[1]}`;
}

function arrowHead(from: [number, number], tip: [number, number], size = 11): [number, number][][] {
  const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const wing = (a: number): [number, number] => [tip[0] - size * Math.cos(ang + a), tip[1] - size * Math.sin(ang + a)];
  return [[wing(0.45), tip], [wing(-0.45), tip]];
}

function shapeOutline(shape: string, x: number, y: number, w: number, h: number): string {
  switch (shape) {
    case "round":
      return roundedRect(x, y, w, h, 14);
    case "pill":
      return roundedRect(x, y, w, h, h / 2);
    case "diamond":
      return `M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`;
    case "hex":
      return `M${x + 16} ${y}L${x + w - 16} ${y}L${x + w} ${y + h / 2}L${x + w - 16} ${y + h}L${x + 16} ${y + h}L${x} ${y + h / 2}Z`;
    case "io":
      return `M${x + 16} ${y}L${x + w} ${y}L${x + w - 16} ${y + h}L${x} ${y + h}Z`;
    case "doc":
      return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h - 8}Q${x + w * 0.75} ${y + h - 18} ${x + w / 2} ${y + h - 8}Q${x + w * 0.25} ${y + h + 4} ${x} ${y + h - 8}Z`;
    case "note":
      return `M${x} ${y}L${x + w - 14} ${y}L${x + w} ${y + 14}L${x + w} ${y + h}L${x} ${y + h}Z`;
    case "cloud": {
      const r = h / 2;
      return `M${x + r} ${y + h}Q${x} ${y + h} ${x} ${y + h * 0.62}Q${x} ${y + h * 0.28} ${x + w * 0.2} ${y + h * 0.3}Q${x + w * 0.25} ${y} ${x + w * 0.48} ${y + h * 0.1}Q${x + w * 0.72} ${y - h * 0.06} ${x + w * 0.8} ${y + h * 0.3}Q${x + w} ${y + h * 0.3} ${x + w} ${y + h * 0.64}Q${x + w} ${y + h} ${x + w - r} ${y + h}Z`;
    }
    default:
      return roundedRect(x, y, w, h, 4);
  }
}

function Paths({ list, dash }: { list: RoughPath[]; dash?: string }) {
  return (
    <>
      {list.map((p, i) => (
        <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={p.fill || "none"} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={p.fill && p.fill !== "none" ? undefined : dash} />
      ))}
    </>
  );
}

function TextBlock({ x, y, lines, subLines, color, family, bold = 700, anchor = "middle" }: { x: number; y: number; lines: string[]; subLines: string[]; color: string; family: string; bold?: number; anchor?: "middle" | "start" }) {
  const total = lines.length * LH + subLines.length * SUB_LH + (subLines.length ? 2 : 0);
  let cursor = y - total / 2;
  return (
    <>
      {lines.map((t, i) => {
        cursor += LH;
        return (
          <text key={`l${i}`} x={x} y={cursor - 5.5} textAnchor={anchor} style={{ fontFamily: family, fontSize: FS, fontWeight: bold, fill: color }}>
            {t}
          </text>
        );
      })}
      {subLines.map((t, i) => {
        cursor += SUB_LH;
        return (
          <text key={`s${i}`} x={x} y={cursor - 2.5} textAnchor={anchor} style={{ fontFamily: family, fontSize: SUB_FS, fontWeight: 400, fill: color }} opacity="0.75">
            {t}
          </text>
        );
      })}
    </>
  );
}

/** bold: the weight for names; a theme face with a single weight uses 400 so the browser never fakes a bold. */
type Look = { sketch: boolean; family: string; ink: string; paper: string; bold: number };

/** A node with an icon wears it as a small coloured tile hanging from its lower right corner. */
function drawNode(n: PlacedNode, look: Look): React.ReactNode {
  const body = drawShape(n, look);
  const name = String(n.node.icon || "").trim().toLowerCase();
  if (!name || !ICON_NAMES.has(name) || n.node.shape === "text" || n.node.shape === "actor") return body;
  // It hangs below the corner, clear of the label inside.
  const size = 30;
  const bx = n.x + n.w - size - 6;
  const by = n.y + n.h - 9;
  const tone = TONES[n.node.iconTone || n.node.tone || "gray"] || TONES.gray;
  const o = { seed: hash(n.id + ":icon"), roughness: look.sketch ? 1 : 0, bowing: look.sketch ? 1 : 0, stroke: look.ink, strokeWidth: 1.4, fill: tone.stroke, fillStyle: "solid" as const };
  return (
    <g key={n.id}>
      {body}
      <Paths list={paths(gen.rectangle(bx, by, size, size, o))} />
      <DynamicIcon name={name as never} x={bx + 7} y={by + 7} width={size - 14} height={size - 14} color="#ffffff" strokeWidth={2.2} aria-hidden />
    </g>
  );
}

function drawShape(n: PlacedNode, look: Look): React.ReactNode {
  const shape = n.node.shape || "box";
  const tone = n.node.tone ? TONES[n.node.tone] : null;
  const seed = hash(n.id);
  const stroke = tone && n.node.tone !== "white" ? tone.stroke : look.ink;
  const fill = tone ? tone.fill : shape === "note" ? TONES.yellow.fill : look.paper;
  const o = { seed, roughness: look.sketch ? 1.15 : 0, bowing: look.sketch ? 1.2 : 0, stroke, strokeWidth: 1.7, fill, fillStyle: "solid" as const };
  const { x, y, w, h } = n;
  const text = <TextBlock x={x + w / 2} y={y + h / 2 + (shape === "cylinder" ? 6 : shape === "doc" ? -4 : 0)} lines={n.lines} subLines={n.subLines} color={look.ink} family={look.family} bold={look.bold} />;
  if (shape === "text") return <g key={n.id}>{text}</g>;
  if (shape === "actor") {
    const cx = x + w / 2;
    const top = y + 4;
    const fig = [
      ...paths(gen.circle(cx, top + 9, 17, { ...o, fill: look.paper })),
      ...paths(gen.linearPath([[cx, top + 18], [cx, top + 38]], o)),
      ...paths(gen.linearPath([[cx - 14, top + 26], [cx + 14, top + 26]], o)),
      ...paths(gen.linearPath([[cx - 12, top + 54], [cx, top + 38], [cx + 12, top + 54]], o)),
    ];
    return (
      <g key={n.id}>
        <Paths list={fig} />
        <TextBlock x={cx} y={y + 62 + (h - 62) / 2} lines={n.lines} subLines={n.subLines} color={look.ink} family={look.family} bold={look.bold} />
      </g>
    );
  }
  if (shape === "circle") {
    return (
      <g key={n.id}>
        <Paths list={paths(gen.ellipse(x + w / 2, y + h / 2, w, h, o))} />
        {text}
      </g>
    );
  }
  if (shape === "cylinder") {
    const ry = 9;
    const body = `M${x} ${y + ry}L${x} ${y + h - ry}Q${x} ${y + h + ry * 0.4} ${x + w / 2} ${y + h}Q${x + w} ${y + h + ry * 0.4} ${x + w} ${y + h - ry}L${x + w} ${y + ry}Q${x + w} ${y - ry * 0.4} ${x + w / 2} ${y}Q${x} ${y - ry * 0.4} ${x} ${y + ry}Z`;
    const lid = `M${x} ${y + ry}Q${x} ${y + ry * 2.3} ${x + w / 2} ${y + ry * 2}Q${x + w} ${y + ry * 2.3} ${x + w} ${y + ry}`;
    return (
      <g key={n.id}>
        <Paths list={[...paths(gen.path(body, o)), ...paths(gen.path(lid, { ...o, fill: undefined }))]} />
        {text}
      </g>
    );
  }
  return (
    <g key={n.id}>
      <Paths list={paths(gen.path(shapeOutline(shape, x, y, w, h), o))} />
      {text}
    </g>
  );
}

function drawGroup(g: PlacedGroup, look: Look): React.ReactNode {
  const tone = TONES[g.group?.tone || "gray"] || TONES.gray;
  const o = { seed: hash(`g${g.id}`), roughness: look.sketch ? 0.9 : 0, bowing: look.sketch ? 0.8 : 0, stroke: tone.stroke, strokeWidth: 1.4, fill: tone.fill, fillStyle: "solid" as const };
  const list = paths(gen.path(roundedRect(g.x, g.y, g.w, g.h, 16), o));
  return (
    <g key={`g${g.id}`}>
      {list.map((p, i) => (
        <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={p.fill || "none"} fillOpacity={p.fill && p.fill !== "none" ? 0.28 : undefined} strokeDasharray={p.fill && p.fill !== "none" ? undefined : "7 6"} strokeLinecap="round" />
      ))}
      <text x={g.x + 16} y={g.y + 27} style={{ fontFamily: look.family, fontSize: 15, fontWeight: look.bold, fill: tone.stroke, letterSpacing: "0.02em" }}>
        {String(g.group?.label || "").slice(0, 48)}
      </text>
    </g>
  );
}

function drawEdge(e: PlacedEdge, i: number, look: Look): React.ReactNode {
  const style = e.edge.style || "solid";
  const o = { seed: hash(`e${i}${e.edge.from}${e.edge.to}`), roughness: look.sketch ? 0.9 : 0, bowing: look.sketch ? 0.6 : 0, stroke: look.ink, strokeWidth: 1.6 };
  const pts = e.points;
  const line = paths(gen.path(routePath(pts), { ...o, disableMultiStroke: style !== "solid" }));
  const heads: RoughPath[] = [];
  const arrow = e.edge.arrow || "end";
  if (arrow !== "none") arrowHead(pts[pts.length - 2], pts[pts.length - 1]).forEach((seg) => heads.push(...paths(gen.linearPath(seg, o))));
  if (arrow === "both") arrowHead(pts[1], pts[0]).forEach((seg) => heads.push(...paths(gen.linearPath(seg, o))));
  return (
    <g key={`e${i}`}>
      <Paths list={line} dash={style === "dashed" ? "9 7" : style === "dotted" ? "2 6" : undefined} />
      <Paths list={heads} />
    </g>
  );
}

function drawEdgeLabel(e: PlacedEdge, i: number, look: Look): React.ReactNode {
  if (!e.label) return null;
  const l = e.label;
  return (
    <g key={`el${i}`}>
      <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={6} fill={look.paper} />
      <text x={l.x + l.w / 2} y={l.y + l.h / 2 + 5} textAnchor="middle" style={{ fontFamily: look.family, fontSize: 14, fill: look.ink }} opacity="0.85">
        {l.text}
      </text>
    </g>
  );
}

/** The paper a sketch sits on: fits the drawing to the card, scrolls sideways when it is too wide to read. */
/** Below this scale the labels are too small to read in place, and the drawing offers to open large. */
const MIN_SCALE = 0.62;

/**
 * The paper a sketch sits on. The whole drawing is always shown, scaled to the
 * width it has; a tap opens it large, where it can be zoomed and moved around.
 * A drawing that had to be shrunk past the readable size says so.
 */
function Sheet({ width, height, cls, look, label, children, sheetRef, avail }: { width: number; height: number; cls: string; look: Look; label: string; children: React.ReactNode; sheetRef: React.RefObject<HTMLDivElement | null>; avail: number }) {
  const inner = Math.max(120, avail - 2);
  const scale = width > 0 ? Math.min(1, inner / width) : 1;
  const [open, setOpen] = useState(false);
  const small = scale < MIN_SCALE;
  return (
    <div ref={sheetRef} className={`relative ${cls}`} style={{ borderRadius: 14, border: `1px solid ${look.sketch ? "rgb(0 0 0 / 0.1)" : K.line}`, background: look.paper, overflow: "hidden" }}>
      {width > 0 ? (
        <button type="button" onClick={() => setOpen(true)} className="block w-full cursor-zoom-in" aria-label={`${label}: open large`}>
          <svg width={Math.round(width * scale)} height={Math.round(height * scale)} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ display: "block", margin: "0 auto" }}>
            {children}
          </svg>
        </button>
      ) : (
        <div style={{ height: 120 }} />
      )}
      {width > 0 ? (
        <span className="pointer-events-none absolute flex items-center gap-1" style={{ right: 8, bottom: 8, height: 26, padding: "0 9px", borderRadius: 999, background: small ? INK : "rgb(255 255 255 / 0.9)", color: small ? "#fff" : INK, border: small ? "none" : "1px solid rgb(0 0 0 / 0.12)", fontSize: 11.5, fontWeight: 600, fontFamily: "system-ui, sans-serif" }}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M9.5 2.5h4v4M13.5 2.5l-4.5 4.5M6.5 13.5h-4v-4M2.5 13.5l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {small ? "Tap to enlarge" : "Enlarge"}
        </span>
      ) : null}
      {open ? (
        <Viewer width={width} height={height} look={look} label={label} onClose={() => setOpen(false)}>
          {children}
        </Viewer>
      ) : null}
    </div>
  );
}

/** The drawing on the whole screen: zoom with the buttons, pinch or ctrl-scroll; move by scrolling or dragging. */
function Viewer({ width, height, look, label, onClose, children }: { width: number; height: number; look: Look; label: string; onClose: () => void; children: React.ReactNode }) {
  const fit = () => {
    if (typeof window === "undefined") return 1;
    return Math.max(0.2, Math.min(2, (window.innerWidth - 48) / width, (window.innerHeight - 120) / height));
  };
  const [zoom, setZoom] = useState(fit);
  const pane = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z * 1.2));
      if (e.key === "-") setZoom((z) => Math.max(0.2, z / 1.2));
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  const tool: React.CSSProperties = { height: 34, minWidth: 34, padding: "0 10px", borderRadius: 999, border: "1px solid rgb(0 0 0 / 0.14)", background: "#fff", color: INK, fontSize: 13, fontWeight: 600, cursor: "pointer" };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={label} style={{ position: "fixed", inset: 0, zIndex: 1000, background: look.paper, display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: "1px solid rgb(0 0 0 / 0.1)", background: "rgb(255 255 255 / 0.85)" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: INK, marginRight: "auto" }}>{label}</span>
        <button type="button" style={tool} onClick={() => setZoom((z) => Math.max(0.2, z / 1.25))} aria-label="Zoom out">−</button>
        <span style={{ fontSize: 12.5, color: INK, minWidth: 44, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{Math.round(zoom * 100)}%</span>
        <button type="button" style={tool} onClick={() => setZoom((z) => Math.min(4, z * 1.25))} aria-label="Zoom in">+</button>
        <button type="button" style={tool} onClick={() => setZoom(fit())}>Fit</button>
        <button type="button" style={{ ...tool, background: INK, color: "#fff", border: "none" }} onClick={onClose}>Close</button>
      </div>
      <div
        ref={pane}
        style={{ flex: 1, overflow: "auto", cursor: drag.current ? "grabbing" : "grab", touchAction: "pan-x pan-y" }}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          setZoom((z) => Math.max(0.2, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
        }}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || !pane.current) return;
          drag.current = { x: e.clientX, y: e.clientY, left: pane.current.scrollLeft, top: pane.current.scrollTop };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current || !pane.current) return;
          pane.current.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
          pane.current.scrollTop = drag.current.top - (e.clientY - drag.current.y);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        <div style={{ minWidth: "100%", minHeight: "100%", width: "max-content", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, boxSizing: "border-box" }}>
          <svg width={Math.round(width * zoom)} height={Math.round(height * zoom)} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ display: "block", flex: "none" }}>
            {children}
          </svg>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * The diagram's look. A design system with a hand-drawn finish lends it its
 * own face and paper, so a diagram matches the rest of the answer; otherwise
 * the sketch look uses the diagram's own hand font on warm paper.
 */
function useLook(lookProp: string | undefined, themeFace?: string, themePaper?: string): [Look, boolean] {
  const sketch = lookProp !== "clean";
  const [ready, setReady] = useState(!sketch);
  useEffect(() => {
    if (!sketch) return setReady(true);
    let alive = true;
    (themeFace ? loadThemeFace(themeFace) : loadHandFont()).then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [sketch, themeFace]);
  const look = useMemo<Look>(
    () =>
      !sketch
        ? { sketch, family: "inherit", ink: "#1e1e1e", paper: "#ffffff", bold: 700 }
        : themeFace
          ? { sketch, family: themeFace, ink: INK, paper: themePaper || "#ffffff", bold: 400 }
          : { sketch, family: HAND_STACK, ink: INK, paper: PAPER, bold: 700 },
    [sketch, themeFace, themePaper]
  );
  return [look, ready];
}

/** Waits (at most 1.5 s) for a theme's face, since text is measured before the layout runs. */
function loadThemeFace(stack: string): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const first = stack.split(",")[0].trim();
  const wait = document.fonts.load(`400 16px ${first}`).then(() => undefined);
  return Promise.race([wait, new Promise<void>((r) => setTimeout(r, 1500))]).catch(() => undefined);
}

/** The face and paper a hand-drawn design system lends its diagrams. */
function themeLook(ds: ReturnType<typeof useDS>): [string | undefined, string | undefined] {
  if (ds.roles.finish !== "sketch") return [undefined, undefined];
  const paper = ds.cssVars["--c-canvas-card"] || ds.cssVars["--c-base-white"];
  // The variable already holds a whole colour (rgb(...)); an older theme may give a bare triplet.
  return [ds.fonts.display || ds.fonts.sans, paper ? (/^[\d.\s/%]+$/.test(paper.trim()) ? `rgb(${paper})` : paper) : undefined];
}

const measureFont = (look: Look) => (size: number, bold?: boolean) => `${bold ? look.bold : 400} ${size}px ${look.sketch ? look.family : "system-ui, sans-serif"}`;

// ---------------------------------------------------------------------------
// Diagram
// ---------------------------------------------------------------------------

export const Diagram = defineComponent({
  name: "Diagram",
  description:
    'A hand-drawn diagram (whiteboard style) that lays itself out: you give the boxes and the connections, never positions, and it spaces everything evenly and routes the arrows around the boxes. nodes is a list of {id, label, shape?, tone?, sub?, group?}: shape is "box" (default), "round", "pill" (start/end), "diamond" (decision), "circle", "cylinder" (database, storage), "doc" (document, file), "io" (input/output), "hex" (preparation, service), "cloud" (external system, internet), "actor" (a person), "note" (a remark) or "text" (no outline); tone colours it: "blue", "green", "yellow", "red", "purple", "orange", "pink", "teal", "gray" (use tone to mean something: one colour per kind of thing, and say what in a legend line or the summary); sub is a quiet second line (a technology, a detail); group is the id of the group it sits inside; icon is a Lucide icon name (database, server, zap, cloud, lock, user, globe, hard-drive, cpu, mail, credit-card, bell) drawn as a small badge on the corner, to say at a glance what kind of thing a node is, coloured by iconTone (a tone; the tone of the node when left out). edges is a list of {from, to, label?, style?, arrow?}: style "solid" (default), "dashed" (optional, async, a reply) or "dotted"; arrow "end" (default), "both" or "none". groups is a list of {id, label, tone?, group?}: a labelled frame around its members (a layer, a system boundary, a swimlane, a phase); a group may sit inside another. layout: "flow" (default: ranks that follow the arrows; flowcharts, architectures, pipelines, state machines), "tree" (a hierarchy from one root: org chart, breakdown, taxonomy) or "radial" (a mind map around the first node). direction for flow and tree: "down" (default) or "right". look is "sketch", the hand-drawn style, unless the person asks for plain straight lines ("clean"); leave it out otherwise. Labels are short (one to four words); the explanation goes in sub or in text beside the diagram. Write nodes in reading order. Up to 60 nodes.',
  props: z.object({
    nodes: z.array(nodeSchema),
    edges: z.array(edgeSchema).optional(),
    groups: z.array(groupSchema).optional(),
    layout: z.enum(["flow", "tree", "radial"]).optional(),
    direction: z.enum(["down", "right", "up", "left"]).optional(),
    look: z.enum(["sketch", "clean"]).optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [look, fontReady] = useLook(props.look, ...themeLook(ds));
    const [layout, setLayout] = useState<Layout | null>(null);
    const runId = useRef(0);
    const [sheetRef, avail] = useWidth<HTMLDivElement>(480);
    // Narrow (a phone, a chat card) or wide (a board): a sideways flow that cannot fit is turned to run downwards.
    const room = Math.round(avail / 80) * 80;

    // The description as plain data, so the layout only runs when it really changed.
    const key = useMemo(() => {
      const seen = new Set<string>();
      const nodes = (props.nodes || []).filter((n): n is DNode => Boolean(n && n.id && typeof n.label === "string" && !seen.has(n.id) && seen.add(n.id))).slice(0, 60);
      const ids = new Set(nodes.map((n) => n.id));
      const edges = (props.edges || []).filter((e): e is DEdge => Boolean(e && ids.has(e.from) && ids.has(e.to) && e.from !== e.to)).slice(0, 120);
      const gseen = new Set<string>();
      const groups = (props.groups || []).filter((g): g is DGroup => Boolean(g && g.id && !gseen.has(g.id) && gseen.add(g.id))).slice(0, 16);
      return JSON.stringify({ nodes, edges, groups, kind: props.layout || "flow", direction: props.direction || "down" });
    }, [props.nodes, props.edges, props.groups, props.layout, props.direction]);

    useEffect(() => {
      if (!fontReady) return;
      const { nodes, edges, groups, kind, direction } = JSON.parse(key) as { nodes: DNode[]; edges: DEdge[]; groups: DGroup[]; kind: string; direction: string };
      if (nodes.length === 0) return setLayout(null);
      const id = ++runId.current;
      const font = measureFont(look);
      // While the diagram is still being written this runs for every new node; a short wait batches them.
      const timer = setTimeout(() => {
        const lay = (dir: string) => (kind === "flow" ? bestFlow(nodes, edges, groups, dir, font) : layoutWithElk(nodes, edges, groups, kind, dir, font));
        lay(direction)
          .then(async (out) => {
            if (kind === "radial" || out.width * MIN_SCALE <= room) return out;
            const sideways = direction === "right" || direction === "left";
            // Too wide to read here. A flow written sideways is turned downwards; a tree that spreads
            // too far across is turned on its side. Whichever is narrower is kept.
            if (kind === "flow" && !sideways) return out;
            const other = await lay(sideways ? "down" : "right");
            return other.width < out.width ? other : out;
          })
          .catch((err) => {
            console.warn("[diagram] layout engine failed, using the simple layout:", err?.message || err);
            return layoutFallback(nodes, edges, direction === "right" || direction === "left", font);
          })
          .then((out) => {
            if (id === runId.current) setLayout(out);
          })
          .catch(() => undefined);
      }, 60);
      return () => clearTimeout(timer);
    }, [key, fontReady, look, room]);

    const drawing = useMemo(() => {
      if (!layout) return null;
      return (
        <>
          {[...layout.groups].sort((a, b) => a.depth - b.depth).map((g) => drawGroup(g, look))}
          {layout.edges.map((e, i) => drawEdge(e, i, look))}
          {layout.nodes.map((n) => drawNode(n, look))}
          {layout.edges.map((e, i) => drawEdgeLabel(e, i, look))}
        </>
      );
    }, [layout, look]);

    const cls = cleanClasses(props.cls, ds) || "w-full";
    return (
      <Sheet width={layout?.width || 0} height={layout?.height || 0} cls={cls} look={look} label="Diagram" sheetRef={sheetRef} avail={avail}>
        {drawing}
      </Sheet>
    );
  },
});

// ---------------------------------------------------------------------------
// Sequence
// ---------------------------------------------------------------------------

const stepSchema = z.object({
  from: z.string(),
  to: z.string().optional(),
  label: z.string(),
  reply: z.boolean().optional(),
  note: z.boolean().optional(),
});

export const Sequence = defineComponent({
  name: "Sequence",
  description:
    'A hand-drawn sequence diagram: who talks to whom, in order, top to bottom. actors is the list of participants left to right, each {id, label, shape?} with shape "box" (default), "actor" (a person) or "cylinder" (a database). steps is the ordered list of {from, to, label, reply?, note?}: an arrow from one actor to another with what is sent; reply true draws it dashed (a response); a step whose to equals from is something the actor does itself; note true writes label as a note beside the from actor instead of an arrow. Use it for protocols, API calls, logins, handshakes, any exchange over time. Up to 8 actors and 30 steps.',
  props: z.object({
    actors: z.array(z.object({ id: z.string(), label: z.string(), shape: z.enum(["box", "actor", "cylinder"]).optional() })),
    steps: z.array(stepSchema),
    look: z.enum(["sketch", "clean"]).optional(),
    cls: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [look, fontReady] = useLook(props.look, ...themeLook(ds));
    const cls = cleanClasses(props.cls, ds) || "w-full";
    const [sheetRef, avail] = useWidth<HTMLDivElement>(480);

    const built = useMemo(() => {
      if (!fontReady) return null;
      const font = measureFont(look);
      const actors = (props.actors || []).filter((a) => a && a.id && typeof a.label === "string").slice(0, 8);
      if (actors.length === 0) return null;
      const index = new Map(actors.map((a, i) => [a.id, i]));
      const steps = (props.steps || []).filter((s) => s && index.has(s.from) && typeof s.label === "string" && (s.note || !s.to || index.has(s.to))).slice(0, 30);
      const heads = actors.map((a) => sizeNode({ id: a.id, label: a.label, shape: a.shape === "actor" ? "actor" : a.shape === "cylinder" ? "cylinder" : "round" }, font));
      // Each gap between neighbouring lifelines is as wide as the longest label that crosses only it.
      const gaps = actors.slice(1).map((_, i) => Math.max(150, (heads[i].w + heads[i + 1].w) / 2 + 36));
      const texts = steps.map((s) => wrapText(s.label, font(14), 230, 3));
      steps.forEach((s, k) => {
        const a = index.get(s.from)!;
        const b = s.note || !s.to ? a : index.get(s.to)!;
        if (Math.abs(a - b) === 1) gaps[Math.min(a, b)] = Math.max(gaps[Math.min(a, b)], texts[k].width + 44);
      });
      const xs: number[] = [];
      let x = 20 + heads[0].w / 2;
      actors.forEach((_, i) => {
        xs.push(x);
        x += gaps[i] || 0;
      });
      const headH = Math.max(...heads.map((h) => h.h));
      let y = 16 + headH + 30;
      const rows = steps.map((s, k) => {
        const a = index.get(s.from)!;
        const b = s.note || !s.to ? a : index.get(s.to)!;
        const lines = texts[k].lines;
        const h = lines.length * 18;
        const row = { s, a, b, lines, w: texts[k].width, y: y + h, h };
        y += h + (a === b ? 44 : 30);
        return row;
      });
      const right = Math.max(xs[xs.length - 1] + heads[heads.length - 1].w / 2, ...rows.filter((r) => r.a === r.b).map((r) => xs[r.a] + 34 + r.w + 14)) + 20;
      return { actors, xs, heads, headH, rows, width: Math.ceil(right), height: Math.ceil(y + 14) };
    }, [props.actors, props.steps, fontReady, look]);

    if (!built) return <Sheet width={0} height={0} cls={cls} look={look} label="Sequence diagram" sheetRef={sheetRef} avail={avail}>{null}</Sheet>;
    const { actors, xs, heads, headH, rows, width, height } = built;
    const o = (seed: number) => ({ seed, roughness: look.sketch ? 0.9 : 0, bowing: look.sketch ? 0.6 : 0, stroke: look.ink, strokeWidth: 1.6 });
    return (
      <Sheet width={width} height={height} cls={cls} look={look} label="Sequence diagram" sheetRef={sheetRef} avail={avail}>
        {actors.map((a, i) => (
          <g key={`life${a.id}`}>
            <Paths list={paths(gen.line(xs[i], 16 + headH, xs[i], height - 12, { ...o(hash(`life${a.id}`)), strokeWidth: 1.2, disableMultiStroke: true }))} dash="5 6" />
          </g>
        ))}
        {actors.map((a, i) =>
          drawNode(
            { id: `seq-${a.id}`, x: xs[i] - heads[i].w / 2, y: 16 + (headH - heads[i].h) / 2, w: heads[i].w, h: heads[i].h, lines: heads[i].lines, subLines: [], node: { id: a.id, label: a.label, shape: a.shape === "actor" ? "actor" : a.shape === "cylinder" ? "cylinder" : "round", tone: a.shape === "actor" ? undefined : (["blue", "green", "yellow", "purple", "orange", "teal", "pink", "red"] as const)[i % 8] } },
            look
          )
        )}
        {rows.map((r, k) => {
          const x1 = xs[r.a];
          const seed = hash(`step${k}`);
          const text = (tx: number, anchor: "middle" | "start") =>
            r.lines.map((t, li) => (
              <text key={li} x={tx} y={r.y - r.h + 14 + li * 18 - 6} textAnchor={anchor} style={{ fontFamily: look.family, fontSize: 14, fill: look.ink, paintOrder: "stroke", stroke: look.paper, strokeWidth: 5, strokeLinejoin: "round" }}>
                {t}
              </text>
            ));
          if (r.s.note) {
            const nw = r.w + 20;
            const nx = Math.min(x1 + 12, width - nw - 8);
            return (
              <g key={k}>
                <Paths list={paths(gen.path(shapeOutline("note", nx, r.y - r.h - 6, nw, r.h + 14), { ...o(seed), fill: TONES.yellow.fill, fillStyle: "solid" }))} />
                {text(nx + 10, "start").map((el) => React.cloneElement(el, { y: Number(el.props.y) + 8 }))}
              </g>
            );
          }
          if (r.a === r.b) {
            const loop = `M${x1} ${r.y + 4}L${x1 + 28} ${r.y + 4}L${x1 + 28} ${r.y + 24}L${x1 + 2} ${r.y + 24}`;
            return (
              <g key={k}>
                <Paths list={paths(gen.path(loop, o(seed)))} />
                <Paths list={arrowHead([x1 + 28, r.y + 24], [x1 + 2, r.y + 24], 9).flatMap((seg) => paths(gen.linearPath(seg, o(seed))))} />
                {text(x1 + 38, "start").map((el) => React.cloneElement(el, { y: Number(el.props.y) + 22 }))}
              </g>
            );
          }
          const x2 = xs[r.b];
          const dir = x2 > x1 ? 1 : -1;
          const y = r.y + 6;
          return (
            <g key={k}>
              <Paths list={paths(gen.line(x1, y, x2 - dir * 2, y, { ...o(seed), disableMultiStroke: Boolean(r.s.reply) }))} dash={r.s.reply ? "8 6" : undefined} />
              <Paths list={arrowHead([x1, y], [x2 - dir * 2, y], 10).flatMap((seg) => paths(gen.linearPath(seg, o(seed))))} />
              {text((x1 + x2) / 2, "middle")}
            </g>
          );
        })}
      </Sheet>
    );
  },
});
