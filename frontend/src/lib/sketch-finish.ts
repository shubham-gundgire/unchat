"use client";
/**
 * Hand-drawn finish: a design system setting (roles.finish = "sketch") that
 * redraws an answer's lines the way a whiteboard drawing tool does.
 *
 *  - Every visible border of an HTML element (a card outline, a row divider,
 *    a pill) is hidden and drawn again as a rough pencil stroke in the same
 *    colour, width, corner radius and dash.
 *  - Inside a chart (an element marked data-sk-chart), SVG shapes are redrawn
 *    rough with hatched fills, and plain filled blocks (bars) become hatched
 *    blocks with a rough outline.
 *
 * The model writes ordinary classes; nothing in the answer changes. The finish
 * only reads computed styles and adds its own drawings, so it works for every
 * kit, and turning it off restores the page exactly.
 *
 * Drawings are deterministic: each element's seed comes from its size and
 * text, so a reload draws the same strokes and a re-render does not jitter.
 */
import rough from "roughjs";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Elements that cannot hold a drawing as a child keep their CSS border. */
const NO_CHILD = new Set(["INPUT", "TEXTAREA", "SELECT", "IMG", "VIDEO", "IFRAME", "CANVAS", "BR", "HR", "OPTION", "AUDIO", "PICTURE", "SOURCE", "OBJECT", "EMBED"]);
const STYLE_ID = "sk-finish-style";
const SHAPES = "rect,path,circle,ellipse,line,polyline,polygon";
const SHAPE_ATTRS = ["d", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "points", "transform", "class", "style", "stroke-dasharray", "stroke-dashoffset", "fill", "stroke", "opacity"];

const gen = rough.generator();

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent =
    "[data-sk]{border-color:transparent!important}" +
    "[data-sk-fill]{background-color:transparent!important}" +
    "[data-sk-hide]{opacity:0!important}";
  document.head.appendChild(s);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 2147483646) + 1;
}

/** False for transparent and fully see-through colours. */
function visible(c: string | null | undefined): c is string {
  if (!c || c === "transparent" || c === "none") return false;
  const rgba = c.match(/^rgba\(\s*[\d.]+[ ,]+[\d.]+[ ,]+[\d.]+[ ,/]+([\d.]+)\s*\)$/);
  if (rgba && parseFloat(rgba[1]) === 0) return false;
  if (/\/\s*0(\.0+)?\s*\)$/.test(c)) return false;
  return true;
}

/** The alpha of an rgb()/rgba()/color(srgb ...) colour; 1 when it cannot be read. */
function alphaOf(c: string): number {
  const rgba = c.match(/^rgba\(\s*[\d.]+[ ,]+[\d.]+[ ,]+[\d.]+[ ,/]+([\d.]+)\s*\)$/);
  if (rgba) return parseFloat(rgba[1]);
  const slash = c.match(/\/\s*([\d.]+)\s*\)$/);
  return slash ? parseFloat(slash[1]) : 1;
}

/** True for a very light colour (every channel above 80%), which would vanish as thin hatch lines. */
function isLight(c: string): boolean {
  const rgb = c.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/);
  if (rgb) return [rgb[1], rgb[2], rgb[3]].every((v) => parseFloat(v) > 204);
  const srgb = c.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (srgb) return [srgb[1], srgb[2], srgb[3]].every((v) => parseFloat(v) > 0.8);
  return false;
}

/** The same colour at another alpha (rgb()/rgba()/color(srgb ...) forms; others are returned as they are). */
function withAlpha(c: string, a: number): string {
  const rgb = c.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
  const srgb = c.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (srgb) return `color(srgb ${srgb[1]} ${srgb[2]} ${srgb[3]} / ${a})`;
  return c;
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r < 0.5) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  return (
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}` +
    `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

/** A CSS border width as a pencil stroke: hairlines stay light, strong lines stay strong. */
const strokeFor = (w: number) => (w <= 1 ? 1.3 : w <= 2 ? 2 : Math.min(4, w));
/** Small things wobble less, as in the drawing tool. */
const roughnessFor = (w: number, h: number) => {
  const m = Math.min(w, h);
  return m < 24 ? 0.5 : m < 60 ? 0.8 : 1;
};

