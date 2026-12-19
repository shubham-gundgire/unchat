"use client";

/**
 * Rich, token-typed OpenUI components.
 *
 * Every prop that affects appearance is an enum of design-system roles
 * (tone, role, size) or an entity / asset key. No component accepts a raw
 * colour, pixel size or font, so whatever the model composes stays inside the
 * active design system by construction.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { defineComponent } from "@openuidev/react-lang";
import {
  Goal,
  ArrowLeftRight,
  MonitorPlay,
  Flag,
  Target,
  Hand,
  Info,
  Minus,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  ArrowUpRight,
  Quote as QuoteIcon,
  Lock,
} from "lucide-react";
import {
  EntityLogo,
  SurfaceContext,
  Texture,
  displayStyle,
  pairColors,
  toNumber,
  toneColor,
  toneSoft,
  useDS,
  useFollowUp,
  useSurface,
  type SurfaceInfo,
} from "./openui-context";

const TONES = [
  "default",
  "brand",
  "brand2",
  "success",
  "error",
  "warning",
  "info",
  "neutral",
] as const;

const GAP = { none: "0px", xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "24px" };

function renderChildren(
  children: unknown[] | undefined,
  renderNode: (v: unknown) => React.ReactNode
) {
  return (children || []).map((child, idx) => (
    <React.Fragment key={idx}>{renderNode(child)}</React.Fragment>
  ));
}

// ============================================================================
// Card — the surface primitive
// ============================================================================

// Display values: the model often writes 2 instead of "2". Accept both and
// render the text form, so a bare number never costs a repair turn.
const strNum = z.union([z.string(), z.number()]);
const txt = (v: string | number | undefined | null): string => (v === undefined || v === null ? "" : String(v));

export const Card = defineComponent({
  name: "Card",
  description:
    "Surface container. Compose any custom widget inside it. tone picks the design-system surface; tone=\"entity\" paints it in the entity's colour (text flips automatically). texture adds the brand's decorative background.",
  props: z.object({
    children: z.array(z.any()),
    tone: z
      .enum(["elevated", "overlay", "high", "brand", "brand2", "gradient", "entity", "outline"])
      .optional(),
    entity: z.string().optional().describe("Entity key; required when tone is \"entity\""),
    pad: z.enum(["none", "sm", "md", "lg"]).optional(),
    gap: z.enum(["none", "xs", "sm", "md", "lg", "xl"]).optional(),
    // Positional order follows how often an argument is used. The rare flag
    // goes last, so a common call never needs a placeholder in the middle.
    texture: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const entity = ds.resolveEntity(props.entity);
    const tone = props.tone || "elevated";

    let background: string = ds.colors.surfaceElevated;
    let surface: SurfaceInfo = {
      fg: ds.colors.surfaceContent,
      muted: ds.colors.baseNeutralContent2,
      border: ds.colors.borderDefault,
      onColor: false,
    };
    let border = `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`;

    const onColor = (fg: string, light: boolean): SurfaceInfo => ({
      fg,
      muted: fg,
      border: light ? ds.colors.overlayBlack : ds.colors.overlayWhite,
      onColor: true,
    });

    if (tone === "overlay") background = ds.colors.surfaceOverlay;
    else if (tone === "high") background = ds.colors.surfaceHigh;
    else if (tone === "outline") {
      background = "transparent";
      border = `${ds.borderWeight.sm} solid ${ds.colors.borderStrong}`;
    } else if (tone === "brand") {
      background = ds.colors.brandPrimary;
      surface = onColor(ds.colors.baseWhite, false);
      border = "none";
    } else if (tone === "brand2") {
      background = ds.colors.brandSecondary;
      surface = onColor(ds.colors.baseWhite, false);
      border = "none";
    } else if (tone === "gradient") {
      background = ds.gradients.horiz1;
      surface = onColor(ds.colors.baseWhite, false);
      border = "none";
    } else if (tone === "entity" && entity) {
      background = entity.bg;
      surface = onColor(entity.text, entity.isLight);
      border = "none";
    }

    const textureUrl = props.texture
      ? surface.onColor
        ? ds.roleAsset(surface.fg === ds.colors.baseWhite || !entity?.isLight ? "textureOnBrand" : "texture")
        : ds.roleAsset("texture")
      : null;

    const pad =
      props.pad === "none" ? "0" : props.pad === "sm" ? "12px" : props.pad === "lg" ? "20px" : "16px";

    return (
      <SurfaceContext.Provider value={surface}>
        <div
          className="relative overflow-hidden"
          style={{
            background,
            color: surface.fg,
            border,
            borderRadius: ds.radius.xl,
            boxShadow: tone === "outline" ? "none" : ds.shadows.sm,
          }}
        >
          <Texture url={textureUrl} opacity={surface.onColor ? 0.14 : 0.1} />
          <div
            className="relative z-10 flex flex-col"
            style={{ padding: pad, gap: GAP[props.gap || "md"] }}
          >
            {renderChildren(props.children, renderNode)}
          </div>
        </div>
      </SurfaceContext.Provider>
    );
  },
});

// ============================================================================
// Row / Grid — layout primitives that size to their container, not the viewport
// ============================================================================

export const Row = defineComponent({
  name: "Row",
  description:
    "Horizontal layout. Use for label + value lines, crest + name, badge groups. justify=\"between\" pushes items to both edges.",
  props: z.object({
    children: z.array(z.any()),
    justify: z.enum(["start", "center", "end", "between"]).optional(),
    align: z.enum(["start", "center", "end", "stretch"]).optional(),
    gap: z.enum(["none", "xs", "sm", "md", "lg", "xl"]).optional(),
    wrap: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => {
    const justify =
      props.justify === "between"
        ? "space-between"
        : props.justify === "center"
        ? "center"
        : props.justify === "end"
        ? "flex-end"
        : "flex-start";
    const align =
      props.align === "start"
        ? "flex-start"
        : props.align === "end"
        ? "flex-end"
        : props.align === "stretch"
        ? "stretch"
        : "center";
    return (
      <div
        className="flex min-w-0"
        style={{
          justifyContent: justify,
          alignItems: align,
          gap: GAP[props.gap || "sm"],
          flexWrap: props.wrap ? "wrap" : "nowrap",
        }}
      >
        {(props.children || []).map((child, idx) => (
          <div key={idx} className="min-w-0">
            {renderNode(child)}
          </div>
        ))}
      </div>
    );
  },
});

export const Grid = defineComponent({
  name: "Grid",
  description:
    "Equal-width columns (2, 3 or 4) that hold on mobile widths. Use for stat tiles, player cards, media cards side by side.",
  props: z.object({
    children: z.array(z.any()),
    cols: z.number().optional().describe("2, 3 or 4; default 2"),
    gap: z.enum(["none", "xs", "sm", "md", "lg", "xl"]).optional(),
  }),
  component: ({ props, renderNode }) => {
    const cols = Math.min(4, Math.max(1, Math.round(props.cols || 2)));
    return (
      <div
        className="grid w-full"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap: GAP[props.gap || "md"],
        }}
      >
        {(props.children || []).map((child, idx) => (
          <div key={idx} className="min-w-0">
            {renderNode(child)}
          </div>
        ))}
      </div>
    );
  },
});

// ============================================================================
// Text — every type style is a design-system role
// ============================================================================

export const Text = defineComponent({
  name: "Text",
  description:
    "Typography primitive. role picks the type style from the design system: display/h1/h2/h3/title use the display face; number is a big tabular stat; overline is a small uppercase label.",
  props: z.object({
    content: z.string(),
    role: z
      .enum(["display", "h1", "h2", "h3", "title", "body", "small", "caption", "overline", "number"])
      .optional(),
    tone: z.enum([...TONES, "supporting", "muted"]).optional(),
    align: z.enum(["left", "center", "right"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const role = props.role || "body";

    let style: React.CSSProperties;
    switch (role) {
      case "display":
        style = { ...displayStyle(ds, "48px"), lineHeight: 0.95 };
        break;
      case "h1":
        style = { ...displayStyle(ds, ds.fontSize.h1), lineHeight: 1 };
        break;
      case "h2":
        style = { ...displayStyle(ds, ds.fontSize.h2), lineHeight: 1.05 };
        break;
      case "h3":
        style = { ...displayStyle(ds, ds.fontSize.h3), lineHeight: 1.1 };
        break;
      case "title":
        style = { ...displayStyle(ds, ds.fontSize.h5), lineHeight: 1.15 };
        break;
      case "number":
        style = {
          ...displayStyle(ds, ds.fontSize.h1),
          lineHeight: 1,
          fontVariantNumeric: "tabular-nums",
        };
        break;
      case "small":
        style = { fontFamily: ds.fonts.body, fontSize: ds.fontSize.body6, lineHeight: 1.45 };
        break;
      case "caption":
        style = { fontFamily: ds.fonts.body, fontSize: ds.fontSize.sub7, lineHeight: 1.4 };
        break;
      case "overline":
        style = {
          fontFamily: ds.fonts.sans,
          fontSize: ds.fontSize.sub7,
          fontWeight: 700,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          lineHeight: 1.2,
        };
        break;
      default:
        style = { fontFamily: ds.fonts.body, fontSize: ds.fontSize.body5, lineHeight: 1.5 };
    }

    let color = surface.fg;
    let opacity = 1;
    const tone = props.tone || (role === "overline" || role === "caption" ? "muted" : "default");
    if (tone === "muted") {
      if (surface.onColor) opacity = 0.75;
      else color = ds.colors.baseNeutralContent2;
    } else if (tone === "supporting") {
      if (surface.onColor) opacity = 0.9;
      else color = ds.colors.baseWhiteFocus;
    } else if (tone !== "default" && !surface.onColor) {
      color = toneColor(ds, tone);
    }

    return (
      <div style={{ ...style, color, opacity, textAlign: props.align || "left" }}>
        {props.content}
      </div>
    );
  },
});

// ============================================================================
// Badge
// ============================================================================

export const Badge = defineComponent({
  name: "Badge",
  description:
    "Small status label. tone=\"live\" shows a pulsing live indicator. variant: solid (default), soft, outline.",
  props: z.object({
    label: z.string(),
    tone: z.enum([...TONES, "live"]).optional(),
    variant: z.enum(["solid", "soft", "outline"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const isLive = props.tone === "live";
    const tone = isLive ? "error" : props.tone || "brand";
    const base =
      tone === "default" || tone === "neutral" ? ds.colors.surfaceHigh : toneColor(ds, tone);
    const variant = props.variant || "solid";

    let style: React.CSSProperties;
    if (surface.onColor) {
      style = {
        backgroundColor: variant === "outline" ? "transparent" : surface.border,
        color: surface.fg,
        border: `1px solid ${surface.border}`,
      };
    } else if (variant === "soft") {
      style = {
        backgroundColor: toneSoft(ds, tone),
        color: tone === "default" || tone === "neutral" ? ds.colors.surfaceContent : base,
        border: "1px solid transparent",
      };
    } else if (variant === "outline") {
      style = {
        backgroundColor: "transparent",
        color: tone === "default" || tone === "neutral" ? ds.colors.surfaceContent : base,
        border: `1px solid ${base}`,
      };
    } else {
      style = {
        backgroundColor: base,
        color: tone === "warning" ? ds.colors.baseBlack : ds.colors.baseWhite,
        border: "1px solid transparent",
      };
    }

    return (
      <span
        className="inline-flex h-[22px] shrink-0 items-center gap-1.5 px-2.5 whitespace-nowrap uppercase"
        style={{
          ...style,
          borderRadius: ds.radius.sm,
          fontFamily: ds.fonts.sans,
          fontSize: ds.fontSize.sub7,
          fontWeight: 700,
          letterSpacing: "0.05em",
        }}
      >
        {isLive && (
          <span className="relative flex h-1.5 w-1.5">
            <span
              className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
              style={{ backgroundColor: "currentColor" }}
            />
            <span
              className="relative inline-flex h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: "currentColor" }}
            />
          </span>
        )}
        {props.label}
      </span>
    );
  },
});

// ============================================================================
// Crest — entity logo with optional name
// ============================================================================

export const Crest = defineComponent({
  name: "Crest",
  description:
    "Entity logo/crest resolved from the design system, optionally with its name. Never pass image URLs for entities — pass the entity key.",
  props: z.object({
    entity: z.string(),
    size: z.enum(["sm", "md", "lg", "xl"]).optional(),
    label: z.enum(["none", "short", "full"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const entity = ds.resolveEntity(props.entity);
    const px = props.size === "sm" ? 24 : props.size === "lg" ? 48 : props.size === "xl" ? 72 : 32;
    const label =
      props.label === "short"
        ? entity?.short || props.entity
        : props.label === "full"
        ? entity?.name || props.entity
        : null;
    return (
      <span className="inline-flex min-w-0 items-center gap-2">
        <EntityLogo entity={entity} label={props.entity} size={px} />
        {label && (
          <span
            className="truncate"
            style={{
              ...displayStyle(ds, px >= 48 ? ds.fontSize.h4 : ds.fontSize.h6),
              color: surface.fg,
              lineHeight: 1.1,
            }}
          >
            {label}
          </span>
        )}
      </span>
    );
  },
});

// ============================================================================
// Image
// ============================================================================

export const Image = defineComponent({
  name: "Image",
  description:
    "Image by design-system asset key or https URL, cropped to a ratio. Renders a branded placeholder when the source is missing.",
  props: z.object({
    src: z.string(),
    ratio: z.enum(["16:9", "4:3", "1:1", "3:4"]).optional(),
    caption: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const url = ds.resolveAsset(props.src);
    const [failed, setFailed] = useState(false);
    const ratio =
      props.ratio === "4:3" ? "4 / 3" : props.ratio === "1:1" ? "1 / 1" : props.ratio === "3:4" ? "3 / 4" : "16 / 9";
    return (
      <figure className="m-0">
        <div
          className="relative w-full overflow-hidden"
          style={{
            aspectRatio: ratio,
            borderRadius: ds.radius.lg,
            backgroundColor: ds.colors.surfaceOverlay,
          }}
        >
          {url && !failed ? (
            <img
              src={url}
              alt={props.caption || ""}
              onError={() => setFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <Texture url={ds.roleAsset("heroTexture") || ds.roleAsset("texture")} opacity={0.35} />
          )}
        </div>
        {props.caption && (
          <figcaption
            className="mt-1.5"
            style={{ fontSize: ds.fontSize.body6, color: ds.colors.baseNeutralContent2 }}
          >
            {props.caption}
          </figcaption>
        )}
      </figure>
    );
  },
});

// ============================================================================
// Divider
// ============================================================================

export const Divider = defineComponent({
  name: "Divider",
  description: "Hairline separator, optionally with a centred overline label.",
  props: z.object({ label: z.string().optional() }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const line = <div className="h-px flex-1" style={{ backgroundColor: surface.onColor ? surface.border : ds.colors.borderStrong }} />;
    if (!props.label) return <div className="flex w-full">{line}</div>;
    return (
      <div className="flex w-full items-center gap-3">
        {line}
        <span
          className="uppercase"
          style={{
            fontSize: ds.fontSize.sub7,
            fontWeight: 700,
            letterSpacing: "0.06em",
            color: surface.muted,
            opacity: surface.onColor ? 0.75 : 1,
          }}
        >
          {props.label}
        </span>
        {line}
      </div>
    );
  },
});

// ============================================================================
// Button / Chips — follow-up actions
// ============================================================================

function useButtonStyle(variant: string | undefined): React.CSSProperties {
  const ds = useDS();
  const surface = useSurface();
  const base: React.CSSProperties = {
    borderRadius: ds.radius.pill,
    fontFamily: ds.fonts.sans,
    fontSize: ds.fontSize.sub6,
    fontWeight: 700,
    letterSpacing: "0.04em",
  };
  if (surface.onColor) {
    return variant === "outline" || variant === "ghost"
      ? { ...base, backgroundColor: "transparent", color: surface.fg, border: `1px solid ${surface.border}` }
      : { ...base, backgroundColor: surface.fg, color: ds.colors.baseBlack, border: "1px solid transparent", mixBlendMode: "normal" };
  }
  switch (variant) {
    case "secondary":
      return { ...base, backgroundColor: ds.colors.surfaceHigh, color: ds.colors.surfaceContent, border: "1px solid transparent" };
    case "outline":
      return { ...base, backgroundColor: "transparent", color: ds.colors.surfaceContent, border: `1px solid ${ds.colors.borderStrong}` };
    case "ghost":
      return { ...base, backgroundColor: "transparent", color: ds.colors.brandPrimary, border: "1px solid transparent" };
    case "gradient":
      return { ...base, background: ds.gradients.horiz1, color: ds.colors.baseWhite, border: "1px solid transparent", boxShadow: ds.shadows.primary };
    default:
      return { ...base, backgroundColor: ds.colors.brandPrimary, color: ds.colors.baseWhite, border: "1px solid transparent" };
  }
}

export const Button = defineComponent({
  name: "Button",
  description:
    "Call to action. Give prompt to send a follow-up request to the assistant when tapped (drill-downs, \"show squad\", \"compare\"), or url to open a link. variant: primary, secondary, outline, ghost, gradient.",
  props: z.object({
    label: z.string(),
    prompt: z.string().optional().describe("Follow-up message sent to the assistant on tap"),
    url: z.string().optional(),
    variant: z.enum(["primary", "secondary", "outline", "ghost", "gradient"]).optional(),
    full: z.boolean().optional().describe("Stretch to full width"),
  }),
  component: ({ props }) => {
    const followUp = useFollowUp();
    const style = useButtonStyle(props.variant);
    const className = `inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 px-4 uppercase whitespace-nowrap transition hover:opacity-90 active:scale-[0.98] ${
      props.full ? "w-full" : ""
    }`;
    if (props.url && /^https?:\/\//i.test(props.url)) {
      return (
        <a href={props.url} target="_blank" rel="noopener noreferrer" className={className} style={style}>
          {props.label}
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      );
    }
    return (
      <button
        type="button"
        className={className}
        style={style}
        onClick={() => props.prompt && followUp?.(props.prompt)}
      >
        {props.label}
      </button>
    );
  },
});

export const Chips = defineComponent({
  name: "Chips",
  description:
    "Row of tappable follow-up suggestions. Put one at the end of most answers so the user can explore further with one tap.",
  props: z.object({
    items: z.array(z.object({ label: z.string(), prompt: z.string() })),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const followUp = useFollowUp();
    return (
      <div className="flex flex-wrap gap-2">
        {(props.items || []).map((item, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => followUp?.(item.prompt || item.label)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 px-3 transition hover:opacity-85 active:scale-[0.98]"
            style={{
              backgroundColor: ds.colors.surfaceOverlay,
              border: `1px solid ${ds.colors.borderStrong}`,
              borderRadius: ds.radius.pill,
              color: ds.colors.surfaceContent,
              fontFamily: ds.fonts.sans,
              fontSize: ds.fontSize.sub6,
              fontWeight: 600,
            }}
          >
            {item.label}
            <ChevronRight className="h-3 w-3" style={{ color: ds.colors.brandPrimary }} />
          </button>
        ))}
      </div>
    );
  },
});

// ============================================================================
// Scoreboard — head-to-head hero
// ============================================================================

export const Scoreboard = defineComponent({
  name: "Scoreboard",
  description:
    "Head-to-head hero for a match, duel or A-vs-B comparison: two entities with large crests, a big score (or kick-off time when there is no score), a status badge and optional scorer lists. state: upcoming, live, final.",
  props: z.object({
    home: z.string().describe("Entity key"),
    away: z.string().describe("Entity key"),
    homeScore: strNum.optional(),
    awayScore: strNum.optional(),
    state: z.enum(["upcoming", "live", "final"]).optional(),
    status: z.string().optional().describe("Badge text, e.g. \"67'\", \"FT\", \"Sun 14:00\""),
    meta: z.string().optional().describe("One line under the score: venue · competition"),
    homeEvents: z.array(z.string()).optional().describe("e.g. [\"Shaw 23'\", \"Hemp 58'\"]"),
    awayEvents: z.array(z.string()).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const home = ds.resolveEntity(props.home);
    const away = ds.resolveEntity(props.away);
    const [homeColor, awayColor] = pairColors(ds, home, away);
    const hasScore = !!txt(props.homeScore).trim() && !!txt(props.awayScore).trim();
    const state = props.state || (hasScore ? "final" : "upcoming");

    const Side = ({ entity, raw, color }: { entity: typeof home; raw: string; color: string }) => (
      <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
        <EntityLogo entity={entity} label={raw} size={60} />
        <div
          className="w-full truncate"
          style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent, lineHeight: 1.1 }}
        >
          {entity?.name || raw}
        </div>
        <div className="h-[3px] w-8" style={{ backgroundColor: color, borderRadius: ds.radius.pill }} />
      </div>
    );

    const events = (list: string[] | undefined, align: "left" | "right") =>
      (list || []).map((e, idx) => (
        <div
          key={idx}
          className={`flex items-center gap-1.5 ${align === "right" ? "flex-row-reverse text-right" : ""}`}
          style={{ fontSize: ds.fontSize.body6, color: ds.colors.baseWhiteFocus }}
        >
          <Goal className="h-3 w-3 shrink-0" style={{ color: ds.colors.baseNeutralContent2 }} />
          <span className="truncate">{e}</span>
        </div>
      ));

    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius["2xl"],
          boxShadow: ds.shadows.md,
        }}
      >
        {/* Club-colour glow from each side, kept subtle so type stays readable */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background: `linear-gradient(90deg, ${homeColor} 0%, transparent 38%, transparent 62%, ${awayColor} 100%)`,
            opacity: 0.22,
          }}
        />
        <Texture url={ds.roleAsset("texture")} opacity={0.08} />

        <div className="relative z-10 flex flex-col items-center gap-3 px-4 pt-4 pb-4">
          {(props.status || state === "live") && (
            <span
              className="inline-flex h-[22px] items-center gap-1.5 px-2.5 uppercase"
              style={{
                backgroundColor: state === "live" ? ds.colors.statusError : ds.colors.surfaceHigh,
                color: ds.colors.baseWhite,
                borderRadius: ds.radius.sm,
                fontSize: ds.fontSize.sub7,
                fontWeight: 700,
                letterSpacing: "0.05em",
              }}
            >
              {state === "live" && (
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
                </span>
              )}
              {state === "live" ? `Live${props.status ? ` · ${props.status}` : ""}` : props.status}
            </span>
          )}

          <div className="flex w-full items-center gap-2">
            <Side entity={home} raw={props.home} color={homeColor} />
            <div className="flex shrink-0 flex-col items-center px-1">
              {hasScore ? (
                <div
                  className="flex items-center gap-2 tabular-nums"
                  style={{ ...displayStyle(ds, "52px"), color: ds.colors.surfaceContent, lineHeight: 1 }}
                >
                  <span>{props.homeScore}</span>
                  <span style={{ color: ds.colors.baseNeutral, fontSize: "32px" }}>–</span>
                  <span>{props.awayScore}</span>
                </div>
              ) : (
                <div
                  style={{ ...displayStyle(ds, ds.fontSize.h1), color: ds.colors.baseNeutralContent2, lineHeight: 1 }}
                >
                  VS
                </div>
              )}
            </div>
            <Side entity={away} raw={props.away} color={awayColor} />
          </div>

          {((props.homeEvents && props.homeEvents.length > 0) ||
            (props.awayEvents && props.awayEvents.length > 0)) && (
            <div
              className="grid w-full grid-cols-2 gap-4 pt-3"
              style={{ borderTop: `1px solid ${ds.colors.borderStrong}` }}
            >
              <div className="flex flex-col gap-1">{events(props.homeEvents, "left")}</div>
              <div className="flex flex-col gap-1">{events(props.awayEvents, "right")}</div>
            </div>
          )}

          {props.meta && (
            <div
              className="text-center"
              style={{ fontSize: ds.fontSize.body6, color: ds.colors.baseNeutralContent2 }}
            >
              {props.meta}
            </div>
          )}
        </div>
      </div>
    );
  },
});

