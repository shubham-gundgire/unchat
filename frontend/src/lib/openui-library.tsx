"use client";

import "./instruments.css";
import "./quest.css";
import React, { useCallback, useContext, useEffect, useMemo, useState, useRef } from "react";
import { startSketchFinish } from "./sketch-finish";
import { APP_TOOL_NAMES, runAppTool } from "./api";
import { z } from "zod/v4";
import {
  createLibrary,
  useIsStreaming,
  defineComponent,
  Renderer,
} from "@openuidev/react-lang";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Info,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  Search,
  ArrowUpDown,
  FileText,
  Send,
  Play,
  MapPin,
  ChevronRight,
  ArrowUpRight,
} from "lucide-react";
import {
  type DesignSystem,
  FALLBACK_DESIGN_SYSTEM,
  resolveDesignSystem,
  loadDesignSystemFonts,
} from "./design-system";
import {
  DesignSystemContext,
  FollowUpContext,
  NestedStackContext,
  displayStyle,
  tierColor,
  toneColor,
  useDS,
} from "./openui-context";
import { RICH_COMPONENTS } from "./openui-rich";
import { SHELL_COMPONENTS, SHELL_NAMES } from "./openui-shells";
import { CANVAS_COMPONENTS, CANVAS_NAMES as CORE_CANVAS_NAMES, CanvasFormProvider, cleanClasses } from "./openui-canvas";
import { KITS, KIT_COMPONENTS, KIT_NAMES } from "./openui-kits";

// Kit components sit in a canvas card like any primitive.
const CANVAS_NAMES = new Set([...CORE_CANVAS_NAMES, ...KIT_NAMES]);
export { KITS };
import { ensureTokenRuntime } from "./tw-runtime";
import { FORMA_FUNCTIONS } from "./openui-functions";
import { SOUND_ACTIONS, runSoundAction } from "./kits/sound";

// ============================================================================
// 1. Stack (Root Canvas Container + Nested Flex/Grid Layout)
// ============================================================================

const Stack = defineComponent({
  name: "Stack",
  description: "Root canvas container or nested layout group.",
  props: z.object({
    children: z.array(z.any()),
    direction: z.enum(["col", "row", "grid2", "grid3"]).optional(),
    gap: z.enum(["sm", "md", "lg"]).optional(),
    width: z.enum(["mobile", "wide", "full"]).optional(),
  }),
  component: ({ props, renderNode }) => {
    const ds = useDS();
    const isNested = useContext(NestedStackContext);
    const streaming = useIsStreaming();
    const dir = props.direction || "col";
    const gapClass =
      props.gap === "sm" ? "gap-2.5" : props.gap === "lg" ? "gap-5" : "gap-4";

    const layoutClass =
      dir === "row"
        ? "flex flex-wrap items-stretch"
        : dir === "grid2"
        ? "grid grid-cols-1 @xs:grid-cols-2"
        : dir === "grid3"
        ? "grid grid-cols-1 @xs:grid-cols-2 @sm:grid-cols-3"
        : "flex flex-col";

    const inner = (
      <NestedStackContext.Provider value={true}>
        <div className={`${layoutClass} ${gapClass} w-full`}>
          {(props.children || []).map((child, idx) => (
            <React.Fragment key={idx}>{renderNode(child)}</React.Fragment>
          ))}
        </div>
      </NestedStackContext.Provider>
    );

    if (isNested) {
      return inner;
    }

    // Shells are complete cards with their own surface. An answer made only
    // of shells is drawn as-is, with no canvas frame around it.
    const kids = props.children || [];
    const typeOf = (k: unknown) => (k as { typeName?: string } | null)?.typeName || "";
    // Shells and canvas compositions are complete designs with their own
    // surface, so the root draws no frame around them. Only an answer built
    // from the older component set still gets the canvas frame below. While
    // an answer streams, a child may not have arrived yet; those are skipped.
    const selfFramed = (k: unknown) => SHELL_NAMES.has(typeOf(k)) || CANVAS_NAMES.has(typeOf(k));
    const present = kids.filter((k) => typeOf(k));
    const onlyShells =
      !isNested &&
      (present.length === 0
        ? streaming
        : present.some(selfFramed) && present.every((k) => selfFramed(k) || typeOf(k) === "Chips"));
    // The model sometimes leaves a canvas design as loose pieces under the
    // root instead of one card. They are given the design system's own card,
    // so they share a surface and a width instead of falling apart.
    const loose = present.filter((k) => CANVAS_NAMES.has(typeOf(k)));
    if (onlyShells && loose.length > 1) {
      const rootCls = cleanClasses(
        ds.roles.canvasRoot || "w-full max-w-[var(--card-w,350px)] overflow-hidden flex flex-col",
        ds
      );
      return (
        <div
          className="flex w-full flex-col items-start gap-4 font-sans"
          style={{ fontSize: "16px", lineHeight: 1.5, textAlign: "start" }}
        >
          {present.filter((k) => !CANVAS_NAMES.has(typeOf(k))).map((child, idx) => (
            <React.Fragment key={`s${idx}`}>{renderNode(child)}</React.Fragment>
          ))}
          <div className={rootCls}>{renderNode(loose)}</div>
        </div>
      );
    }
    if (onlyShells) {
      return (
        <div
          className="flex w-full flex-col items-start gap-4 font-sans"
          style={{ fontSize: "16px", lineHeight: 1.5, textAlign: "start" }}
        >
          {kids.map((child, idx) =>
            typeOf(child) === "Chips" ? (
              <div key={idx} className="w-full max-w-[var(--card-w,350px)]">
                {renderNode(child)}
              </div>
            ) : (
              <React.Fragment key={idx}>{renderNode(child)}</React.Fragment>
            )
          )}
        </div>
      );
    }

    const widthMode = props.width || (ds.isMobileFirst ? "mobile" : "wide");
    const maxWidth =
      widthMode === "mobile"
        ? "480px"
        : widthMode === "full"
        ? "100%"
        : "820px";

    return (
      <div
        className="@container w-full overflow-hidden"
        style={{
          maxWidth,
          backgroundColor: ds.colors.surfaceBase,
          color: ds.colors.surfaceContent,
          fontFamily: ds.fonts.sans,
          borderRadius: ds.radius.xl,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          boxShadow: ds.shadows.md,
          padding: "16px",
        }}
      >
        {inner}
      </div>
    );
  },
});

// ============================================================================
// 2. Header (Heavy Display Italic + Optional Competition Logo & Gradient Bar)
// ============================================================================

const Header = defineComponent({
  name: "Header",
  description: "Section heading with optional subtitle, tier badge, and logo.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    badge: z.string().optional(),
    tier: z.enum(["primary", "secondary", "neutral"]).optional(),
    logoKey: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const logoUrl = ds.resolveAsset(props.logoKey);
    const accent = tierColor(ds, props.tier);

    return (
      <div className="flex flex-col gap-2">
        {logoUrl && (
          <img
            src={logoUrl}
            alt={props.badge || props.title}
            className="h-7 w-auto shrink-0 self-start object-contain"
          />
        )}

        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2
              className="leading-tight tracking-tight"
              style={{
                ...displayStyle(ds, ds.fontSize.h2),
                color: ds.colors.surfaceContent,
              }}
            >
              {props.title}
            </h2>
            {props.subtitle && (
              <p
                className="mt-1"
                style={{
                  fontSize: ds.fontSize.body6,
                  color: ds.colors.baseNeutralContent2,
                }}
              >
                {props.subtitle}
              </p>
            )}
          </div>

          {props.badge && (
            <span
              className="inline-flex h-[22px] shrink-0 items-center px-2.5 text-[10px] font-bold tracking-[0.04em] uppercase"
              style={{
                backgroundColor: accent,
                color: ds.colors.surfaceContent,
                borderRadius: ds.radius.sm,
              }}
            >
              {props.badge}
            </span>
          )}
        </div>
      </div>
    );
  },
});

// ============================================================================
// 3. HeroBanner (Club / Brand Spotlight — Player Profile / Feature Hero)
// ============================================================================