type Box = {
  cls: string;
  /** What was read, so a re-read can tell whether anything changed. */
  sig: string;
  draw: boolean;
  sides: [number, number, number, number];
  stroke: string | null;
  dashed: boolean;
  radius: string;
  fill: string | null;
  /** "solid": a shape's own fill drawn inside its outline; "hachure": a chart block. */
  fillStyle: "solid" | "hachure";
  seed: number;
  w: number;
  h: number;
  svg: SVGSVGElement | null;
  relative: boolean;
};

type Shape = { sig: string; g: SVGGElement | null };

class SketchFinish {
  private boxes = new Map<HTMLElement, Box>();
  private shapes = new Map<SVGGraphicsElement, Shape>();
  private mo: MutationObserver;
  private ro: ResizeObserver;
  /** Watches the page's stylesheets: classes are compiled after they appear, so a box is read again when styles change. */
  private styles: MutationObserver;
  private restyle = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private resized = new Set<HTMLElement>();
  private frame = 0;
  private stopped = false;

  constructor(private root: HTMLElement) {
    this.mo = new MutationObserver(() => this.schedule());
    this.styles = new MutationObserver(() => {
      this.restyle = true;
      this.schedule();
    });
    this.ro = new ResizeObserver((entries) => {
      for (const e of entries) this.resized.add(e.target as HTMLElement);
      if (!this.frame) this.frame = requestAnimationFrame(() => this.redrawResized());
    });
  }

  start() {
    ensureStyle();
    this.styles.observe(document.head, { subtree: true, childList: true, characterData: true });
    this.pass();
    // Web fonts change sizes after they load; the resize observer redraws, this catches boxes that only moved.
    document.fonts?.ready.then(() => {
      this.restyle = true;
      this.schedule();
    });
  }

  stop() {
    this.stopped = true;
    this.mo.disconnect();
    this.styles.disconnect();
    this.ro.disconnect();
    if (this.timer) clearTimeout(this.timer);
    if (this.frame) cancelAnimationFrame(this.frame);
    for (const [el, b] of this.boxes) this.clearBox(el, b);
    for (const [shape, s] of this.shapes) {
      s.g?.remove();
      shape.removeAttribute("data-sk-hide");
    }
    this.boxes.clear();
    this.shapes.clear();
  }

  private observe() {
    this.mo.observe(this.root, { subtree: true, childList: true, characterData: false, attributes: true, attributeFilter: SHAPE_ATTRS });
  }

