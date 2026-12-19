"use client";

/**
 * SafeSvg — renders untrusted SVG source through an allowlist REBUILD.
 *
 * The pre-Slice-5 customIcons path injected raw SVG strings with
 * dangerouslySetInnerHTML — a clean XSS surface (the widget renders straight
 * into the host page DOM). This module re-enables custom icons WITHOUT that
 * surface: the source is parsed with DOMParser and re-emitted as React
 * elements from a closed allowlist of elements and attributes. Nothing that
 * isn't explicitly allowed can reach the DOM — <script>, <foreignObject>,
 * event handlers, external references, and style attributes are all dropped
 * by construction, not by pattern-matching.
 */
import React, { useMemo } from 'react';

/** SVG element names we re-emit. tagName case is preserved by the SVG parser
 *  (e.g. `clipPath`, `linearGradient`), so entries are exact-case. */
const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'defs',
  'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'clipPath', 'mask',
  'linearGradient', 'radialGradient', 'stop',
]);

/** Attributes we re-emit (as authored — kebab or SVG camelCase). */
const ALLOWED_ATTRS = new Set([
  'id', 'viewBox', 'preserveAspectRatio', 'width', 'height',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'd', 'points', 'transform', 'opacity',
  'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset',
  'clip-path', 'clip-rule', 'mask', 'vector-effect',
  'gradientUnits', 'gradientTransform', 'spreadMethod',
  'offset', 'stop-color', 'stop-opacity',
]);

/** `url(...)` values may only reference in-document ids. */
const INTERNAL_URL_REF = /^url\(#[A-Za-z0-9_-]+\)$/;

function isSafeAttrValue(value: string): boolean {
  const v = value.trim();
  if (/javascript:|data:/i.test(v)) return false;
  if (/url\s*\(/i.test(v) && !INTERNAL_URL_REF.test(v)) return false;
  return true;
}

/** kebab-case → React SVG prop name (clip-rule → clipRule). Names without
 *  dashes (including SVG-camelCase like gradientUnits/viewBox) pass through. */
function toReactProp(name: string): string {
  return name.includes('-') ? name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) : name;
}

function buildElement(el: Element, key: number): React.ReactNode {
  const tag = el.tagName;
  // Unknown element → drop the whole subtree (descending into it could
  // resurface allowed children of a disallowed wrapper in the wrong context).
  if (!ALLOWED_ELEMENTS.has(tag)) return null;

  const props: Record<string, unknown> = { key };
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name;
    // Defense in depth: never forward handlers/style/class/href even though
    // they are absent from the allowlist anyway.
    if (/^on/i.test(name)) continue;
    if (!ALLOWED_ATTRS.has(name)) continue;
    if (!isSafeAttrValue(attr.value)) continue;
    props[toReactProp(name)] = attr.value;
  }

  const children: React.ReactNode[] = [];
  let i = 0;
  for (const child of Array.from(el.children)) {
    const node = buildElement(child, i++);
    if (node != null) children.push(node);
  }

  return React.createElement(tag, props, children.length > 0 ? children : undefined);
}

/**
 * Parse + rebuild untrusted SVG source. Returns the rebuilt <svg> React node
 * or null when the source is not renderable (parse error, wrong root, or SSR
 * without DOMParser).
 */
export function parseSafeSvg(
  svg: string,
  extraRootProps?: Record<string, unknown>,
): React.ReactNode {
  if (typeof DOMParser === 'undefined') return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  } catch {
    return null;
  }
  if (doc.getElementsByTagName('parsererror').length > 0) return null;
  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') return null;
  const node = buildElement(root, 0);
  if (node == null || !React.isValidElement(node)) return null;
  return extraRootProps ? React.cloneElement(node, extraRootProps) : node;
}

interface SafeSvgProps {
  svg: string;
  class?: string;
}

/** Sanitized inline SVG. Renders null when the source can't be rebuilt. */
export function SafeSvg({ svg, class: className }: SafeSvgProps) {
  const node = useMemo(
    () =>
      parseSafeSvg(svg, {
        className,
        'aria-hidden': true,
        focusable: false,
      }),
    [svg, className],
  );
  // eslint-disable-next-line react/jsx-no-useless-fragment
  return <>{node}</>;
}
