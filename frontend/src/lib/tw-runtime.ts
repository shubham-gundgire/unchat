"use client";

/**
 * Token class runtime.
 *
 * The canvas primitives (Box, Txt, Img ...) are styled by class strings the
 * model writes, so the stylesheet for them cannot be built ahead of time. The
 * Tailwind browser runtime compiles a class the moment it appears in the page.
 *
 * What makes those classes design-system classes is the theme below: it is
 * generated from the token NAMES of the design systems in use, and every entry
 * points at a CSS variable (`bg-surface-subtle` -> var(--c-surface-subtle)).
 * The renderer sets those variables per message from that message's snapshot,
 * so one stylesheet serves every design system and an old message keeps its
 * own values. Adding a design system, or a token to one, needs no code change.
 */

import type { ResolvedDesignSystem } from "./design-system";

const STYLE_ID = "forma-token-theme";
const known = new Set<string>();
let runtimeLoading: Promise<unknown> | null = null;

const safeName = (k: string) => /^[a-z0-9][a-z0-9-]*$/i.test(k);

/**
 * A token may share its name with one of Tailwind's own (radius "lg", weight
 * "bold", shadow "sm"). The token's variable only exists inside a rendered
 * message, so everywhere else in the app (sidebar, composer) the class must
 * keep Tailwind's stock value. These are those stock values, used as the
 * fallback of the variable.
 */
const STOCK: Record<string, Record<string, string>> = {
  radius: {
    xs: "0.125rem", sm: "0.25rem", md: "0.375rem", lg: "0.5rem", xl: "0.75rem",
    "2xl": "1rem", "3xl": "1.5rem", "4xl": "2rem",
  },
  "font-weight": {
    thin: "100", extralight: "200", light: "300", normal: "400", medium: "500",
    semibold: "600", bold: "700", extrabold: "800", black: "900",
  },
  text: {
    xs: "0.75rem", sm: "0.875rem", base: "1rem", lg: "1.125rem", xl: "1.25rem",
    "2xl": "1.5rem", "3xl": "1.875rem", "4xl": "2.25rem", "5xl": "3rem",
    "6xl": "3.75rem", "7xl": "4.5rem", "8xl": "6rem", "9xl": "8rem",
  },
  shadow: {
    "2xs": "0 1px rgb(0 0 0 / 0.05)",
    xs: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
    sm: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
    md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
    lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
    xl: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
    "2xl": "0 25px 50px -12px rgb(0 0 0 / 0.25)",
  },
  font: {
    sans: 'var(--font-inter), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  color: { black: "#000", white: "#fff" },
};

function themeCss(entries: string[]): string {
  return [
    // No preflight: the app already ships one, and a second copy is not needed.
    "@layer theme, base, components, utilities;",
    '@import "tailwindcss/theme.css" layer(theme);',
    '@import "tailwindcss/utilities.css" layer(utilities);',
    "@theme inline {",
    // Same values the app's own stylesheet declares, so the two never disagree.
    '  --font-sans: var(--f-sans, var(--font-inter), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);',
    "  --color-background: var(--background);",
    "  --color-foreground: var(--foreground);",
    // The colour of the entity a Box is painted for (set by Box when it has one).
    "  --color-entity: var(--entity-bg);",
    "  --color-entity-content: var(--entity-fg);",
    // max-w-card: the design system's card width (roles.cardWidth).
    "  --container-card: var(--card-w, 350px);",
    // animate-marquee: a row holding its content twice slides left by one copy, forever (a moving band).
    "  --animate-marquee: marquee var(--marquee-time, 28s) linear infinite;",
    "  @keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }",
    ...entries.map((e) => `  ${e}`),
    "}",
    "@media (prefers-reduced-motion: reduce) { .animate-marquee { animation: none; } }",
  ].join("\n");
}

/** Token names of one design system as Tailwind theme entries. */
function entriesFor(ds: ResolvedDesignSystem): string[] {
  const t = (ds.raw.tokens || {}) as unknown as Record<string, Record<string, unknown> | undefined>;
  const out: string[] = [];
  const add = (group: string, themeKey: string, cssVar: string) => {
    for (const k of Object.keys(t[group] || {})) {
      if (!safeName(k)) continue;
      // The font-sans entry is declared once in the theme header.
      if (themeKey === "font" && k === "sans") continue;
      const fb = STOCK[themeKey]?.[k];
      out.push(`--${themeKey}-${k}: var(--${cssVar}-${k}${fb ? `, ${fb}` : ""});`);
    }
  };
  add("colors", "color", "c");
  add("fontSize", "text", "fs");
  add("fonts", "font", "f");
  add("fontWeight", "font-weight", "fw");
  add("radius", "radius", "r");
  add("shadows", "shadow", "s");
  // text-shadow-<token>, e.g. outlined poster lettering
  add("textShadows", "text-shadow", "ts");
  // bg-<gradient token>, e.g. bg-gradient-horiz-1
  add("gradients", "background-image", "g");
  return out;
}

/**
 * Makes sure the runtime is loaded and knows this design system's token
 * names. Safe to call on every render: it only touches the page when a new
 * token name appears.
 */
export function ensureTokenRuntime(ds: ResolvedDesignSystem): void {
  if (typeof document === "undefined") return;

  let grew = false;
  for (const e of entriesFor(ds)) {
    if (!known.has(e)) {
      known.add(e);
      grew = true;
    }
  }

  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    style.setAttribute("type", "text/tailwindcss");
    document.head.appendChild(style);
    grew = true;
  }
  if (grew) style.textContent = themeCss([...known].sort());

  // Loaded after the theme is in place, so its first compile already has it.
  if (!runtimeLoading) {
    runtimeLoading = import("@tailwindcss/browser").catch((err) => {
      runtimeLoading = null;
      console.error("[forma] token class runtime failed to load", err);
    });
  }
}