  private schedule() {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pass();
    }, 60);
  }

  /** Runs with the observer off, so the finish's own drawings never trigger another pass. */
  private quietly(fn: () => void) {
    this.mo.disconnect();
    try {
      fn();
    } finally {
      this.mo.takeRecords();
      if (!this.stopped) this.observe();
    }
  }

  private pass() {
    if (this.stopped) return;
    const restyle = this.restyle;
    this.restyle = false;
    this.quietly(() => {
      for (const [el, b] of this.boxes) {
        if (!el.isConnected || !this.root.contains(el)) {
          this.clearBox(el, b);
          this.boxes.delete(el);
        }
      }
      for (const [shape, s] of this.shapes) {
        if (!shape.isConnected) {
          s.g?.remove();
          this.shapes.delete(shape);
        }
      }
      const all = this.root.querySelectorAll("*");
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        if (el instanceof HTMLElement) this.visitBox(el, restyle);
      }
      this.root.querySelectorAll("[data-sk-chart] svg:not([data-sk-svg])").forEach((svg) => {
        svg.querySelectorAll(SHAPES).forEach((shape) => this.visitShape(shape as SVGGraphicsElement, svg as SVGSVGElement));
      });
    });
  }

  private redrawResized() {
    this.frame = 0;
    const list = [...this.resized];
    this.resized.clear();
    this.quietly(() => {
      for (const el of list) {
        const b = this.boxes.get(el);
        if (b?.draw && (el.clientWidth !== b.w || el.clientHeight !== b.h)) this.drawBox(el, b);
      }
    });
  }

  // ---- HTML borders and chart blocks -------------------------------------

  private visitBox(el: HTMLElement, restyle: boolean) {
    if (NO_CHILD.has(el.tagName)) return;
    const cls = el.getAttribute("class") || "";
    const known = this.boxes.get(el);
    if (known && known.cls === cls && !restyle) {
      if (known.draw && known.svg?.parentNode !== el) this.drawBox(el, known);
      return;
    }
    const b = this.read(el, cls);
    if (known && b.sig === known.sig) {
      // Nothing changed: put the overrides back and keep the drawing.
      known.cls = cls;
      if (known.stroke) el.setAttribute("data-sk", "");
      if (known.fill) el.setAttribute("data-sk-fill", "");
      if (known.draw && known.svg?.parentNode !== el) this.drawBox(el, known);
      return;
    }
    if (known) this.clearBox(el, known);
    this.boxes.set(el, b);
    if (b.draw) {
      this.ro.observe(el);
      this.drawBox(el, b);
    }
  }

  /** Reads the element's real border and fill, with the finish's own overrides off. */
  private read(el: HTMLElement, cls: string): Box {
    el.removeAttribute("data-sk");
    el.removeAttribute("data-sk-fill");
    const cs = getComputedStyle(el);
    const none: Box = { cls, sig: "none", draw: false, sides: [0, 0, 0, 0], stroke: null, dashed: false, radius: "0px", fill: null, fillStyle: "solid", seed: 0, w: 0, h: 0, svg: null, relative: false };
    // A scrolling box would scroll its drawing away; it keeps its CSS border.
    if (/(auto|scroll)/.test(cs.overflowX + cs.overflowY)) return none;
    const width = (w: string, style: string) => (style === "none" || style === "hidden" ? 0 : parseFloat(w) || 0);
    const sides: [number, number, number, number] = [
      width(cs.borderTopWidth, cs.borderTopStyle),
      width(cs.borderRightWidth, cs.borderRightStyle),
      width(cs.borderBottomWidth, cs.borderBottomStyle),
      width(cs.borderLeftWidth, cs.borderLeftStyle),
    ];
    const colours = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
    let stroke: string | null = null;
    sides.forEach((w, i) => {
      if (w > 0 && !visible(colours[i])) sides[i] = 0;
      else if (w > 0 && !stroke) stroke = colours[i];
    });
    const styles = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
    const dashed = styles.some((s, i) => sides[i] > 0 && (s === "dashed" || s === "dotted"));
    // Inside a chart, a plain filled block with no words (a bar) is hatched.
    // A fully outlined shape's own fill is drawn inside the pencil outline, as
    // in a drawing, instead of spilling out to the box edge.
    let fill: string | null = null;
    let fillStyle: "solid" | "hachure" = "solid";
    const plainFill = visible(cs.backgroundColor) && cs.backgroundImage === "none";
    if (plainFill && sides.every((w) => w > 0) && stroke) fill = cs.backgroundColor;
    if (
      el.closest("[data-sk-chart]") &&
      visible(cs.backgroundColor) &&
      cs.backgroundImage === "none" &&
      !(el.textContent || "").trim() &&
      el.clientWidth >= 8 &&
      el.clientHeight >= 8
    ) {
      fill = cs.backgroundColor;
      fillStyle = "hachure";
    }
    if (!stroke && !fill) return none;
    const w = el.clientWidth;
    const h = el.clientHeight;
    return {
      cls,
      sig: JSON.stringify([sides, stroke, dashed, cs.borderTopLeftRadius, fill, fillStyle]),
      draw: true,
      sides,
      stroke,
      dashed,
      radius: cs.borderTopLeftRadius,
      fill,
      fillStyle,
      seed: hash(`${el.tagName}${w}x${h}${(el.textContent || "").slice(0, 48)}${cls.length}`),
      w,
      h,
      svg: null,
      // Static, or made relative by the finish itself (marked), so a re-read never loses it.
      relative: cs.position === "static" || el.hasAttribute("data-sk-rel"),
    };
  }

  private clearBox(el: HTMLElement, b: Box) {
    b.svg?.remove();
    b.svg = null;
    el.removeAttribute("data-sk");
    el.removeAttribute("data-sk-fill");
    if (el.hasAttribute("data-sk-rel")) {
      el.removeAttribute("data-sk-rel");
      if (el.style.position === "relative") el.style.position = "";
    }
    if (el.style.isolation === "isolate") el.style.isolation = "";
    this.ro.unobserve(el);
  }

  private drawBox(el: HTMLElement, b: Box) {
    // The drawing sits inside the padding box, so a box that clips its
    // content (overflow hidden) never clips its own outline.
    const w = el.clientWidth;
    const h = el.clientHeight;
    b.w = w;
    b.h = h;
    if (w < 4 || h < 4) {
      b.svg?.remove();
      return;
    }
    if (b.relative && !el.style.position) {
      el.style.position = "relative";
      el.setAttribute("data-sk-rel", "");
    }
    // The drawing goes behind the box's content: its own stacking layer, under everything inside it.
    if (!el.style.isolation) el.style.isolation = "isolate";
    let svg = b.svg;
    if (!svg) {
      svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("data-sk-svg", "");
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "position:absolute;left:0;top:0;z-index:-1;pointer-events:none;overflow:visible";
      b.svg = svg;
    }
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.replaceChildren();
    const rc = rough.svg(svg);
    const thick = Math.max(...b.sides);
    const sw = b.stroke ? strokeFor(thick) : 1.3;
    const inset = sw / 2 + 1;
    const roughness = roughnessFor(w, h);
    const base = { seed: b.seed, roughness, bowing: 1, preserveVertices: true, strokeLineDash: b.dashed ? [6, 6] : undefined };
    const all = b.sides.every((s) => s > 0);
    const outer = b.radius.endsWith("%") ? (parseFloat(b.radius) / 100) * Math.min(w + thick * 2, h + thick * 2) : parseFloat(b.radius) || 0;
    const r = Math.max(0, outer - thick);
    const iw = w - inset * 2;
    const ih = h - inset * 2;

    if (b.fill || all) {
      // A pale chart block keeps its hatching readable: the lines are drawn
      // stronger than the fill would be, with a full-colour outline.
      const pale = b.fill && b.fillStyle === "hachure" ? alphaOf(b.fill) : 1;
      // A very light block (an unpicked bar) is hatched in pencil grey instead.
      const light = Boolean(b.fill && b.fillStyle === "hachure" && pale >= 0.5 && isLight(b.fill));
      const fill = b.fill ? (light ? "rgb(173, 181, 189)" : pale < 0.5 ? withAlpha(b.fill, Math.max(0.45, pale * 3)) : b.fill) : undefined;
      const stroke = b.stroke || (b.fill ? (light ? "rgb(134, 142, 150)" : pale < 1 ? withAlpha(b.fill, 0.85) : b.fill) : "none");
      const opts = {
        ...base,
        stroke,
        strokeWidth: sw,
        fill,
        fillStyle: b.fillStyle,
        hachureAngle: -41,
        hachureGap: 4.5,
        fillWeight: 1.1,
      };
      const circle = r >= Math.min(iw, ih) / 2 - 0.5 && Math.abs(iw - ih) < 2;
      svg.appendChild(rc.draw(circle ? gen.ellipse(w / 2, h / 2, iw, ih, opts) : gen.path(roundedRect(inset, inset, iw, ih, r), opts)));
      if (b.fill) el.setAttribute("data-sk-fill", "");
    } else {
      // Some sides only: a divider, an underline, a left rule.
      const opts = { ...base, stroke: b.stroke!, strokeWidth: sw, roughness: Math.min(roughness, 0.8), bowing: 1.5 };
      const [t, rgt, btm, lft] = b.sides;
      if (t) svg.appendChild(rc.draw(gen.line(0, inset, w, inset, opts)));
      if (btm) svg.appendChild(rc.draw(gen.line(0, h - inset, w, h - inset, opts)));
      if (lft) svg.appendChild(rc.draw(gen.line(inset, 0, inset, h, opts)));
      if (rgt) svg.appendChild(rc.draw(gen.line(w - inset, 0, w - inset, h, opts)));
    }
    if (b.stroke) el.setAttribute("data-sk", "");
    if (svg.parentNode !== el) el.appendChild(svg);
  }

  // ---- SVG shapes inside charts -------------------------------------------

  private visitShape(shape: SVGGraphicsElement, owner: SVGSVGElement) {
    if (shape.closest("defs,clipPath,mask,pattern,marker,symbol,[data-sk-svg],[data-sk-g]")) return;
    const sig = shape.tagName + SHAPE_ATTRS.map((a) => shape.getAttribute(a) || "").join("|");
    const known = this.shapes.get(shape);
    if (known && known.sig === sig && (!known.g || known.g.isConnected)) return;
    known?.g?.remove();
    const g = this.drawShape(shape, owner, sig);
    this.shapes.set(shape, { sig, g });
  }

  private drawShape(shape: SVGGraphicsElement, owner: SVGSVGElement, sig: string): SVGGElement | null {
    shape.removeAttribute("data-sk-hide");
    const cs = getComputedStyle(shape);
    const fillC = cs.fill;
    const strokeC = cs.stroke;
    if (/url\(/.test(fillC + strokeC)) return null;
    const strokeW = parseFloat(cs.strokeWidth) || 0;
    const hasFill = visible(fillC);
    const hasStroke = visible(strokeC) && strokeW > 0;
    if (!hasFill && !hasStroke) return null;

    let box = { width: 0, height: 0 };
    try {
      box = shape.getBBox();
    } catch {
      return null;
    }
    let dash = cs.strokeDasharray && cs.strokeDasharray !== "none" ? cs.strokeDasharray.split(/[ ,]+/).map(parseFloat).filter((n) => !isNaN(n)) : undefined;
    // A dashed circle that shows one stretch (a donut segment, a progress arc)
    // is drawn as exactly that arc. Any other dash pattern on a circle cannot
    // be matched by a hand-drawn path, so that shape keeps its smooth line.
    let arc: string | null = null;
    if (dash && shape.tagName.toLowerCase() === "circle") {
      arc = arcFromDash(shape, dash, parseFloat(cs.strokeDashoffset) || 0);
      if (!arc) return null;
      dash = undefined;
    }
    const thickStroke = strokeW > 5;
    const big = box.width > 10 && box.height > 10;
    const opts = {
      seed: hash(sig),
      roughness: thickStroke ? 0.45 : roughnessFor(Math.max(box.width, 4), Math.max(box.height, 4)),
      bowing: 1,
      disableMultiStroke: thickStroke || Boolean(dash),
      preserveVertices: true,
    };
    const strokeOpts = { ...opts, stroke: hasStroke ? strokeC : hasFill ? fillC : "none", strokeWidth: hasStroke ? strokeW : 1.4, strokeLineDash: dash };
    const fillOpts = hasFill ? { ...opts, stroke: "none", fill: fillC, fillStyle: big ? ("hachure" as const) : ("solid" as const), hachureAngle: -41, hachureGap: 4.5, fillWeight: 1.1 } : null;

    const geo = (o: Parameters<typeof gen.path>[1]) => {
      const n = (a: string) => parseFloat(shape.getAttribute(a) || "0") || 0;
      switch (shape.tagName.toLowerCase()) {
        case "rect":
          return gen.path(roundedRect(n("x"), n("y"), n("width"), n("height"), n("rx") || n("ry")), o);
        case "circle": {
          if (arc) return gen.path(arc, o);
          // As a path that starts where SVG starts a circle (3 o'clock, clockwise), so a dashed arc stays put.
          const cx = n("cx"), cy = n("cy"), r = n("r");
          return gen.path(`M${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}`, o);
        }
        case "ellipse":
          return gen.ellipse(n("cx"), n("cy"), n("rx") * 2, n("ry") * 2, o);
        case "line":
          return gen.line(n("x1"), n("y1"), n("x2"), n("y2"), o);
        case "polyline":
        case "polygon": {
          const nums = (shape.getAttribute("points") || "").trim().split(/[\s,]+/).map(parseFloat);
          const pts: [number, number][] = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
          if (pts.length < 2) return null;
          return shape.tagName.toLowerCase() === "polygon" ? gen.polygon(pts, o) : gen.linearPath(pts, o);
        }
        case "path": {
          const d = shape.getAttribute("d");
          return d ? gen.path(d, o) : null;
        }
      }
      return null;
    };

    const rc = rough.svg(owner);
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("data-sk-g", "");
    g.setAttribute("aria-hidden", "true");
    g.style.pointerEvents = "none";
    const opacity = parseFloat(cs.opacity);
    const transform = shape.getAttribute("transform");
    if (transform) g.setAttribute("transform", transform);
    if (cs.transform && cs.transform !== "none") {
      g.style.transform = cs.transform;
      g.style.transformOrigin = cs.transformOrigin;
      g.style.transformBox = cs.transformBox;
    }
    if (fillOpts) {
      const d = geo(fillOpts);
      if (d) {
        const part = rc.draw(d);
        part.style.opacity = String((parseFloat(cs.fillOpacity) || 1) * (isNaN(opacity) ? 1 : opacity));
        g.appendChild(part);
      }
    }
    if (strokeOpts.stroke !== "none") {
      const d = geo(strokeOpts);
      if (d) {
        const part = rc.draw(d);
        part.style.opacity = String((hasStroke ? parseFloat(cs.strokeOpacity) || 1 : parseFloat(cs.fillOpacity) || 1) * (isNaN(opacity) ? 1 : opacity));
        if (cs.strokeLinecap) part.querySelectorAll("path").forEach((p) => p.setAttribute("stroke-linecap", cs.strokeLinecap));
        g.appendChild(part);
      }
    }
    if (!g.childNodes.length) return null;
    shape.parentNode?.insertBefore(g, shape.nextSibling);
    // Hidden but still there, so hover and tooltips on the original keep working.
    shape.setAttribute("data-sk-hide", "");
    return g;
  }
}