// ============================================================================
// StatCompare — two-sided comparison bars
// ============================================================================

export const StatCompare = defineComponent({
  name: "StatCompare",
  description:
    "Two-sided comparison bars for A-vs-B stats (possession, shots, xG, passes, any paired metric). Prefer this over a table whenever two sides are compared. Bars are coloured by each entity.",
  props: z.object({
    rows: z.array(
      z.object({
        label: z.string(),
        home: strNum.describe("Display value, e.g. \"58%\" or \"11\""),
        away: strNum,
        lowerWins: z.boolean().optional().describe("true when the smaller number is the better one (goals conceded, fouls, errors)"),
      })
    ),
    home: z.string().optional().describe("Entity key"),
    away: z.string().optional().describe("Entity key"),
    title: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const home = ds.resolveEntity(props.home);
    const away = ds.resolveEntity(props.away);
    const [homeColor, awayColor] = pairColors(ds, home, away);

    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        {(props.title || home || away) && (
          <div
            className="flex items-center justify-between gap-3 px-4 py-3"
            style={{ backgroundColor: ds.colors.surfaceHigh }}
          >
            <span className="inline-flex w-16 items-center gap-1.5">
              {(home || props.home) && <EntityLogo entity={home} label={props.home} size={24} />}
              <span style={{ fontSize: ds.fontSize.sub6, fontWeight: 700, color: ds.colors.surfaceContent }}>
                {home?.short || ""}
              </span>
            </span>
            <span
              className="truncate text-center uppercase"
              style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent }}
            >
              {props.title || ""}
            </span>
            <span className="inline-flex w-16 items-center justify-end gap-1.5">
              <span style={{ fontSize: ds.fontSize.sub6, fontWeight: 700, color: ds.colors.surfaceContent }}>
                {away?.short || ""}
              </span>
              {(away || props.away) && <EntityLogo entity={away} label={props.away} size={24} />}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-3.5 px-4 py-4">
          {(props.rows || []).map((row, idx) => {
            const h = toNumber(row.home);
            const a = toNumber(row.away);
            const total = h + a;
            const hPct = total > 0 ? Math.max(4, Math.min(96, (h / total) * 100)) : 50;
            const homeLeads = row.lowerWins ? h < a : h > a;
            const awayLeads = row.lowerWins ? a < h : a > h;
            return (
              <div key={idx} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className="w-14 tabular-nums"
                    style={{
                      ...displayStyle(ds, ds.fontSize.h5),
                      color: homeLeads ? ds.colors.surfaceContent : ds.colors.baseNeutralContent2,
                    }}
                  >
                    {row.home}
                  </span>
                  <span
                    className="truncate text-center uppercase"
                    style={{
                      fontSize: ds.fontSize.sub7,
                      fontWeight: 700,
                      letterSpacing: "0.06em",
                      color: ds.colors.baseNeutralContent2,
                    }}
                  >
                    {row.label}
                  </span>
                  <span
                    className="w-14 text-right tabular-nums"
                    style={{
                      ...displayStyle(ds, ds.fontSize.h5),
                      color: awayLeads ? ds.colors.surfaceContent : ds.colors.baseNeutralContent2,
                    }}
                  >
                    {row.away}
                  </span>
                </div>
                <div className="flex h-1.5 w-full gap-[3px]">
                  <div
                    className="h-full transition-[width] duration-700"
                    style={{
                      width: `${hPct}%`,
                      backgroundColor: homeColor,
                      opacity: awayLeads ? 0.45 : 1,
                      borderRadius: ds.radius.pill,
                    }}
                  />
                  <div
                    className="h-full flex-1"
                    style={{
                      backgroundColor: awayColor,
                      opacity: homeLeads ? 0.45 : 1,
                      borderRadius: ds.radius.pill,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  },
});

// ============================================================================
// FormGuide — result pills
// ============================================================================

export const FormGuide = defineComponent({
  name: "FormGuide",
  description:
    "Recent-results pills (W/D/L or any short codes), oldest to newest, optionally led by an entity crest. W uses success, L uses error, others neutral.",
  props: z.object({
    results: z.array(z.string()).describe("e.g. [\"W\",\"W\",\"D\",\"L\",\"W\"]"),
    entity: z.string().optional(),
    caption: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const entity = ds.resolveEntity(props.entity);
    return (
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {props.entity && <EntityLogo entity={entity} label={props.entity} size={28} />}
          <div className="min-w-0">
            {props.entity && (
              <div
                className="truncate"
                style={{ ...displayStyle(ds, ds.fontSize.h6), color: surface.fg, lineHeight: 1.1 }}
              >
                {entity?.name || props.entity}
              </div>
            )}
            {props.caption && (
              <div style={{ fontSize: ds.fontSize.body6, color: surface.muted, opacity: surface.onColor ? 0.75 : 1 }}>
                {props.caption}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {(props.results || []).map((r, idx) => {
            const code = String(r).trim().toUpperCase().slice(0, 2);
            const color =
              code === "W" ? ds.colors.statusSuccess : code === "L" ? ds.colors.statusError : ds.colors.baseNeutral;
            const isLatest = idx === (props.results || []).length - 1;
            return (
              <span
                key={idx}
                className="inline-flex h-[24px] w-[24px] items-center justify-center"
                style={{
                  borderRadius: ds.radius.circle,
                  backgroundColor: isLatest ? color : "transparent",
                  border: `1px solid ${color}`,
                  color: isLatest ? ds.colors.baseWhite : color,
                  fontSize: ds.fontSize.sub7,
                  fontWeight: 700,
                }}
              >
                {code}
              </span>
            );
          })}
        </div>
      </div>
    );
  },
});

// ============================================================================
// EventFeed — two-sided match / activity timeline
// ============================================================================

const EVENT_TYPES = ["goal", "yellow", "red", "sub", "var", "chance", "save", "whistle", "info"] as const;

export const EventFeed = defineComponent({
  name: "EventFeed",
  description:
    "Two-sided event timeline with type icons (goal, yellow, red, sub, var, chance, save, whistle, info). side=\"home\" renders left, \"away\" right, omitted renders centred. Use for match events and any A/B activity log.",
  props: z.object({
    events: z.array(
      z.object({
        minute: z.string().describe("e.g. \"23'\" or \"HT\""),
        type: z.enum(EVENT_TYPES),
        title: z.string(),
        detail: z.string().optional(),
        side: z.enum(["home", "away"]).optional(),
      })
    ),
    title: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();

    const icon = (type: string) => {
      const cls = "h-3.5 w-3.5";
      if (type === "yellow" || type === "red") {
        return (
          <span
            className="block h-3.5 w-2.5"
            style={{
              backgroundColor: type === "yellow" ? ds.colors.statusWarning : ds.colors.statusError,
              borderRadius: ds.radius.xs,
            }}
          />
        );
      }
      if (type === "goal") return <Goal className={cls} style={{ color: ds.colors.statusSuccess }} />;
      if (type === "sub") return <ArrowLeftRight className={cls} style={{ color: ds.colors.statusInfo }} />;
      if (type === "var") return <MonitorPlay className={cls} style={{ color: ds.colors.baseWhiteFocus }} />;
      if (type === "chance") return <Target className={cls} style={{ color: ds.colors.brandPrimary }} />;
      if (type === "save") return <Hand className={cls} style={{ color: ds.colors.baseWhiteFocus }} />;
      if (type === "whistle") return <Flag className={cls} style={{ color: ds.colors.baseNeutralContent2 }} />;
      return <Info className={cls} style={{ color: ds.colors.baseNeutralContent2 }} />;
    };

    const body = (e: { title: string; detail?: string; type: string }, align: "left" | "right" | "center") => (
      <div className={align === "right" ? "text-right" : align === "center" ? "text-center" : ""}>
        <div
          style={{
            fontSize: ds.fontSize.sub6,
            fontWeight: 700,
            color: e.type === "goal" ? ds.colors.surfaceContent : ds.colors.baseWhiteFocus,
            lineHeight: 1.25,
          }}
        >
          {e.title}
        </div>
        {e.detail && (
          <div style={{ fontSize: ds.fontSize.sub7, color: ds.colors.baseNeutralContent2, lineHeight: 1.35 }}>
            {e.detail}
          </div>
        )}
      </div>
    );

    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        {props.title && (
          <div
            className="px-4 py-3 uppercase"
            style={{
              ...displayStyle(ds, ds.fontSize.h6),
              backgroundColor: ds.colors.surfaceHigh,
              color: ds.colors.surfaceContent,
            }}
          >
            {props.title}
          </div>
        )}
        <div className="relative px-4 py-4">
          <div
            aria-hidden
            className="absolute top-4 bottom-4 left-1/2 w-px -translate-x-1/2"
            style={{ backgroundColor: ds.colors.borderStrong }}
          />
          <div className="relative flex flex-col gap-3.5">
            {(props.events || []).map((e, idx) => {
              const node = (
                <div className="z-10 flex shrink-0 flex-col items-center gap-1">
                  <span
                    className="inline-flex h-7 w-7 items-center justify-center"
                    style={{
                      borderRadius: ds.radius.circle,
                      backgroundColor: ds.colors.surfaceOverlay,
                      border: `1px solid ${e.type === "goal" ? ds.colors.statusSuccess : ds.colors.borderStrong}`,
                    }}
                  >
                    {icon(e.type)}
                  </span>
                </div>
              );
              const minute = (
                <span
                  className="tabular-nums"
                  style={{ ...displayStyle(ds, ds.fontSize.sub6), color: ds.colors.brandPrimary }}
                >
                  {e.minute}
                </span>
              );
              if (!e.side) {
                return (
                  <div key={idx} className="flex flex-col items-center gap-1">
                    {node}
                    <div
                      className="px-2 py-0.5"
                      style={{ backgroundColor: ds.colors.surfaceElevated }}
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        {minute}
                      </div>
                      {body(e, "center")}
                    </div>
                  </div>
                );
              }
              return (
                <div key={idx} className="grid grid-cols-[1fr_auto_1fr] items-start gap-2.5">
                  <div className="flex items-start justify-end gap-2 pt-1">
                    {e.side === "home" ? (
                      <>
                        {body(e, "right")}
                        {minute}
                      </>
                    ) : null}
                  </div>
                  {node}
                  <div className="flex items-start gap-2 pt-1">
                    {e.side === "away" ? (
                      <>
                        {minute}
                        {body(e, "left")}
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  },
});

// ============================================================================
// StatTiles — big-number grid with optional sparkline
// ============================================================================

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return null;
  const w = 64;
  const h = 20;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - ((v - min) / span) * (h - 4)}`)
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const StatTiles = defineComponent({
  name: "StatTiles",
  description:
    "Grid of big-number stat tiles (goals, apps, revenue…). Numbers use the display face; entity colours them in the entity's colour. Each tile may carry a sub-label, a trend delta and a sparkline. Use instead of several stacked KpiCards on mobile.",
  props: z.object({
    items: z.array(
      z.object({
        label: z.string(),
        value: strNum,
        sub: z.string().optional(),
        delta: z.string().optional().describe("e.g. \"+3\" or \"-12%\"; sign sets the colour"),
        spark: z.array(z.number()).optional(),
      })
    ),
    cols: z.number().optional().describe("2, 3 or 4; default fits the item count"),
    entity: z.string().optional(),
    tone: z.enum(TONES).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const items = props.items || [];
    const entity = ds.resolveEntity(props.entity);
    const n = items.length;
    const cols = Math.min(4, Math.max(1, Math.round(props.cols || (n === 4 ? 2 : n >= 3 ? 3 : n || 1))));
    // An entity colour that is too dark to read on a dark surface falls back to content colour.
    const accent = entity
      ? entity.isLight || !ds.isDark
        ? entity.bg
        : readableOnDark(entity.bg)
        ? entity.bg
        : ds.colors.surfaceContent
      : props.tone
      ? toneColor(ds, props.tone)
      : ds.colors.surfaceContent;

    return (
      <div
        className="relative grid overflow-hidden"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        <Texture url={ds.roleAsset("texture")} opacity={0.07} />
        {items.map((item, idx) => {
          const isNeg = /^\s*[-−]/.test(item.delta || "");
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          return (
            <div
              key={idx}
              className="relative z-10 flex flex-col items-center gap-1 px-2 py-4 text-center"
              style={{
                borderLeft: col > 0 ? `1px solid ${ds.colors.borderStrong}` : "none",
                borderTop: row > 0 ? `1px solid ${ds.colors.borderStrong}` : "none",
              }}
            >
              <div
                className="tabular-nums"
                style={{
                  ...displayStyle(ds, cols >= 4 ? ds.fontSize.h2 : cols === 3 ? "30px" : ds.fontSize.h1),
                  color: accent,
                  lineHeight: 1,
                }}
              >
                {item.value}
              </div>
              <div
                className="uppercase"
                style={{
                  fontSize: ds.fontSize.sub7,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  color: ds.colors.baseWhiteFocus,
                }}
              >
                {item.label}
              </div>
              {(item.sub || item.delta) && (
                <div className="flex items-center gap-1.5" style={{ fontSize: ds.fontSize.sub7 }}>
                  {item.delta && (
                    <span style={{ fontWeight: 700, color: isNeg ? ds.colors.statusError : ds.colors.statusSuccess }}>
                      {item.delta}
                    </span>
                  )}
                  {item.sub && <span style={{ color: ds.colors.baseNeutralContent2 }}>{item.sub}</span>}
                </div>
              )}
              {item.spark && item.spark.length > 1 && (
                <Sparkline values={item.spark} color={isNeg ? ds.colors.statusError : ds.colors.brandPrimary} />
              )}
            </div>
          );
        })}
      </div>
    );
  },
});

function readableOnDark(css: string): boolean {
  const m = css.match(/(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/);
  if (!m) return true;
  const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
  return lum > 0.3;
}

// ============================================================================
// Meter — progress bar or ring
// ============================================================================

export const Meter = defineComponent({
  name: "Meter",
  description:
    "Single-value progress: a labelled bar (default) or a ring. Use for pass accuracy, completion, win rate, quota, rating out of max.",
  props: z.object({
    label: z.string(),
    value: z.number(),
    max: z.number().optional().describe("Default 100"),
    display: z.string().optional().describe("Text shown as the value, e.g. \"87%\""),
    tone: z.enum(TONES).optional(),
    shape: z.enum(["bar", "ring"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const surface = useSurface();
    const max = props.max && props.max > 0 ? props.max : 100;
    const pct = Math.max(0, Math.min(100, (toNumber(props.value) / max) * 100));
    const color = props.tone && props.tone !== "default" ? toneColor(ds, props.tone) : ds.colors.brandPrimary;
    const display = props.display || `${Math.round(pct)}%`;
    const track = surface.onColor ? surface.border : ds.colors.surfaceHigh;

    if (props.shape === "ring") {
      const r = 30;
      const c = 2 * Math.PI * r;
      return (
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="relative h-[76px] w-[76px]">
            <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90">
              <circle cx="38" cy="38" r={r} fill="none" stroke={track} strokeWidth="6" />
              <circle
                cx="38"
                cy="38"
                r={r}
                fill="none"
                stroke={color}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={`${(pct / 100) * c} ${c}`}
              />
            </svg>
            <div
              className="absolute inset-0 flex items-center justify-center tabular-nums"
              style={{ ...displayStyle(ds, ds.fontSize.h5), color: surface.fg }}
            >
              {display}
            </div>
          </div>
          <div
            className="uppercase"
            style={{ fontSize: ds.fontSize.sub7, fontWeight: 700, letterSpacing: "0.06em", color: surface.muted }}
          >
            {props.label}
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span style={{ fontSize: ds.fontSize.sub6, fontWeight: 700, color: surface.fg }}>{props.label}</span>
          <span className="tabular-nums" style={{ ...displayStyle(ds, ds.fontSize.h6), color: surface.fg }}>
            {display}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden" style={{ backgroundColor: track, borderRadius: ds.radius.pill }}>
          <div
            className="h-full transition-[width] duration-700"
            style={{ width: `${pct}%`, backgroundColor: color, borderRadius: ds.radius.pill }}
          />
        </div>
      </div>
    );
  },
});

// ============================================================================
// BarList — ranked proportional bars
// ============================================================================

export const BarList = defineComponent({
  name: "BarList",
  description:
    "Ranked list where each row has a proportional bar: top scorers, most assists, revenue by plan, any ranking with one metric. Rows can carry an entity crest. The first row is emphasised.",
  props: z.object({
    items: z.array(
      z.object({
        label: z.string(),
        value: z.number(),
        sub: z.string().optional().describe("Secondary line, e.g. club name or position"),
        entity: z.string().optional(),
        display: z.string().optional().describe("Formatted value; defaults to the number"),
      })
    ),
    title: z.string().optional(),
    unit: z.string().optional().describe("Column label on the right, e.g. \"Goals\""),
    tone: z.enum(["brand", "brand2", "entity"]).optional().describe("\"entity\" colours each bar by its row entity"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const items = props.items || [];
    const max = Math.max(1, ...items.map((i) => toNumber(i.value)));
    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        {(props.title || props.unit) && (
          <div
            className="flex items-center justify-between gap-2 px-4 py-3"
            style={{ backgroundColor: ds.colors.surfaceHigh }}
          >
            <span className="uppercase" style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent }}>
              {props.title || ""}
            </span>
            {props.unit && (
              <span
                className="uppercase"
                style={{ fontSize: ds.fontSize.sub7, fontWeight: 700, letterSpacing: "0.06em", color: ds.colors.baseWhiteFocus }}
              >
                {props.unit}
              </span>
            )}
          </div>
        )}
        <div className="flex flex-col">
          {items.map((item, idx) => {
            const entity = ds.resolveEntity(item.entity);
            const barColor =
              props.tone === "entity" && entity
                ? readableOnDark(entity.bg) || !ds.isDark
                  ? entity.bg
                  : ds.colors.baseWhiteFocus
                : props.tone === "brand2"
                ? ds.colors.brandSecondary
                : ds.colors.brandPrimary;
            const pct = Math.max(3, (toNumber(item.value) / max) * 100);
            const first = idx === 0;
            return (
              <div
                key={idx}
                className="flex items-center gap-3 px-4 py-3"
                style={{
                  backgroundColor: first ? ds.colors.surfaceOverlay : "transparent",
                  borderTop: idx > 0 ? `1px solid ${ds.colors.borderSubtle}` : "none",
                }}
              >
                <span
                  className="w-5 shrink-0 text-center tabular-nums"
                  style={{
                    ...displayStyle(ds, first ? ds.fontSize.h4 : ds.fontSize.h6),
                    color: first ? ds.colors.brandPrimary : ds.colors.baseNeutralContent2,
                  }}
                >
                  {idx + 1}
                </span>
                {item.entity && <EntityLogo entity={entity} label={item.entity} size={first ? 32 : 26} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="truncate"
                      style={{
                        ...displayStyle(ds, first ? ds.fontSize.h5 : ds.fontSize.h6),
                        color: ds.colors.surfaceContent,
                        lineHeight: 1.15,
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      className="shrink-0 tabular-nums"
                      style={{
                        ...displayStyle(ds, first ? ds.fontSize.h3 : ds.fontSize.h5),
                        color: ds.colors.surfaceContent,
                        lineHeight: 1,
                      }}
                    >
                      {item.display || item.value}
                    </span>
                  </div>
                  {item.sub && (
                    <div style={{ fontSize: ds.fontSize.sub7, color: ds.colors.baseNeutralContent2 }}>{item.sub}</div>
                  )}
                  <div
                    className="mt-1.5 h-1 w-full overflow-hidden"
                    style={{ backgroundColor: ds.colors.surfaceHigh, borderRadius: ds.radius.pill }}
                  >
                    <div
                      className="h-full"
                      style={{ width: `${pct}%`, backgroundColor: barColor, borderRadius: ds.radius.pill }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  },
});

// ============================================================================
// PlayerCard — person tile
// ============================================================================

export const PlayerCard = defineComponent({
  name: "PlayerCard",
  description:
    "Compact person tile on the entity's colour: shirt number, first/last name, role, optional photo and up to three stats. Use in a Carousel or Grid for squads, key players, award shortlists.",
  props: z.object({
    name: z.string(),
    entity: z.string().optional(),
    number: strNum.optional(),
    role: z.string().optional().describe("e.g. \"Forward\""),
    stats: z.array(z.object({ label: z.string(), value: strNum })).optional(),
    photo: z.string().optional().describe("Asset key or https URL"),
    badge: z.string().optional(),
    prompt: z.string().optional().describe("Follow-up sent when the card is tapped"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const followUp = useFollowUp();
    const entity = ds.resolveEntity(props.entity);
    const bg = entity ? entity.bg : ds.colors.brandPrimary;
    const fg = entity ? entity.text : ds.colors.baseWhite;
    const isLight = entity ? entity.isLight : false;
    const photoUrl = ds.resolveAsset(props.photo);
    const parts = String(props.name || "").trim().split(/\s+/);
    const last = parts.length > 1 ? parts.slice(1).join(" ") : parts[0];
    const first = parts.length > 1 ? parts[0] : "";
    const clickable = !!props.prompt && !!followUp;

    return (
      <div
        role={clickable ? "button" : undefined}
        onClick={clickable ? () => followUp?.(props.prompt as string) : undefined}
        className={`relative flex h-full flex-col overflow-hidden ${clickable ? "cursor-pointer transition hover:brightness-110" : ""}`}
        style={{
          borderRadius: ds.radius.xl,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          boxShadow: ds.shadows.sm,
          backgroundColor: ds.colors.surfaceElevated,
        }}
      >
        <div className="relative overflow-hidden px-3 pt-3 pb-3" style={{ backgroundColor: bg, color: fg, minHeight: 112 }}>
          <Texture url={ds.roleAsset(isLight ? "texture" : "textureOnBrand")} opacity={isLight ? 0.3 : 0.14} />
          {props.number && (
            <div
              aria-hidden
              className="pointer-events-none absolute -top-1 right-2 z-0 tabular-nums"
              style={{ ...displayStyle(ds, "72px"), color: fg, opacity: 0.18, lineHeight: 1 }}
            >
              {props.number}
            </div>
          )}
          {photoUrl && (
            <img
              src={photoUrl}
              alt=""
              className="pointer-events-none absolute right-0 bottom-0 z-10 h-[104px] w-auto object-contain"
            />
          )}
          <div className="relative z-20 flex h-full flex-col justify-between gap-5">
            <div className="flex items-center justify-between gap-2">
              <EntityLogo entity={entity} label={props.entity} size={24} />
              {props.badge && (
                <span
                  className="inline-flex h-[20px] items-center px-2 uppercase"
                  style={{
                    backgroundColor: isLight ? ds.colors.overlayBlack : ds.colors.overlayWhite,
                    color: fg,
                    borderRadius: ds.radius.sm,
                    fontSize: ds.fontSize.sub7,
                    fontWeight: 700,
                    letterSpacing: "0.05em",
                  }}
                >
                  {props.badge}
                </span>
              )}
            </div>
            <div className="max-w-[78%]">
              {first && (
                <div style={{ fontSize: ds.fontSize.body6, color: fg, opacity: 0.9, lineHeight: 1.1 }}>{first}</div>
              )}
              <div
                className="truncate"
                style={{ ...displayStyle(ds, ds.fontSize.h4), color: fg, lineHeight: 1.05 }}
              >
                {last}
              </div>
              {props.role && (
                <div
                  className="mt-0.5 uppercase"
                  style={{ fontSize: ds.fontSize.sub7, fontWeight: 700, letterSpacing: "0.05em", color: fg, opacity: 0.8 }}
                >
                  {props.number ? `#${props.number} · ` : ""}
                  {props.role}
                </div>
              )}
            </div>
          </div>
        </div>
        {props.stats && props.stats.length > 0 && (
          <div
            className="grid flex-1"
            style={{ gridTemplateColumns: `repeat(${Math.min(3, props.stats.length)}, minmax(0, 1fr))` }}
          >
            {props.stats.slice(0, 3).map((s, idx) => (
              <div
                key={idx}
                className="flex flex-col items-center gap-0.5 px-1 py-2.5 text-center"
                style={{ borderLeft: idx > 0 ? `1px solid ${ds.colors.borderStrong}` : "none" }}
              >
                <span className="tabular-nums" style={{ ...displayStyle(ds, ds.fontSize.h5), color: ds.colors.surfaceContent, lineHeight: 1 }}>
                  {s.value}
                </span>
                <span
                  className="uppercase"
                  style={{ fontSize: "9px", fontWeight: 700, letterSpacing: "0.05em", color: ds.colors.baseNeutralContent2 }}
                >
                  {s.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// Tabs — client-side switching, no model call
// ============================================================================

export const Tab = defineComponent({
  name: "Tab",
  description: "One panel of a Tabs group. Only valid inside Tabs.",
  props: z.object({
    label: z.string(),
    children: z.array(z.any()),
  }),
  component: ({ props, renderNode }) => (
    <div className="flex flex-col gap-3">{renderChildren(props.children, renderNode)}</div>
  ),
});

export const Tabs = defineComponent({
  name: "Tabs",
  description:
    "Switchable panels the user flips between instantly (no new request): Overview/Stats/Lineups, Home/Away, WSL/WSL2, This week/Next week. Each item is a Tab(label, children). Use whenever an answer has two or more parallel views.",
  props: z.object({
    items: z.array(z.any()).describe("Tab components"),
    variant: z.enum(["pills", "underline"]).optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const [active, setActive] = useState(0);
    const tabs = (props.items || []).filter(
      (t: any) => t && typeof t === "object" && t.props
    ) as Array<{ props: { label?: string; children?: unknown[] } }>;
    const current = tabs[Math.min(active, Math.max(0, tabs.length - 1))];
    const underline = props.variant === "underline";

    return (
      <div className="flex flex-col gap-3">
        <div
          className={`flex overflow-x-auto [scrollbar-width:none] ${underline ? "gap-5" : "gap-1 p-1"}`}
          style={
            underline
              ? { borderBottom: `1px solid ${ds.colors.borderStrong}` }
              : { backgroundColor: ds.colors.surfaceElevated, borderRadius: ds.radius.pill, border: `1px solid ${ds.colors.borderDefault}` }
          }
        >
          {tabs.map((t, idx) => {
            const on = idx === active;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setActive(idx)}
                className={`cursor-pointer whitespace-nowrap uppercase transition ${
                  underline ? "pb-2.5" : "h-8 flex-1 px-3.5"
                }`}
                style={
                  underline
                    ? {
                        ...displayStyle(ds, ds.fontSize.h6),
                        color: on ? ds.colors.surfaceContent : ds.colors.baseNeutralContent2,
                        borderBottom: `2px solid ${on ? ds.colors.brandPrimary : "transparent"}`,
                        marginBottom: -1,
                      }
                    : {
                        fontFamily: ds.fonts.sans,
                        fontSize: ds.fontSize.sub6,
                        fontWeight: 700,
                        letterSpacing: "0.04em",
                        borderRadius: ds.radius.pill,
                        backgroundColor: on ? ds.colors.brandPrimary : "transparent",
                        color: on ? ds.colors.baseWhite : ds.colors.baseWhiteFocus,
                      }
                }
              >
                {t.props.label || `Tab ${idx + 1}`}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-3">
          {current ? renderChildren(current.props.children, renderNode) : null}
        </div>
      </div>
    );
  },
});

// ============================================================================
// Carousel
// ============================================================================

export const Carousel = defineComponent({
  name: "Carousel",
  description:
    "Horizontal swipeable rail with snap and a peek of the next item. Use for 3+ similar cards (players, fixtures, news, clubs) instead of a long vertical stack.",
  props: z.object({
    children: z.array(z.any()),
    size: z.enum(["sm", "md", "lg"]).optional().describe("Item width: sm 150px, md 220px, lg 300px"),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const ref = useRef<HTMLDivElement | null>(null);
    const width = props.size === "sm" ? 150 : props.size === "lg" ? 300 : 220;
    const scroll = (dir: number) =>
      ref.current?.scrollBy({ left: dir * (width + 12), behavior: "smooth" });
    const arrow = (dir: number) => (
      <button
        type="button"
        aria-label={dir < 0 ? "Previous" : "Next"}
        onClick={() => scroll(dir)}
        className="absolute top-1/2 z-20 hidden h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center group-hover:flex"
        style={{
          [dir < 0 ? "left" : "right"]: 4,
          borderRadius: ds.radius.circle,
          backgroundColor: ds.colors.overlayBlackStrong,
          color: ds.colors.baseWhite,
          border: `1px solid ${ds.colors.borderStrong}`,
        }}
      >
        {dir < 0 ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>
    );
    return (
      <div className="group relative -mx-4">
        {arrow(-1)}
        {arrow(1)}
        <div
          ref={ref}
          className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
        >
          {(props.children || []).map((child, idx) => (
            <div key={idx} className="shrink-0 snap-start" style={{ width }}>
              {renderNode(child)}
            </div>
          ))}
        </div>
      </div>
    );
  },
});

// ============================================================================
// Collapse
// ============================================================================

export const Collapse = defineComponent({
  name: "Collapse",
  description:
    "Expandable section. Put secondary detail (full squad, methodology, older results) inside so the first view stays focused.",
  props: z.object({
    title: z.string(),
    children: z.array(z.any()),
    open: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const [open, setOpen] = useState(!!props.open);
    return (
      <div
        className="overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
        }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="uppercase" style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent }}>
            {props.title}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
            style={{ color: ds.colors.baseNeutralContent2 }}
          />
        </button>
        {open && (
          <div
            className="flex flex-col gap-3 px-4 pt-3 pb-4"
            style={{ borderTop: `1px solid ${ds.colors.borderStrong}` }}
          >
            {renderChildren(props.children, renderNode)}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// Poll — local voting, no model call
// ============================================================================

export const Poll = defineComponent({
  name: "Poll",
  description:
    "Tap-to-vote poll that reveals result bars locally (no new request). Use for player of the match, predictions, \"who wins?\", preference questions. votes are the starting counts; omit them to show only the user's pick.",
  props: z.object({
    question: z.string(),
    options: z.array(
      z.object({
        label: z.string(),
        entity: z.string().optional(),
        votes: z.number().optional(),
      })
    ),
    footnote: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [picked, setPicked] = useState<number | null>(null);
    const options = props.options || [];
    const hasVotes = options.some((o) => typeof o.votes === "number" && o.votes > 0);
    const totals = options.map((o, idx) => toNumber(o.votes) + (picked === idx ? 1 : 0));
    const sum = totals.reduce((a, b) => a + b, 0) || 1;

    return (
      <div
        className="relative overflow-hidden p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div style={{ ...displayStyle(ds, ds.fontSize.h4), color: ds.colors.surfaceContent, lineHeight: 1.15 }}>
          {props.question}
        </div>
        <div className="mt-3.5 flex flex-col gap-2">
          {options.map((o, idx) => {
            const entity = ds.resolveEntity(o.entity);
            const on = picked === idx;
            const pct = Math.round((totals[idx] / sum) * 100);
            const revealed = picked !== null;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setPicked(idx)}
                className="relative flex h-12 w-full cursor-pointer items-center gap-2.5 overflow-hidden px-3 text-left transition active:scale-[0.99]"
                style={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  border: `1px solid ${on ? ds.colors.brandPrimary : ds.colors.borderStrong}`,
                  borderRadius: ds.radius.lg,
                }}
              >
                {revealed && hasVotes && (
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 transition-[width] duration-700"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: on ? ds.colors.overlayPrimary : ds.colors.overlayWhite,
                      opacity: on ? 1 : 0.35,
                    }}
                  />
                )}
                <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2.5">
                  {o.entity && <EntityLogo entity={entity} label={o.entity} size={26} />}
                  <span
                    className="truncate"
                    style={{ fontSize: ds.fontSize.sub5, fontWeight: 700, color: ds.colors.surfaceContent }}
                  >
                    {o.label}
                  </span>
                </span>
                <span className="relative z-10 flex shrink-0 items-center gap-2">
                  {revealed && hasVotes && (
                    <span className="tabular-nums" style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent }}>
                      {pct}%
                    </span>
                  )}
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center"
                    style={{
                      borderRadius: ds.radius.circle,
                      backgroundColor: on ? ds.colors.brandPrimary : "transparent",
                      border: `1px solid ${on ? ds.colors.brandPrimary : ds.colors.borderInverse}`,
                    }}
                  >
                    {on && <Check className="h-3 w-3" style={{ color: ds.colors.baseWhite }} />}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {(props.footnote || picked !== null) && (
          <div className="mt-3" style={{ fontSize: ds.fontSize.body6, color: ds.colors.baseNeutralContent2 }}>
            {picked !== null ? `Your pick: ${options[picked]?.label}. ` : ""}
            {props.footnote || ""}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// ScorePicker — stepper prediction
// ============================================================================

export const ScorePicker = defineComponent({
  name: "ScorePicker",
  description:
    "Score prediction with +/- steppers for two entities and a submit button that sends the prediction as a follow-up. Use for \"predict the score\" instead of a form with number inputs.",
  props: z.object({
    home: z.string().describe("Entity key"),
    away: z.string().describe("Entity key"),
    title: z.string().optional(),
    submitLabel: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const followUp = useFollowUp();
    const home = ds.resolveEntity(props.home);
    const away = ds.resolveEntity(props.away);
    const [h, setH] = useState(1);
    const [a, setA] = useState(1);
    const [locked, setLocked] = useState(false);

    const stepBtn = (onClick: () => void, icon: React.ReactNode, label: string) => (
      <button
        type="button"
        aria-label={label}
        disabled={locked}
        onClick={onClick}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center transition active:scale-95 disabled:cursor-default disabled:opacity-40"
        style={{
          borderRadius: ds.radius.circle,
          backgroundColor: ds.colors.surfaceHigh,
          color: ds.colors.surfaceContent,
        }}
      >
        {icon}
      </button>
    );

    const side = (entity: typeof home, raw: string, value: number, set: (n: number) => void) => (
      <div className="flex flex-1 flex-col items-center gap-2.5">
        <EntityLogo entity={entity} label={raw} size={44} />
        <div
          className="w-full truncate text-center"
          style={{ ...displayStyle(ds, ds.fontSize.h6), color: ds.colors.surfaceContent }}
        >
          {entity?.short || raw}
        </div>
        <div className="flex items-center gap-3">
          {stepBtn(() => set(Math.max(0, value - 1)), <Minus className="h-4 w-4" />, "Decrease")}
          <span
            className="w-8 text-center tabular-nums"
            style={{ ...displayStyle(ds, ds.fontSize.h1), color: ds.colors.surfaceContent, lineHeight: 1 }}
          >
            {value}
          </span>
          {stepBtn(() => set(Math.min(15, value + 1)), <Plus className="h-4 w-4" />, "Increase")}
        </div>
      </div>
    );

    const submit = () => {
      setLocked(true);
      followUp?.(
        `My prediction: ${home?.name || props.home} ${h}-${a} ${away?.name || props.away}`
      );
    };

    return (
      <div
        className="relative overflow-hidden p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        <Texture url={ds.roleAsset("texture")} opacity={0.07} />
        <div className="relative z-10">
          {props.title && (
            <div
              className="mb-4 text-center"
              style={{ ...displayStyle(ds, ds.fontSize.h4), color: ds.colors.surfaceContent }}
            >
              {props.title}
            </div>
          )}
          <div className="flex items-start gap-2">
            {side(home, props.home, h, setH)}
            <div
              className="pt-[86px]"
              style={{ ...displayStyle(ds, ds.fontSize.h3), color: ds.colors.baseNeutral }}
            >
              –
            </div>
            {side(away, props.away, a, setA)}
          </div>
          <button
            type="button"
            disabled={locked}
            onClick={submit}
            className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 uppercase transition hover:opacity-90 disabled:cursor-default"
            style={{
              background: locked ? ds.colors.surfaceHigh : ds.gradients.horiz1,
              color: ds.colors.baseWhite,
              borderRadius: ds.radius.pill,
              boxShadow: locked ? "none" : ds.shadows.primary,
              fontSize: ds.fontSize.sub6,
              fontWeight: 700,
              letterSpacing: "0.04em",
            }}
          >
            {locked ? <Lock className="h-3.5 w-3.5" /> : null}
            {locked ? `Locked in ${h}-${a}` : props.submitLabel || "Lock in prediction"}
          </button>
        </div>
      </div>
    );
  },
});

// ============================================================================
// Countdown
// ============================================================================

export const Countdown = defineComponent({
  name: "Countdown",
  description:
    "Live ticking countdown to an ISO date-time (kick-off, deadline, launch). Only use when you know the exact target time.",
  props: z.object({
    target: z.string().describe("ISO 8601 date-time, e.g. \"2026-12-13T14:00:00Z\""),
    label: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const targetMs = useMemo(() => Date.parse(props.target), [props.target]);
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => {
      setNow(Date.now());
      const id = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(id);
    }, []);

    const valid = !Number.isNaN(targetMs);
    const diff = valid && now !== null ? Math.max(0, targetMs - now) : 0;
    const parts: Array<[string, number]> = [
      ["Days", Math.floor(diff / 86400000)],
      ["Hrs", Math.floor(diff / 3600000) % 24],
      ["Min", Math.floor(diff / 60000) % 60],
      ["Sec", Math.floor(diff / 1000) % 60],
    ];
    const done = valid && now !== null && diff === 0;

    return (
      <div
        className="relative overflow-hidden px-4 py-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.xl,
          boxShadow: ds.shadows.sm,
        }}
      >
        {props.label && (
          <div
            className="mb-3 text-center uppercase"
            style={{ fontSize: ds.fontSize.sub7, fontWeight: 700, letterSpacing: "0.06em", color: ds.colors.baseNeutralContent2 }}
          >
            {props.label}
          </div>
        )}
        {!valid || done ? (
          <div className="text-center" style={{ ...displayStyle(ds, ds.fontSize.h3), color: ds.colors.brandPrimary }}>
            {done ? "Underway" : "Time to be confirmed"}
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {parts.map(([label, value]) => (
              <div
                key={label}
                className="flex flex-col items-center gap-1 py-2.5"
                style={{ backgroundColor: ds.colors.surfaceOverlay, borderRadius: ds.radius.lg }}
              >
                <span
                  className="tabular-nums"
                  style={{ ...displayStyle(ds, ds.fontSize.h2), color: ds.colors.surfaceContent, lineHeight: 1 }}
                >
                  {now === null ? "--" : String(value).padStart(2, "0")}
                </span>
                <span
                  className="uppercase"
                  style={{ fontSize: "9px", fontWeight: 700, letterSpacing: "0.06em", color: ds.colors.baseNeutralContent2 }}
                >
                  {label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// Quote
// ============================================================================

export const Quote = defineComponent({
  name: "Quote",
  description: "Pull quote with attribution, accented in the entity's or brand colour.",
  props: z.object({
    text: z.string(),
    author: z.string().optional(),
    role: z.string().optional(),
    entity: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const entity = ds.resolveEntity(props.entity);
    const accent = entity && (readableOnDark(entity.bg) || !ds.isDark) ? entity.bg : ds.colors.brandPrimary;
    return (
      <div
        className="relative overflow-hidden py-4 pr-4 pl-5"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          borderRadius: ds.radius.lg,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
        }}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: accent }} />
        <QuoteIcon className="mb-2 h-5 w-5" style={{ color: accent }} />
        <div style={{ ...displayStyle(ds, ds.fontSize.h4), color: ds.colors.surfaceContent, lineHeight: 1.25 }}>
          {props.text}
        </div>
        {(props.author || props.role) && (
          <div className="mt-3 flex items-center gap-2">
            {props.entity && <EntityLogo entity={entity} label={props.entity} size={22} />}
            <span style={{ fontSize: ds.fontSize.sub6, fontWeight: 700, color: ds.colors.surfaceContent }}>
              {props.author}
            </span>
            {props.role && (
              <span style={{ fontSize: ds.fontSize.body6, color: ds.colors.baseNeutralContent2 }}>· {props.role}</span>
            )}
          </div>
        )}
      </div>
    );
  },
});

export const RICH_COMPONENTS = [
  Card,
  Row,
  Grid,
  Text,
  Badge,
  Crest,
  Image,
  Divider,
  Button,
  Chips,
  Scoreboard,
  StatCompare,
  FormGuide,
  EventFeed,
  StatTiles,
  Meter,
  BarList,
  PlayerCard,
  Tabs,
  Tab,
  Carousel,
  Collapse,
  Poll,
  ScorePicker,
  Countdown,
  Quote,
];