const HeroBanner = defineComponent({
  name: "HeroBanner",
  description: "Full-bleed club or brand hero card with swirl backdrop and stats.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    eyebrow: z.string().optional(),
    club: z.string().optional(),
    bgImage: z.string().optional(),
    logoKey: z.string().optional(),
    details: z
      .array(z.object({ label: z.string(), value: z.string() }))
      .optional(),
    stats: z
      .array(z.object({ label: z.string(), value: z.string() }))
      .optional(),
    photoUrl: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const clubInfo = ds.resolveClub(props.club);
    const bg = clubInfo ? clubInfo.bg : ds.colors.brandPrimary;
    const fg = clubInfo ? clubInfo.text : ds.colors.surfaceContent;
    const isLightBg = clubInfo ? clubInfo.isLight : false;

    const swirlUrl = isLightBg
      ? ds.roleAsset("texture") || ds.resolveAsset(props.bgImage)
      : ds.resolveAsset(props.bgImage) || ds.roleAsset("textureOnBrand");
    // The hero sits on a brand or entity colour, where the full-colour brand
    // logo would clash. Swap it for the design system's single-colour mark.
    const askedLogo = ds.resolveAsset(props.logoKey);
    const requestedLogo =
      askedLogo && askedLogo === ds.roleAsset("brandLogo")
        ? ds.roleAsset("brandLogoOnColor") || askedLogo
        : askedLogo;
    // A light-on-dark mark disappears on a light entity colour. Use the
    // design system's light-surface mark, or a solid dark silhouette of the
    // same mark when it has none.
    const onLightLogo = isLightBg && requestedLogo ? ds.roleAsset("brandLogoOnLight") : null;
    const logoUrl = onLightLogo || requestedLogo;
    const logoSilhouette = isLightBg && !!requestedLogo && !onLightLogo;
    const photoUrl = ds.resolveAsset(props.photoUrl);
    const statsSwirl = ds.roleAsset("texture");
    const isShortJersey = !!props.eyebrow && props.eyebrow.trim().length <= 3;

    return (
      <div
        className="overflow-hidden"
        style={{
          borderRadius: ds.radius.xl,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          boxShadow: ds.shadows.sm,
        }}
      >
        {/* Top Club / Brand Hero Panel */}
        <div
          className="relative overflow-hidden p-5"
          style={{ backgroundColor: bg, color: fg }}
        >
          {swirlUrl && (
            <div
              className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
              style={{
                backgroundImage: `url('${swirlUrl}')`,
                opacity: isLightBg ? 0.3 : 0.12,
              }}
            />
          )}

          {logoUrl && (
            <div className="relative z-20 mb-3 flex justify-end">
              <img
                src={logoUrl}
                alt="Competition"
                className="h-7 w-auto object-contain"
                style={logoSilhouette ? { filter: "brightness(0)", opacity: 0.85 } : undefined}
              />
            </div>
          )}

          {photoUrl && (
            <div
              className="pointer-events-none absolute top-12 right-0 z-10 w-3/5 max-w-[230px]"
              style={{
                maskImage: "linear-gradient(to bottom, #000 70%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to bottom, #000 70%, transparent 100%)",
              }}
            >
              <img
                src={photoUrl}
                alt={props.title}
                className="h-auto w-full object-contain"
              />
            </div>
          )}

          <div className="relative z-20 max-w-[75%]">
            {props.eyebrow && (
              <div
                className={isShortJersey ? "mb-1 leading-none" : "mb-2 tracking-[0.06em] uppercase"}
                style={
                  isShortJersey
                    ? { ...displayStyle(ds, "56px"), color: fg }
                    : { fontSize: "11px", fontWeight: 700, color: fg, opacity: 0.85 }
                }
              >
                {props.eyebrow}
              </div>
            )}
            {props.subtitle && (
              <div
                className="leading-snug"
                style={{ fontSize: "18px", fontWeight: 400, color: fg, opacity: 0.92 }}
              >
                {props.subtitle}
              </div>
            )}
            <div
              className="mt-0.5 leading-none"
              style={{ ...displayStyle(ds, ds.fontSize.h1), color: fg }}
            >
              {props.title}
            </div>
          </div>

          {props.details && props.details.length > 0 && (
            <div
              className="relative z-20 mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 pt-3.5"
              style={{
                borderTop: `1px solid ${
                  isLightBg ? ds.colors.overlayBlack : ds.colors.overlayWhite
                }`,
              }}
            >
              {props.details.map((d, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span style={{ fontSize: ds.fontSize.body6, opacity: 0.8 }}>
                    {d.label}:
                  </span>
                  <span
                    className="uppercase"
                    style={{ ...displayStyle(ds, ds.fontSize.h5), color: fg }}
                  >
                    {d.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Dark Elevated Stats Grid */}
        {props.stats && props.stats.length > 0 && (
          <div
            className="relative overflow-hidden px-5 py-7"
            style={{ backgroundColor: ds.colors.surfaceElevated }}
          >
            {statsSwirl && (
              <div
                className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-10"
                style={{ backgroundImage: `url('${statsSwirl}')` }}
              />
            )}
            <div className="relative z-10 grid grid-cols-2 gap-x-4 gap-y-6">
              {props.stats.map((st, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center gap-1.5 text-center"
                >
                  <div
                    className="leading-none tabular-nums"
                    style={{
                      ...displayStyle(ds, ds.fontSize.h1),
                      color: clubInfo ? clubInfo.bg : ds.colors.brandPrimary,
                    }}
                  >
                    {st.value}
                  </div>
                  <div
                    className="leading-none font-bold"
                    style={{
                      fontSize: ds.fontSize.sub5,
                      color: ds.colors.surfaceContent,
                    }}
                  >
                    {st.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// 4. TextBlock
// ============================================================================

const TextBlock = defineComponent({
  name: "TextBlock",
  description: "Concise prose block mapped to design system text tokens.",
  props: z.object({
    content: z.string(),
    tone: z.enum(["default", "supporting", "muted", "quiet"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const color =
      props.tone === "supporting"
        ? ds.colors.baseWhiteFocus
        : props.tone === "muted"
        ? ds.colors.baseNeutralContent2
        : props.tone === "quiet"
        ? ds.colors.surfaceContentMuted
        : ds.colors.surfaceContent;

    return (
      <p
        className="leading-relaxed"
        style={{
          color,
          fontSize: ds.fontSize.body5,
          fontFamily: ds.fonts.body,
        }}
      >
        {props.content}
      </p>
    );
  },
});

// ============================================================================
// 5. KpiCard
// ============================================================================

const KpiCard = defineComponent({
  name: "KpiCard",
  description: "Metric highlight card on surface-elevated.",
  props: z.object({
    label: z.string(),
    value: z.string(),
    delta: z.string().optional(),
    trend: z.enum(["up", "down", "neutral"]).optional(),
    subtitle: z.string().optional(),
    tier: z.enum(["primary", "secondary", "neutral"]).optional(),
    club: z.string().optional(),
    bgImage: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const clubInfo = ds.resolveClub(props.club);
    const swirlUrl = ds.resolveAsset(props.bgImage);

    const trendColor =
      props.trend === "up"
        ? ds.colors.statusSuccess
        : props.trend === "down"
        ? ds.colors.statusError
        : ds.colors.baseNeutral;
    const trendBg =
      props.trend === "up"
        ? ds.colors.overlaySuccess
        : props.trend === "down"
        ? ds.colors.overlayError
        : ds.colors.surfaceOverlay;

    const accent = clubInfo
      ? clubInfo.bg
      : props.tier === "secondary"
      ? ds.colors.brandSecondary
      : props.tier === "primary"
      ? ds.colors.brandPrimary
      : ds.colors.surfaceContent;

    return (
      <div
        className="relative flex flex-col justify-between overflow-hidden p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        {swirlUrl && (
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-10"
            style={{ backgroundImage: `url('${swirlUrl}')` }}
          />
        )}
        <div className="relative z-10">
          <div
            className="font-bold tracking-[0.04em] uppercase"
            style={{
              fontSize: ds.fontSize.sub7,
              color: ds.colors.baseNeutralContent2,
            }}
          >
            {props.label}
          </div>
          <div
            className="mt-2 leading-none tabular-nums"
            style={{
              ...displayStyle(ds, "26px"),
              color: accent,
            }}
          >
            {props.value}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {props.delta && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold"
                style={{
                  backgroundColor: trendBg,
                  color: trendColor,
                  borderRadius: ds.radius.pill,
                }}
              >
                {props.trend === "up" ? (
                  <TrendingUp className="h-3 w-3" />
                ) : props.trend === "down" ? (
                  <TrendingDown className="h-3 w-3" />
                ) : (
                  <Minus className="h-3 w-3" />
                )}
                {props.delta}
              </span>
            )}
            {props.subtitle && (
              <span
                style={{
                  fontSize: ds.fontSize.body6,
                  color: ds.colors.baseNeutralContent2,
                }}
              >
                {props.subtitle}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 6. FixtureCard (Pixel-Perfect WSL Match Fixture / Result Card)
// ============================================================================

const FOOTER_ROLES = new Set(["brand", "brand2", "neutral", "info", "success", "warning", "error"]);

const FixtureCard = defineComponent({
  name: "FixtureCard",
  description: "Match fixture or result card with team crests, scores, and broadcaster strip.",
  props: z.object({
    time: z.string(),
    venue: z.string(),
    compName: z.string(),
    homeTeam: z.string(),
    awayTeam: z.string(),
    homeScore: z.string().optional(),
    awayScore: z.string().optional(),
    homeLogo: z.string().optional(),
    awayLogo: z.string().optional(),
    compLogo: z.string().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
    footerLabel: z.string().optional().describe("Strip under the card, e.g. the broadcaster or \"Tickets\""),
    footerColor: z
      .enum(["brand", "brand2", "neutral", "info", "success", "warning", "error"])
      .optional()
      .describe("Palette role for the strip; default follows tier"),
    footerUrl: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const swirlUrl = ds.roleAsset("texture");
    // A logo prop is optional: the team name alone resolves through the entity registry.
    const homeLogoUrl =
      ds.resolveAsset(props.homeLogo) || ds.resolveEntity(props.homeTeam)?.logo || null;
    const awayLogoUrl =
      ds.resolveAsset(props.awayLogo) || ds.resolveEntity(props.awayTeam)?.logo || null;
    const compLogoUrl =
      ds.resolveAsset(props.compLogo) ||
      (props.tier === "secondary" ? ds.roleAsset("brandLogoSecondary") : null) ||
      ds.roleAsset("brandLogo");
    const hasScore =
      props.homeScore !== undefined &&
      props.homeScore !== "" &&
      props.awayScore !== undefined &&
      props.awayScore !== "";

    const footerRole = props.footerColor as string | undefined;
    const footerBg =
      (footerRole && FOOTER_ROLES.has(footerRole) ? toneColor(ds, footerRole) : null) ||
      // Messages saved before this prop became a palette role carry a literal
      // colour. Keep honouring it so old messages render exactly as they did.
      (footerRole && /^(rgb|hsl|#)/i.test(footerRole) ? footerRole : null) ||
      (props.tier === "secondary" ? ds.colors.brandSecondary : ds.colors.brandPrimary);

    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          borderRadius: ds.radius["2xl"],
          boxShadow: ds.shadows.sm,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
        }}
      >
        {swirlUrl && (
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-cover bg-no-repeat opacity-10"
            style={{
              backgroundImage: `url('${swirlUrl}')`,
              maskImage: "linear-gradient(to top, #000 30%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to top, #000 30%, transparent 100%)",
            }}
          />
        )}

        {/* Header: Time + Comp Logo + Venue */}
        <div className="relative z-10 px-4 pt-4">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span
              className="leading-none uppercase"
              style={{
                ...displayStyle(ds, ds.fontSize.h5),
                color: ds.colors.surfaceContent,
              }}
            >
              {props.time}
            </span>
            {compLogoUrl ? (
              <img
                src={compLogoUrl}
                alt={props.compName}
                className="h-[26px] w-auto object-contain"
              />
            ) : (
              <span
                className="text-[11px] font-bold uppercase"
                style={{ color: ds.colors.baseNeutralContent2 }}
              >
                {props.compName}
              </span>
            )}
          </div>
          <div
            className="leading-none"
            style={{
              fontSize: ds.fontSize.body6,
              color: ds.colors.baseNeutralContent2,
            }}
          >
            {props.venue}
          </div>
        </div>

        {/* Teams */}
        <div className="relative z-10 flex flex-col gap-2.5 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {homeLogoUrl && (
                <img
                  src={homeLogoUrl}
                  alt={props.homeTeam}
                  className="h-8 w-8 shrink-0 object-contain"
                />
              )}
              <span
                className="leading-none"
                style={{
                  ...displayStyle(ds, ds.fontSize.h5),
                  color: ds.colors.surfaceContent,
                }}
              >
                {props.homeTeam}
              </span>
            </div>
            {hasScore && (
              <span
                className="min-w-[20px] text-center tabular-nums"
                style={{
                  ...displayStyle(ds, ds.fontSize.h4),
                  color: ds.colors.surfaceContent,
                }}
              >
                {props.homeScore}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {awayLogoUrl && (
                <img
                  src={awayLogoUrl}
                  alt={props.awayTeam}
                  className="h-8 w-8 shrink-0 object-contain"
                />
              )}
              <span
                className="leading-none"
                style={{
                  ...displayStyle(ds, ds.fontSize.h5),
                  color: ds.colors.surfaceContent,
                }}
              >
                {props.awayTeam}
              </span>
            </div>
            {hasScore && (
              <span
                className="min-w-[20px] text-center tabular-nums"
                style={{
                  ...displayStyle(ds, ds.fontSize.h4),
                  color: ds.colors.surfaceContent,
                }}
              >
                {props.awayScore}
              </span>
            )}
          </div>
        </div>

        {/* Broadcaster / CTA Footer Strip */}
        {props.footerLabel && (
          <div
            className="relative z-10 flex h-11 items-center justify-center px-3"
            style={{ backgroundColor: footerBg }}
          >
            {props.footerUrl ? (
              <a
                href={props.footerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[12px] font-bold tracking-[0.04em] uppercase"
                style={{ color: ds.colors.surfaceContent }}
              >
                <span>{props.footerLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : (
              <span
                className="text-[12px] font-bold tracking-[0.04em] uppercase"
                style={{ color: ds.colors.surfaceContent }}
              >
                {props.footerLabel}
              </span>
            )}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// 7. LeaderboardCard (Pixel-Perfect WSL Stat Leaders Card)
// ============================================================================

const LeaderboardCard = defineComponent({
  name: "LeaderboardCard",
  description: "Stat leaders ranking card with surface-high header and surface-overlay rows.",
  props: z.object({
    title: z.string(),
    statLabels: z.array(z.string()),
    rows: z.array(
      z.object({
        rank: z.string(),
        firstName: z.string(),
        lastName: z.string().optional(),
        teamShort: z.string().optional(),
        teamLogo: z.string().optional(),
        values: z.array(z.string()),
      })
    ),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();

    return (
      <div
        className="overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          borderRadius: ds.radius.md,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
        }}
      >
        <div
          className="p-3.5 text-center uppercase"
          style={{
            backgroundColor: ds.colors.surfaceHigh,
            color: ds.colors.surfaceContent,
            ...displayStyle(ds, ds.fontSize.sub6),
            letterSpacing: "0.04em",
          }}
        >
          {props.title}
        </div>

        <div>
          {(props.rows || []).map((row, idx) => {
            const logoUrl = ds.resolveAsset(row.teamLogo);
            const isLeader = idx === 0;
            return (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 px-4 py-3.5"
                style={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  borderBottom:
                    idx < props.rows.length - 1
                      ? isLeader
                        ? `2.5px solid ${ds.colors.borderStrong}`
                        : `1px solid ${ds.colors.borderDefault}`
                      : "none",
                }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className="min-w-[16px] leading-none"
                    style={{
                      ...displayStyle(ds, ds.fontSize.h5),
                      color: ds.colors.surfaceContent,
                    }}
                  >
                    {row.rank}
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className="truncate leading-[14px] uppercase"
                      style={{
                        ...displayStyle(ds, ds.fontSize.sub6),
                        color: ds.colors.baseWhiteFocus,
                      }}
                    >
                      {row.firstName}
                    </span>
                    {row.lastName && (
                      <span
                        className="truncate leading-[14px] uppercase"
                        style={{
                          ...displayStyle(ds, ds.fontSize.sub6),
                          color: ds.colors.baseWhiteFocus,
                        }}
                      >
                        {row.lastName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-5">
                  {(logoUrl || row.teamShort) && (
                    <div className="flex items-center gap-2">
                      {logoUrl && (
                        <img
                          src={logoUrl}
                          alt={row.teamShort || "Club"}
                          className="h-7 w-7 shrink-0 object-contain"
                        />
                      )}
                      {row.teamShort && (
                        <span
                          className="leading-none uppercase"
                          style={{
                            ...displayStyle(ds, ds.fontSize.body6),
                            color: ds.colors.surfaceContent,
                          }}
                        >
                          {row.teamShort}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-5">
                    {(row.values || []).map((val, vIdx) => (
                      <div
                        key={vIdx}
                        className="flex min-w-[20px] flex-col items-start gap-1"
                      >
                        <span
                          className="leading-none tabular-nums"
                          style={{
                            ...displayStyle(ds, ds.fontSize.h5),
                            color: ds.colors.surfaceContent,
                          }}
                        >
                          {val}
                        </span>
                        {props.statLabels?.[vIdx] && (
                          <span
                            className="leading-none uppercase"
                            style={{
                              ...displayStyle(ds, ds.fontSize.sub7),
                              color: ds.colors.baseNeutralContent2,
                            }}
                          >
                            {props.statLabels[vIdx]}
                          </span>
                        )}
                      </div>
                    ))}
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
// 8. ClubCard (Pixel-Perfect WSL Club Card)
// ============================================================================

const ClubCard = defineComponent({
  name: "ClubCard",
  description: "Club card with club brand color override, swirl texture, crest, and actions.",
  props: z.object({
    name: z.string(),
    position: z.string().describe("Standing or rank, e.g. \"3rd\"; \"\" hides the line"),
    stadium: z.string(),
    city: z.string(),
    club: z.string().describe("Entity key; brings colour and crest"),
    logoKey: z.string().optional(),
    profileUrl: z.string().optional(),
    ticketsUrl: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const clubInfo = ds.resolveClub(props.club);
    const bg = clubInfo ? clubInfo.bg : ds.colors.surfaceElevated;
    const fg = clubInfo ? clubInfo.text : ds.colors.surfaceContent;
    const isLight = clubInfo ? clubInfo.isLight : false;
    const swirlUrl = ds.roleAsset(isLight ? "texture" : "textureOnBrand");
    const logoUrl = ds.resolveAsset(props.logoKey) || ds.resolveEntity(props.club)?.logo || null;
    const hasActions = !!(props.profileUrl || props.ticketsUrl);

    return (
      <div
        className={`relative flex flex-col justify-between overflow-hidden ${hasActions ? "min-h-[184px]" : ""}`}
        style={{
          backgroundColor: bg,
          color: fg,
          borderRadius: ds.radius.lg,
        }}
      >
        {swirlUrl && (
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
            style={{
              backgroundImage: `url('${swirlUrl}')`,
              opacity: isLight ? 0.3 : 0.12,
            }}
          />
        )}

        <div className="relative z-10 flex-1 p-4">
          <div className="flex items-center gap-3">
            {logoUrl && (
              <img
                src={logoUrl}
                alt={props.name}
                className="h-[56px] w-[56px] shrink-0 object-contain"
              />
            )}
            <div className="min-w-0 flex-1">
              <div
                className="leading-[20px]"
                style={{ ...displayStyle(ds, ds.fontSize.h4), color: fg }}
              >
                {props.name}
              </div>
              <div className={`mt-1.5 items-center gap-2.5 ${props.position?.trim() ? "flex" : "hidden"}`}>
                <span style={{ fontSize: ds.fontSize.body6, opacity: 0.85 }}>
                  Position
                </span>
                <span
                  className="leading-none"
                  style={{ ...displayStyle(ds, ds.fontSize.h5), color: fg }}
                >
                  {props.position}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between gap-2">
            <span
              className="min-w-0 flex-1 truncate font-bold"
              style={{ fontSize: ds.fontSize.sub6, color: fg }}
            >
              {props.stadium}
            </span>
            <span
              className="inline-flex max-w-[60%] shrink-0 items-center gap-1 px-3 py-1 text-[11px] font-bold"
              style={{
                borderRadius: ds.radius.pill,
                border: `1px solid ${
                  isLight ? ds.colors.overlayBlack : ds.colors.overlayWhiteStrong
                }`,
              }}
            >
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">{props.city}</span>
            </span>
          </div>
        </div>

        {(props.profileUrl || props.ticketsUrl) && (
          <div
            className="relative z-10 flex items-center justify-between gap-2 px-4 py-2"
            style={{
              backgroundColor: isLight
                ? ds.colors.overlayBlack
                : ds.colors.overlayBlackStrong,
            }}
          >
            {props.profileUrl && (
              <a
                href={props.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1 py-1 text-[10px] font-bold tracking-[0.04em] uppercase"
                style={{ color: fg }}
              >
                <span>Profile</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </a>
            )}
            {props.profileUrl && props.ticketsUrl && (
              <div
                className="h-3.5 w-px shrink-0"
                style={{
                  backgroundColor: isLight
                    ? ds.colors.overlayBlack
                    : ds.colors.overlayWhiteStrong,
                }}
              />
            )}
            {props.ticketsUrl && (
              <a
                href={props.ticketsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1 py-1 text-[10px] font-bold tracking-[0.04em] uppercase"
                style={{ color: fg }}
              >
                <span>Tickets</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  },
});

// ============================================================================
// 9. MediaCard (News / Video Highlight Tile)
// ============================================================================

const MediaCard = defineComponent({
  name: "MediaCard",
  description: "News or video item. With an image: a 16:9 thumbnail card. Without one: a compact headline row.",
  props: z.object({
    title: z.string(),
    badge: z.string(),
    date: z.string(),
    imageUrl: z.string().optional(),
    linkUrl: z.string().optional(),
    isVideo: z.boolean().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const imgUrl = ds.resolveAsset(props.imageUrl);
    const badgeBg =
      props.tier === "secondary"
        ? ds.colors.brandSecondary
        : ds.colors.brandPrimary;

    const textureUrl = ds.roleAsset("texture");
    const compact = (
      <div
        className="flex items-stretch gap-3 overflow-hidden p-2.5"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          borderRadius: ds.radius.lg,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
        }}
      >
        <div
          className="relative flex w-[72px] shrink-0 items-center justify-center self-stretch overflow-hidden"
          style={{ minHeight: 72, borderRadius: ds.radius.md, backgroundColor: ds.colors.surfaceHigh }}
        >
          {textureUrl && (
            <div
              className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-25"
              style={{ backgroundImage: `url('${textureUrl}')` }}
            />
          )}
          <div
            className="relative flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: badgeBg }}
          >
            {props.isVideo ? (
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" style={{ color: ds.colors.surfaceContent }} />
            ) : (
              <ArrowUpRight className="h-4 w-4" style={{ color: ds.colors.surfaceContent }} />
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-0.5">
          <div className="flex items-center gap-2">
            <span
              className="text-[10px] font-bold tracking-[0.06em] uppercase"
              style={{ color: badgeBg }}
            >
              {props.badge}
            </span>
            <span
              className="text-[10px] font-bold tracking-[0.04em] uppercase"
              style={{ color: ds.colors.baseNeutralContent2 }}
            >
              {props.date}
            </span>
          </div>
          <div
            className="line-clamp-2 leading-snug font-bold"
            style={{ fontSize: ds.fontSize.sub5, color: ds.colors.surfaceContent }}
          >
            {props.title}
          </div>
        </div>
      </div>
    );

    const body = !imgUrl ? compact : (
      <div className="flex flex-col gap-2">
        <div
          className="relative aspect-[16/9] w-full overflow-hidden"
          style={{
            borderRadius: ds.radius.md,
            backgroundColor: ds.colors.surfaceOverlay,
          }}
        >
          {imgUrl ? (
            <img
              src={imgUrl}
              alt={props.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{ background: ds.gradients.horiz1, opacity: 0.25 }}
            />
          )}
          {props.isVideo && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-xs"
                style={{
                  backgroundColor: ds.colors.overlayBlack,
                  border: `1px solid ${ds.colors.overlayWhite}`,
                }}
              >
                <Play
                  className="ml-0.5 h-4 w-4 fill-current"
                  style={{ color: ds.colors.surfaceContent }}
                />
              </div>
            </div>
          )}
        </div>

        <span
          className="inline-flex h-[21px] self-start items-center px-2 text-[10px] font-bold tracking-[0.04em] uppercase"
          style={{
            backgroundColor: badgeBg,
            color: ds.colors.surfaceContent,
            borderRadius: ds.radius.sm,
          }}
        >
          {props.badge}
        </span>

        <div
          className="line-clamp-3 leading-snug font-bold"
          style={{
            fontSize: ds.fontSize.sub3,
            color: ds.colors.surfaceContent,
          }}
        >
          {props.title}
        </div>

        <div
          className="leading-none font-bold uppercase"
          style={{
            fontSize: ds.fontSize.sub6,
            color: ds.colors.baseNeutralContent2,
          }}
        >
          {props.date}
        </div>
      </div>
    );

    if (props.linkUrl) {
      return (
        <a
          href={props.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block transition-opacity hover:opacity-90"
        >
          {body}
        </a>
      );
    }
    return body;
  },
});

// ============================================================================
// 10. DataTableCard (Standings-Grade Table with Form Pills & Highlight Column)
// ============================================================================

const DataTableCard = defineComponent({
  name: "DataTableCard",
  description: "Standings or interactive data table with optional form pills and highlighted column.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.string())),
    bgImage: z.string().optional(),
    highlightColIndex: z.number().optional(),
    formColIndex: z.number().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const [query, setQuery] = useState("");
    const [sortCol, setSortCol] = useState<number | null>(null);
    const [sortAsc, setSortAsc] = useState(true);

    const bgUrl = ds.resolveAsset(props.bgImage);

    const filteredRows = useMemo(() => {
      const q = query.trim().toLowerCase();
      let list = (props.rows || []).filter((row) =>
        !q ? true : row.some((cell) => String(cell).toLowerCase().includes(q))
      );
      if (sortCol !== null) {
        list = [...list].sort((a, b) => {
          const av = String(a[sortCol] ?? "");
          const bv = String(b[sortCol] ?? "");
          const an = parseFloat(av.replace(/[^0-9.-]/g, ""));
          const bn = parseFloat(bv.replace(/[^0-9.-]/g, ""));
          if (!Number.isNaN(an) && !Number.isNaN(bn)) {
            return sortAsc ? an - bn : bn - an;
          }
          return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      return list;
    }, [props.rows, query, sortCol, sortAsc]);

    const handleSort = (idx: number) => {
      if (sortCol === idx) {
        setSortAsc((v) => !v);
      } else {
        setSortCol(idx);
        setSortAsc(true);
      }
    };

    const dense = (props.columns || []).length > 6;
    const cellPad = dense ? "px-1.5 first:pl-3 last:pr-3" : "px-3";
    // Search only earns its space on long, non-dense tables.
    const showSearch = !dense && (props.rows || []).length > 8;

    return (
      <div
        className="relative overflow-hidden"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          borderRadius: ds.radius.md,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          boxShadow: ds.shadows.sm,
        }}
      >
        {(props.title || showSearch) && (
          <div
            className="relative z-10 flex flex-wrap items-center justify-between gap-2 overflow-hidden px-4 py-3"
            style={{ borderBottom: `1px solid ${ds.colors.borderDefault}` }}
          >
            {bgUrl && (
              <div
                className="pointer-events-none absolute inset-y-0 right-0 z-0 w-1/2 bg-contain bg-right bg-no-repeat"
                style={{
                  backgroundImage: `url('${bgUrl}')`,
                  opacity: 0.16,
                  maskImage: "linear-gradient(to right, transparent 0%, #000 45%)",
                  WebkitMaskImage: "linear-gradient(to right, transparent 0%, #000 45%)",
                }}
              />
            )}
            <div className="relative z-10">
              <div
                style={{
                  ...displayStyle(ds, ds.fontSize.h5),
                  color: ds.colors.surfaceContent,
                }}
              >
                {props.title}
              </div>
              {props.subtitle && (
                <div
                  style={{
                    fontSize: ds.fontSize.body6,
                    color: ds.colors.baseNeutralContent2,
                  }}
                >
                  {props.subtitle}
                </div>
              )}
            </div>

            {showSearch && (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1"
                style={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  border: `1px solid ${ds.colors.borderStrong}`,
                  borderRadius: ds.radius.pill,
                }}
              >
                <Search
                  className="h-3.5 w-3.5"
                  style={{ color: ds.colors.baseNeutralContent2 }}
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter..."
                  className="w-28 bg-transparent text-[12px] outline-none"
                  style={{ color: ds.colors.surfaceContent }}
                />
              </div>
            )}
          </div>
        )}

        <div className="relative z-10 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr
                className="h-11"
                style={{ backgroundColor: ds.colors.surfaceHigh }}
              >
                {(props.columns || []).map((col, idx) => (
                  <th
                    key={idx}
                    onClick={() => handleSort(idx)}
                    className={`cursor-pointer ${cellPad} text-[11px] font-bold tracking-[0.04em] whitespace-nowrap uppercase select-none`}
                    style={{ color: ds.colors.surfaceContent }}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col}
                      {!dense && <ArrowUpDown className="h-3 w-3 opacity-45" />}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="h-11"
                  style={{
                    borderBottom:
                      rIdx < filteredRows.length - 1
                        ? `1px solid ${ds.colors.borderSubtle}`
                        : "none",
                  }}
                >
                  {row.map((cell, cIdx) => {
                    const isHighlighted = props.highlightColIndex === cIdx;
                    const isFormCol = props.formColIndex === cIdx;
                    const isPosCol = cIdx === 0 && /^\d+$/.test(String(cell).trim());

                    if (isFormCol) {
                      const tokens = String(cell)
                        .split(/[\s,]+/)
                        .map((s) => s.trim().toUpperCase())
                        .filter(Boolean);
                      return (
                        <td key={cIdx} className={`${cellPad} whitespace-nowrap`}>
                          <div className={`flex items-center ${dense ? "gap-0.5" : "gap-1"}`}>
                            {tokens.map((tok, tIdx) => {
                              const tokColor =
                                tok === "W"
                                  ? ds.colors.statusSuccess
                                  : tok === "L"
                                  ? ds.colors.statusError
                                  : ds.colors.baseNeutral;
                              return (
                                <span
                                  key={tIdx}
                                  className={`inline-flex items-center justify-center rounded-full font-bold uppercase ${dense ? "h-[18px] w-[18px] text-[9px]" : "h-[22px] w-[22px] text-[11px]"}`}
                                  style={{
                                    border: `1px solid ${tokColor}`,
                                    color: tokColor,
                                  }}
                                >
                                  {tok}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                      );
                    }

                    // The second column shows an entity crest when the cell names one.
                    const clubCrestUrl =
                      cIdx === 1 ? ds.resolveEntity(String(cell))?.logo || null : null;

                    return (
                      <td
                        key={cIdx}
                        className={`${cellPad} whitespace-nowrap tabular-nums`}
                        style={{
                          backgroundColor: isHighlighted
                            ? ds.colors.surfaceOverlay
                            : "transparent",
                          ...(isPosCol
                            ? {
                                ...displayStyle(ds, ds.fontSize.h5),
                                color: ds.colors.surfaceContent,
                              }
                            : isHighlighted
                            ? {
                                fontSize: ds.fontSize.sub5,
                                fontWeight: 700,
                                color: ds.colors.surfaceContent,
                              }
                            : clubCrestUrl
                            ? {
                                ...displayStyle(ds, ds.fontSize.sub6),
                                color: ds.colors.surfaceContent,
                                textTransform: "uppercase",
                              }
                            : cIdx <= 1
                            ? {
                                fontSize: ds.fontSize.sub6,
                                fontWeight: 700,
                                color: ds.colors.surfaceContent,
                              }
                            : {
                                fontSize: ds.fontSize.body6,
                                color: ds.colors.baseNeutralContent2,
                              }),
                        }}
                      >
                        {clubCrestUrl ? (
                          <div className="flex items-center gap-2">
                            <img
                              src={clubCrestUrl}
                              alt={String(cell)}
                              className="h-6 w-6 shrink-0 object-contain"
                            />
                            <span>{cell}</span>
                          </div>
                        ) : (
                          cell
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 11. BarChartCard
// ============================================================================

const BarChartCard = defineComponent({
  name: "BarChartCard",
  description: "Vertical bar chart styled strictly in Design System tokens.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    labels: z.array(z.string()),
    values: z.array(z.number()),
    unit: z.string().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const data = (props.labels || []).map((name, i) => ({
      name,
      value: props.values?.[i] ?? 0,
    }));
    const barColor =
      props.tier === "secondary"
        ? ds.colors.brandSecondary
        : ds.colors.brandPrimary;

    return (
      <div
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <div>
            <div
              style={{
                ...displayStyle(ds, ds.fontSize.h4),
                color: ds.colors.surfaceContent,
              }}
            >
              {props.title}
            </div>
            {props.subtitle && (
              <div
                style={{
                  fontSize: ds.fontSize.body6,
                  color: ds.colors.baseNeutralContent2,
                }}
              >
                {props.subtitle}
              </div>
            )}
          </div>
          {props.unit && (
            <span
              className="px-2 py-0.5 text-[10px] font-bold uppercase"
              style={{
                backgroundColor: ds.colors.surfaceOverlay,
                color: barColor,
                borderRadius: ds.radius.sm,
              }}
            >
              {props.unit}
            </span>
          )}
        </div>

        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={ds.colors.borderStrong} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: ds.colors.baseNeutralContent2, fontSize: 11, fontFamily: ds.fonts.sans }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: ds.colors.baseNeutralContent2, fontSize: 11, fontFamily: ds.fonts.sans }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  borderColor: ds.colors.borderStrong,
                  borderRadius: ds.radius.md,
                  color: ds.colors.surfaceContent,
                  fontSize: "12px",
                  fontFamily: ds.fonts.sans,
                }}
              />
              <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={42} fill={barColor} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 12. LineChartCard
// ============================================================================

const LineChartCard = defineComponent({
  name: "LineChartCard",
  description: "Trend line chart styled in Design System tokens.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    labels: z.array(z.string()),
    values: z.array(z.number()),
    unit: z.string().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const data = (props.labels || []).map((name, i) => ({
      name,
      value: props.values?.[i] ?? 0,
    }));
    const strokeColor =
      props.tier === "secondary"
        ? ds.colors.brandSecondary
        : ds.colors.brandPrimary;

    return (
      <div
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <div>
            <div
              style={{
                ...displayStyle(ds, ds.fontSize.h4),
                color: ds.colors.surfaceContent,
              }}
            >
              {props.title}
            </div>
            {props.subtitle && (
              <div
                style={{
                  fontSize: ds.fontSize.body6,
                  color: ds.colors.baseNeutralContent2,
                }}
              >
                {props.subtitle}
              </div>
            )}
          </div>
          {props.unit && (
            <span
              className="px-2 py-0.5 text-[10px] font-bold uppercase"
              style={{
                backgroundColor: ds.colors.surfaceOverlay,
                color: strokeColor,
                borderRadius: ds.radius.sm,
              }}
            >
              {props.unit}
            </span>
          )}
        </div>

        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={ds.colors.borderStrong} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: ds.colors.baseNeutralContent2, fontSize: 11, fontFamily: ds.fonts.sans }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: ds.colors.baseNeutralContent2, fontSize: 11, fontFamily: ds.fonts.sans }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  borderColor: ds.colors.borderStrong,
                  borderRadius: ds.radius.md,
                  color: ds.colors.surfaceContent,
                  fontSize: "12px",
                  fontFamily: ds.fonts.sans,
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={strokeColor}
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: strokeColor }}
                activeDot={{ r: 5.5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 13. PieChartCard
// ============================================================================

const PieChartCard = defineComponent({
  name: "PieChartCard",
  description: "Donut chart styled in Design System palette.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    labels: z.array(z.string()),
    values: z.array(z.number()),
    unit: z.string().optional(),
    tier: z.enum(["primary", "secondary"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const data = (props.labels || []).map((name, i) => ({
      name,
      value: props.values?.[i] ?? 0,
    }));
    const total = data.reduce((s, d) => s + d.value, 0) || 1;
    const palette =
      props.tier === "secondary"
        ? [ds.colors.brandSecondary, ds.colors.brandPrimary50, ds.colors.statusSuccess, ds.colors.statusInfo, ds.colors.brandPrimary200]
        : ds.colors.chart;

    return (
      <div
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div className="mb-3">
          <div
            style={{
              ...displayStyle(ds, ds.fontSize.h4),
              color: ds.colors.surfaceContent,
            }}
          >
            {props.title}
          </div>
          {props.subtitle && (
            <div
              style={{
                fontSize: ds.fontSize.body6,
                color: ds.colors.baseNeutralContent2,
              }}
            >
              {props.subtitle}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 items-center gap-4 @sm:grid-cols-2">
          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {data.map((_, idx) => (
                    <Cell key={idx} fill={palette[idx % palette.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: ds.colors.surfaceOverlay,
                    borderColor: ds.colors.borderStrong,
                    borderRadius: ds.radius.md,
                    color: ds.colors.surfaceContent,
                    fontSize: "12px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2">
            {data.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 text-[12px]"
              >
                <div className="flex items-center gap-2 truncate">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: palette[idx % palette.length] }}
                  />
                  <span
                    className="truncate"
                    style={{ color: ds.colors.surfaceContent }}
                  >
                    {item.name}
                  </span>
                </div>
                <span
                  className="font-bold tabular-nums"
                  style={{ color: ds.colors.baseNeutralContent2 }}
                >
                  {Math.round((item.value / total) * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 14. CalloutCard
// ============================================================================

const CalloutCard = defineComponent({
  name: "CalloutCard",
  description: "Translucent overlay callout card.",
  props: z.object({
    title: z.string(),
    body: z.string(),
    variant: z.enum(["info", "success", "warning", "error", "highlight"]).optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const v = props.variant || "highlight";
    const bg =
      v === "success"
        ? ds.colors.overlaySuccess
        : v === "error"
        ? ds.colors.overlayError
        : v === "highlight"
        ? ds.colors.overlayPrimary
        : ds.colors.surfaceOverlay;
    const accent =
      v === "success"
        ? ds.colors.statusSuccess
        : v === "error"
        ? ds.colors.statusError
        : v === "warning"
        ? ds.colors.statusWarning
        : v === "info"
        ? ds.colors.statusInfo
        : ds.colors.brandPrimary;

    const IconComp =
      v === "success"
        ? CheckCircle2
        : v === "error"
        ? AlertCircle
        : v === "warning"
        ? AlertTriangle
        : v === "info"
        ? Info
        : Sparkles;

    return (
      <div
        className="flex items-start gap-3 p-4"
        style={{
          backgroundColor: bg,
          border: `1px solid ${accent}`,
          borderRadius: ds.radius.md,
        }}
      >
        <IconComp className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} />
        <div className="min-w-0 flex-1">
          <div
            style={{
              ...displayStyle(ds, ds.fontSize.h5),
              color: ds.colors.surfaceContent,
            }}
          >
            {props.title}
          </div>
          <p
            className="mt-1 leading-relaxed"
            style={{
              fontSize: ds.fontSize.body6,
              color: ds.colors.baseWhiteFocus,
            }}
          >
            {props.body}
          </p>
        </div>
      </div>
    );
  },
});

// ============================================================================
// 15. TimelineCard
// ============================================================================

const TimelineCard = defineComponent({
  name: "TimelineCard",
  description: "Chronological timeline card.",
  props: z.object({
    title: z.string(),
    items: z.array(
      z.object({
        date: z.string(),
        title: z.string(),
        description: z.string(),
      })
    ),
  }),
  component: ({ props }) => {
    const ds = useDS();
    return (
      <div
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div
          className="mb-3.5"
          style={{
            ...displayStyle(ds, ds.fontSize.h4),
            color: ds.colors.surfaceContent,
          }}
        >
          {props.title}
        </div>
        <div className="space-y-4">
          {(props.items || []).map((item, idx) => (
            <div key={idx} className="relative flex gap-3.5 pl-1">
              <div className="flex flex-col items-center">
                <span
                  className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: ds.colors.brandPrimary }}
                />
                {idx < props.items.length - 1 && (
                  <span
                    className="mt-1 w-px flex-1"
                    style={{ backgroundColor: ds.colors.borderStrong }}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 pb-1">
                <div
                  className="text-[11px] font-bold tracking-[0.04em] uppercase"
                  style={{ color: ds.colors.brandPrimary }}
                >
                  {item.date}
                </div>
                <div
                  className="mt-0.5 font-bold"
                  style={{
                    fontSize: ds.fontSize.sub5,
                    color: ds.colors.surfaceContent,
                  }}
                >
                  {item.title}
                </div>
                <p
                  className="mt-0.5 leading-relaxed"
                  style={{
                    fontSize: ds.fontSize.body6,
                    color: ds.colors.baseNeutralContent2,
                  }}
                >
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  },
});

// ============================================================================
// 16. ComparisonCard
// ============================================================================

const ComparisonCard = defineComponent({
  name: "ComparisonCard",
  description: "Side-by-side comparison cards.",
  props: z.object({
    title: z.string(),
    items: z.array(
      z.object({
        name: z.string(),
        badge: z.string().optional(),
        metric: z.string().optional(),
        highlights: z.array(z.string()),
        tier: z.enum(["primary", "secondary"]).optional(),
      })
    ),
  }),
  component: ({ props }) => {
    const ds = useDS();
    return (
      <div
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div
          className="mb-3"
          style={{
            ...displayStyle(ds, ds.fontSize.h4),
            color: ds.colors.surfaceContent,
          }}
        >
          {props.title}
        </div>
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          {(props.items || []).map((item, idx) => {
            const accent = tierColor(ds, item.tier);
            return (
              <div
                key={idx}
                className="flex flex-col justify-between p-3.5"
                style={{
                  backgroundColor: ds.colors.surfaceOverlay,
                  border: `1px solid ${ds.colors.borderStrong}`,
                  borderRadius: ds.radius.md,
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      style={{
                        ...displayStyle(ds, ds.fontSize.h5),
                        color: ds.colors.surfaceContent,
                      }}
                    >
                      {item.name}
                    </span>
                    {item.badge && (
                      <span
                        className="px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{
                          backgroundColor: accent,
                          color: ds.colors.surfaceContent,
                          borderRadius: ds.radius.sm,
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </div>
                  {item.metric && (
                    <div
                      className="mt-2 tabular-nums"
                      style={{
                        ...displayStyle(ds, "22px"),
                        color: accent,
                      }}
                    >
                      {item.metric}
                    </div>
                  )}
                  <ul className="mt-2.5 space-y-1.5">
                    {(item.highlights || []).map((h, hIdx) => (
                      <li
                        key={hIdx}
                        className="flex items-start gap-2"
                        style={{
                          fontSize: ds.fontSize.body6,
                          color: ds.colors.baseWhiteFocus,
                        }}
                      >
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accent }}
                        />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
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
// 17. InteractiveFormCard
// ============================================================================

const InteractiveFormCard = defineComponent({
  name: "InteractiveFormCard",
  description: "Interactive parameter/action form styled in Design System tokens.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    submitLabel: z.string(),
    fields: z.array(
      z.object({
        name: z.string(),
        label: z.string(),
        type: z.enum(["text", "number", "select"]),
        placeholder: z.string().optional(),
        options: z.array(z.string()).optional(),
        defaultValue: z.string().optional(),
      })
    ),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const onSubmitPrompt = useContext(FollowUpContext);
    const [values, setValues] = useState<Record<string, string>>(() => {
      const init: Record<string, string> = {};
      for (const f of props.fields || []) {
        init[f.name] = f.defaultValue || f.options?.[0] || "";
      }
      return init;
    });
    const [submitted, setSubmitted] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setSubmitted(true);
      if (onSubmitPrompt) {
        const pairs = (props.fields || [])
          .map((f) => `${f.label}: ${values[f.name] || "(blank)"}`)
          .join(", ");
        onSubmitPrompt(`Update "${props.title}" with: ${pairs}`);
      }
    };

    return (
      <form
        onSubmit={handleSubmit}
        className="p-4"
        style={{
          backgroundColor: ds.colors.surfaceElevated,
          border: `${ds.borderWeight.sm} solid ${ds.colors.borderDefault}`,
          borderRadius: ds.radius.lg,
          boxShadow: ds.shadows.sm,
        }}
      >
        <div
          style={{
            ...displayStyle(ds, ds.fontSize.h4),
            color: ds.colors.surfaceContent,
          }}
        >
          {props.title}
        </div>
        {props.subtitle && (
          <div
            className="mt-0.5"
            style={{
              fontSize: ds.fontSize.body6,
              color: ds.colors.baseNeutralContent2,
            }}
          >
            {props.subtitle}
          </div>
        )}

        <div className="mt-3.5 grid grid-cols-1 gap-3 @sm:grid-cols-2">
          {(props.fields || []).map((field) => (
            <label key={field.name} className="block space-y-1">
              <span
                className="text-[11px] font-bold tracking-[0.04em] uppercase"
                style={{ color: ds.colors.baseWhiteFocus }}
              >
                {field.label}
              </span>
              {field.type === "select" ? (
                <select
                  value={values[field.name] || ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [field.name]: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13px] outline-none"
                  style={{
                    backgroundColor: ds.colors.surfaceOverlay,
                    border: `1px solid ${ds.colors.borderStrong}`,
                    borderRadius: ds.radius.md,
                    color: ds.colors.surfaceContent,
                  }}
                >
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={field.type}
                  value={values[field.name] || ""}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [field.name]: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13px] outline-none"
                  style={{
                    backgroundColor: ds.colors.surfaceOverlay,
                    border: `1px solid ${ds.colors.borderStrong}`,
                    borderRadius: ds.radius.md,
                    color: ds.colors.surfaceContent,
                  }}
                />
              )}
            </label>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-end gap-3">
          {submitted && (
            <span
              className="text-[12px] font-bold"
              style={{ color: ds.colors.statusSuccess }}
            >
              Submitted
            </span>
          )}
          <button
            type="submit"
            className="inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-[12.5px] font-bold tracking-[0.04em] uppercase transition hover:opacity-90"
            style={{
              background: ds.gradients.horiz1,
              color: ds.colors.surfaceContent,
              borderRadius: ds.radius.pill,
              boxShadow: ds.shadows.primary,
            }}
          >
            <Send className="h-3.5 w-3.5" />
            {props.submitLabel || "Submit"}
          </button>
        </div>
      </form>
    );
  },
});

// ============================================================================
// 18. SourceCitations
// ============================================================================

const SourceCitations = defineComponent({
  name: "SourceCitations",
  description: "Grounded source citation pills.",
  props: z.object({
    sources: z.array(
      z.object({
        name: z.string(),
        detail: z.string().optional(),
      })
    ),
  }),
  component: ({ props }) => {
    const ds = useDS();
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {(props.sources || []).map((src, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: ds.colors.surfaceOverlay,
              border: `1px solid ${ds.colors.borderStrong}`,
              borderRadius: ds.radius.pill,
              color: ds.colors.baseNeutralContent2,
            }}
          >
            <FileText className="h-3 w-3" style={{ color: ds.colors.brandPrimary }} />
            <span style={{ color: ds.colors.surfaceContent }}>{src.name}</span>
            {src.detail && <span>· {src.detail}</span>}
          </span>
        ))}
      </div>
    );
  },
});

// ============================================================================
// OpenUI Library Registration & Scoped Renderer
// ============================================================================

export const formaOpenUILibrary = createLibrary({
  root: "Stack",
  functions: FORMA_FUNCTIONS,
  actions: SOUND_ACTIONS,
  components: [
    Stack,
    Header,
    HeroBanner,
    TextBlock,
    KpiCard,
    FixtureCard,
    LeaderboardCard,
    ClubCard,
    MediaCard,
    DataTableCard,
    BarChartCard,
    LineChartCard,
    PieChartCard,
    CalloutCard,
    TimelineCard,
    ComparisonCard,
    InteractiveFormCard,
    SourceCitations,
    ...RICH_COMPONENTS,
    ...SHELL_COMPONENTS,
    ...CANVAS_COMPONENTS,
    ...KIT_COMPONENTS,
  ],
  componentGroups: [
    {
      name: "Shells (finished cards, use these first)",
      components: ["MatchList", "StatLeaderboard", "LeagueTable", "CompareTable", "MediaList", "PlayerHero", "EntitySeason"],
      notes: [
        "- A shell is a complete, finished card. When the request matches one, the whole answer is root = Stack([thatShell]) and nothing else: no Header, no Chips, no extra blocks around it.",
        "- Pick by shape: one or more matches -> MatchList; five or more people ranked on a stat -> StatLeaderboard; a league table -> LeagueTable; two to four clubs or people on the same stats -> CompareTable; news or videos -> MediaList; one person -> PlayerHero; one club's season -> EntitySeason.",
        "- You supply data only. Never drop a supplied row or stat to keep a card short; the shell lays out everything you pass. Pass the generous amount, never a sample: a league table lists every team in the league; any other list (fixtures, results, scorers, news, squad) carries 8 to 12 rows unless the data truly has fewer; and every optional field you have a value for is filled (venue, competition, links, secondary stats, the second tab).",
        "- Links and image URLs come from the data. With none, omit the field: the shell leaves the pill, photo or thumbnail out.",
      ],
    },
    {
      name: "Layout",
      components: ["Stack", "Card", "Row", "Grid", "Tabs", "Tab", "Carousel", "Collapse", "Divider"],
      notes: [
        "- root is always Stack. Nest Row/Grid/Card freely to build custom layouts.",
        "- Grid keeps its columns at mobile width; Stack \"grid2\"/\"grid3\" collapse when narrow.",
        "- Two or more parallel views (overview/stats, home/away, this week/next week) go in Tabs, not one long column.",
        "- Three or more similar cards go in a Carousel.",
      ],
    },
    {
      name: "Typography and atoms",
      components: ["Header", "Text", "TextBlock", "Badge", "Crest", "Image", "Button", "Chips", "Quote"],
      notes: [
        "- Entities (clubs, teams, brands) are always referenced by entity key; the renderer supplies logo, name and colours.",
        "- Compose bespoke cards from Card + Row + Text + Badge + Crest when no ready-made component fits.",
      ],
    },
    {
      name: "Head-to-head and live",
      components: ["Scoreboard", "StatCompare", "FormGuide", "EventFeed", "FixtureCard", "Countdown"],
      notes: [
        "- Any A-vs-B numbers use StatCompare, never a table or a bar chart.",
        "- A single match is led by Scoreboard; lists of several matches use FixtureCard.",
      ],
    },
    {
      name: "Stats and rankings",
      components: ["StatTiles", "KpiCard", "Meter", "BarList", "LeaderboardCard", "DataTableCard", "ComparisonCard"],
      notes: [
        "- Up to six headline numbers: StatTiles. One-metric rankings: BarList. Multi-column rankings: LeaderboardCard or DataTableCard.",
        "- Every DataTableCard row has exactly columns.length cells.",
      ],
    },
    {
      name: "People, places and media",
      components: ["HeroBanner", "PlayerCard", "ClubCard", "MediaCard"],
    },
    {
      name: "Charts",
      components: ["BarChartCard", "LineChartCard", "PieChartCard"],
      notes: ["- labels and values always have the same length. Charts are for trends and distributions, not for comparing two sides."],
    },
    {
      name: "Interactive",
      components: ["Poll", "ScorePicker", "InteractiveFormCard"],
      notes: ["- Poll and ScorePicker respond instantly on tap. Use InteractiveFormCard only for free-text or multi-field input."],
    },
    {
      name: "Context",
      components: ["CalloutCard", "TimelineCard", "SourceCitations"],
    },
  ],
});

/**
 * What the model is taught and what the server validates against: the root,
 * the finished shells and the canvas primitives. The older component set stays
 * registered in formaOpenUILibrary above so saved messages keep rendering, but
 * it is no longer offered: it had its own dark look, and mixing it with the
 * shells is what made answers inconsistent.
 */
const PromptStack = defineComponent({
  name: "Stack",
  description: "Root of every answer. It draws nothing itself. Its children are exactly one shell, or exactly one canvas Box (the card that holds everything else).",
  props: z.object({ children: z.array(z.any()) }),
  component: () => null,
});

/** Everything the model may write, kits included: what the server validates against. */
export const formaFullLibrary = createLibrary({
  root: "Stack",
  components: [PromptStack, ...SHELL_COMPONENTS, ...CANVAS_COMPONENTS, ...KIT_COMPONENTS],
  functions: FORMA_FUNCTIONS,
  actions: SOUND_ACTIONS,
});

export const formaPromptLibrary = createLibrary({
  root: "Stack",
  // Shells (finished cards drawn for one subject) are not offered: every answer
  // is designed on the canvas in the active design system. They stay in the
  // full library so saved answers that used them still render.
  components: [PromptStack, ...CANVAS_COMPONENTS],
  functions: FORMA_FUNCTIONS,
  componentGroups: [
    {
      name: "Canvas: every answer is designed from these primitives",
      components: ["Box", "Txt", "Img", "Icon", "Input", "Columns", "Details", "Rail", "Segments", "Bar", "Ring", "Chart", "Ticker"],
      notes: [
        "- cls is a string of utility classes, as in Tailwind CSS. Layout, spacing and sizing classes are free (flex, grid, gap-3, p-4, w-full, w-[320px], absolute, inset-0, z-10, overflow-hidden, aspect-video, line-clamp-2, uppercase, italic, leading-none, tracking-wide, opacity-60, rotate-90).",
        "- Colour, type size, font, weight, radius, shadow and gradient are ONLY the design system's token classes listed below. Never write a literal colour, a pixel font size or a font name. Opacity on a token is fine (bg-base-black/10).",
        "- Images inside classes use asset keys only: bg-[url('asset:<key>')] with bg-cover bg-center.",
        "- The canvas answer is ONE root Box with its own width and surface, as the design system's rules describe. Everything sits inside it.",
        "- Write the tree top-down, one statement per element that has children, so it appears while you write: the root Box first, then each section, then its leaves. Leaves (Txt, Img, Icon) are written inline in their parent's children.",
        "- Repeated items are written ONCE. Never type the same row, tile or pill structure more than twice: put the values in one list statement and draw it with @Each(list, \"r\", <template using r.field>), always with the template inline. Example: items = [{i: \"timer\", n: \"Warm up\", s: \"done\"}, {i: \"flame\", n: \"Main set\", s: \"next\"}] then rows = Box(@Each(items, \"r\", Box([Icon(r.i, \"w-5 h-5\"), Txt(r.n, \"text-h6 ...\")], \"flex items-center gap-3 ...\", {prompt: \"Tell me more about \" + r.n})), \"flex flex-col gap-2\"). A value can choose a class: \"w-6 h-6 rounded-circle \" + (r.s == \"done\" ? \"bg-status-success\" : \"bg-base-neutral\"). This is several times faster to write, and the rows cannot drift apart.",
      ],
    },
  ],
});

export function ThemedOpenUIRenderer({
  code,
  designSystem,
  onFormSubmit,
  isStreaming = false,
  queryResults,
  state,
  pushSeq,
  pushValues,
  onState,
}: {
  code: string;
  designSystem: DesignSystem;
  /** Values the assistant has just set on a live board: applied whenever pushSeq changes. */
  pushSeq?: number;
  pushValues?: Record<string, unknown>;
  /**
   * The interface's saved state ($variables and field values), to start from.
   * Read once, when the interface is first drawn.
   */
  state?: Record<string, unknown> | null;
  /** Called with the whole state whenever the person changes something. */
  onState?: (state: Record<string, unknown>) => void;
  /**
   * Rows for the program's Query statements, keyed by SQL text. They come
   * from the server (during the stream, then saved with the message); the
   * browser never runs a query itself.
   */
  queryResults?: Record<string, unknown> | null;
  /** Sends a follow-up prompt into the chat (buttons, chips, pickers, forms). */
  onFormSubmit?: (prompt: string, say?: string) => void;
  isStreaming?: boolean;
}) {
  const resolved = useMemo(
    () => resolveDesignSystem(designSystem || FALLBACK_DESIGN_SYSTEM),
    [designSystem]
  );

  useEffect(() => {
    loadDesignSystemFonts(resolved.raw.fontLinks);
  }, [resolved.raw.fontLinks]);

  // A Query statement asks for its rows here. The answer may not have arrived
  // yet while the message streams, so each request waits for its key.
  const results = useRef<Record<string, unknown>>({});
  const waiting = useRef<Map<string, Array<(value: unknown) => void>>>(new Map());
  // Rows a Query has already been given cannot be changed under it. When the same query comes back
  // with different rows (Refresh, or an edit to the table it reads), the board is drawn again from
  // the new rows; what the person did on it is kept, because the saved state is passed back in.
  const [dataEpoch, setDataEpoch] = useState(0);
  useEffect(() => {
    const before = results.current;
    const next = queryResults || {};
    const changed = Object.keys(next).some((key) => key in before && before[key] !== next[key] && JSON.stringify(before[key]) !== JSON.stringify(next[key]));
    results.current = next;
    if (changed) setDataEpoch((n) => n + 1);
    for (const [key, resolvers] of waiting.current) {
      if (key in results.current) {
        resolvers.forEach((resolve) => resolve(results.current[key]));
        waiting.current.delete(key);
      }
    }
  }, [queryResults]);
  // When the stream ends, a query that never got rows settles with none, so
  // the card shows its empty state instead of loading for ever.
  useEffect(() => {
    if (isStreaming) return;
    const id = setTimeout(() => {
      for (const [, resolvers] of waiting.current) resolvers.forEach((resolve) => resolve({ rows: [] }));
      waiting.current.clear();
    }, 400);
    return () => clearTimeout(id);
  }, [isStreaming, queryResults]);
  const toolProvider = useMemo(
    () => ({
      query_csv_sql: (args: Record<string, unknown>) => {
        const key = String(args?.sql || "").trim();
        if (key in results.current) return Promise.resolve(results.current[key]);
        return new Promise<unknown>((resolve) => {
          const list = waiting.current.get(key) || [];
          list.push(resolve);
          waiting.current.set(key, list);
        });
      },
      // The person's position, asked of the browser on a press (they may refuse): {lat, lng, accuracy in metres}.
      locate: () =>
        new Promise((resolve, reject) => {
          if (typeof navigator === "undefined" || !navigator.geolocation) return reject(new Error("This browser cannot share a location."));
          navigator.geolocation.getCurrentPosition(
            (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
            (e) => reject(new Error(e.code === 1 ? "Location was not allowed. Type an area instead." : "Your location could not be found. Type an area instead.")),
            { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }
          );
        }),
      // An app's own capabilities, run on a press: the result is the Mutation's data.
      ...Object.fromEntries(APP_TOOL_NAMES.map((name) => [name, (args: Record<string, unknown>) => runAppTool(name, args)])),
    }),
    []
  );

  // State. The renderer keeps what the person has changed when the program is
  // edited, which is what lets the assistant change a board without wiping the
  // person's work. The one case it does not cover is the assistant changing a
  // state variable itself (a new declaration line `$score = 0`): that must win
  // over what the person had, so it is passed in as a value to apply.
  const [seed, setSeed] = useState<Record<string, unknown> | undefined>(() => (state && Object.keys(state).length > 0 ? state : undefined));
  const declared = useRef<Map<string, string> | null>(null);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  // The state as the renderer last reported it. A forced value is written into it here, because the
  // renderer does not report values it was given: without this the next message would carry the old ones.
  const liveState = useRef<Record<string, unknown>>(state && Object.keys(state).length > 0 ? { ...state } : {});
  const force = useCallback((values: Record<string, unknown>) => {
    if (Object.keys(values).length === 0) return;
    liveState.current = { ...liveState.current, ...values };
    setSeed((old) => ({ ...(old || {}), ...values }));
    onStateRef.current?.(liveState.current);
  }, []);
  useEffect(() => {
    // Only whole lines count: the last line of a program still being written may be cut short.
    const text = isStreaming ? code.slice(0, code.lastIndexOf("\n") + 1) : code;
    const now = new Map<string, string>();
    for (const m of text.matchAll(/^(\$[A-Za-z_]\w*)[ \t]*=(?!=)[ \t]*(.+)$/gm)) now.set(m[1], m[2].trim());
    const before = declared.current;
    declared.current = now;
    if (!before) return;
    const forced: Record<string, unknown> = {};
    for (const [name, raw] of now) {
      if (!before.has(name) || before.get(name) === raw) continue;
      try {
        forced[name] = JSON.parse(raw);
      } catch {
        // Not a plain number or string: leave the value the person has.
      }
    }
    force(forced);
  }, [code, isStreaming, force]);

  // The assistant changing values (its move, a result): they arrive in `state`
  // after the board is open. Only what really changed is applied, so anything
  // the person did meanwhile to other values stays.
  const lastGiven = useRef(state);
  useEffect(() => {
    const before = (lastGiven.current || {}) as Record<string, unknown>;
    lastGiven.current = state;
    if (!state || state === before) return;
    const forced: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(state)) {
      if (JSON.stringify(before[name]) !== JSON.stringify(value)) forced[name] = value;
    }
    force(forced);
  }, [state, force]);
  // A push is applied as it is, whatever the values were before.
  const pushValuesRef = useRef(pushValues);
  pushValuesRef.current = pushValues;
  useEffect(() => {
    if (pushSeq !== undefined && pushValuesRef.current) force(pushValuesRef.current);
  }, [pushSeq, force]);

  const handleState = useCallback((snapshot: Record<string, unknown>) => {
    // The seed follows the live state, so applying it again later changes nothing the person did.
    liveState.current = snapshot;
    setSeed(snapshot);
    onStateRef.current?.(snapshot);
  }, []);

  // Canvas primitives are styled by class strings the model wrote; this makes
  // sure the page can compile them against this design system's tokens.
  useEffect(() => {
    ensureTokenRuntime(resolved);
  }, [resolved]);

  // A design system may ask for a hand-drawn finish: outlines and chart shapes redrawn as pencil strokes.
  const frameRef = useRef<HTMLDivElement>(null);
  const sketch = resolved.roles.finish === "sketch";
  useEffect(() => {
    if (!sketch || !frameRef.current) return;
    return startSketchFinish(frameRef.current);
  }, [sketch]);

  return (
    <DesignSystemContext.Provider value={resolved}>
      <FollowUpContext.Provider value={onFormSubmit}>
        <NestedStackContext.Provider value={false}>
          <CanvasFormProvider initial={seed}>
            {/* contain: a generated class can never place anything outside this box */}
            <div
              ref={frameRef}
              data-instruments={resolved.raw.slug === "skeuomorphism" || undefined}
              data-theme={resolved.raw.slug || undefined}
              className="w-full"
              style={{ ...(resolved.cssVars as React.CSSProperties), contain: "layout paint" }}
            >
              <Renderer
                key={dataEpoch}
                response={code}
                library={formaOpenUILibrary}
                isStreaming={isStreaming}
                toolProvider={toolProvider}
                initialState={seed}
                onStateUpdate={handleState}
                onAction={runSoundAction}
              />
            </div>
          </CanvasFormProvider>
        </NestedStackContext.Provider>
      </FollowUpContext.Provider>
    </DesignSystemContext.Provider>
  );
}