/**
 * The visible stretch of a circle stroked with a [length, gap] dash, as an arc
 * path. SVG starts a circle's stroke at 3 o'clock and runs clockwise; a dash
 * offset d makes the pattern start d along, so the dash shows from -d to
 * -d + length (wrapped to the circumference). Null when the pattern shows more
 * than one stretch.
 */
function arcFromDash(shape: SVGGraphicsElement, dash: number[], offset: number): string | null {
  const n = (a: string) => parseFloat(shape.getAttribute(a) || "0") || 0;
  const cx = n("cx"), cy = n("cy"), r = n("r");
  if (r <= 0) return null;
  const c = 2 * Math.PI * r;
  const len = dash[0];
  const period = dash.length >= 2 ? dash[0] + dash[1] : dash[0] * 2;
  if (dash.length > 2 || period < c - 0.5 || len <= 0) return null;
  if (len >= c - 0.01) return `M${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}`;
  const s0 = (((-offset) % period) + period) % period;
  const pieces: [number, number][] = [];
  for (const start of [s0, s0 - period]) {
    const a = Math.max(0, start);
    const b = Math.min(c, start + len);
    if (b - a > 0.01) pieces.push([a, b]);
  }
  if (!pieces.length) return null;
  const pt = (s: number) => {
    const t = s / r;
    return `${cx + r * Math.cos(t)} ${cy + r * Math.sin(t)}`;
  };
  return pieces.map(([a, b]) => `M${pt(a)}A${r} ${r} 0 ${b - a > Math.PI * r ? 1 : 0} 1 ${pt(b)}`).join("");
}

/** Starts the hand-drawn finish on `root` while `on` is true. */
export function startSketchFinish(root: HTMLElement): () => void {
  const finish = new SketchFinish(root);
  finish.start();
  return () => finish.stop();
}
