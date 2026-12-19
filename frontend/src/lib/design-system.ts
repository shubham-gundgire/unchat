export interface FontLink {
  href: string;
  family: string;
}

/**
 * An entity is anything the brand shows with its own identity: a club, a
 * player's team, a product line, a business unit. Components take one string
 * (`entity`) and the renderer resolves name, short code, logo and colours.
 */
export interface TeamColorEntry {
  name: string;
  color: string;
  text: string;
  /** Short code shown in dense layouts, e.g. "ARS". */
  short?: string;
  /** Asset key or URL of the entity's logo / crest. */
  logo?: string;
  /** Crest variant for coloured or dark surfaces (single-colour crests vanish there). */
  logoOnColor?: string;
  /** Other spellings that should resolve to this entity. */
  aliases?: string[];
}

/**
 * Semantic roles let components ask for "the brand logo" or "the card
 * texture" instead of naming one design system's asset keys in code.
 */
export interface DesignSystemRoles {
  /** "sketch" redraws every outline, divider and chart shape as a rough pencil stroke (see sketch-finish.ts). */
  finish?: "sketch";
  /** Classes that finish the ready-made form controls in this look (a choice chip, idle and picked). Without them a control uses the semantic colours. */
  controls?: { chip?: string; chipOn?: string };
  brandLogo?: string;
  brandLogoSecondary?: string;
  /** Single-colour mark for brand- or entity-coloured surfaces, where the full-colour logo would clash. */
  brandLogoOnColor?: string;
  /** Optional mark for light surfaces. Without it the brand logo is rendered as a solid dark silhouette there. */
  brandLogoOnLight?: string;
  texture?: string;
  textureOnBrand?: string;
  tableTexture?: string;
  tableTextureSecondary?: string;
  heroTexture?: string;
  /** Image behind the title band of list cards. */
  headerBand?: string;
  /** Backdrop of the single-person hero. */
  heroBackdrop?: string;
  /** Icon keys (inline SVG in tokens.icons). */
  iconExternal?: string;
  iconChevron?: string;
  iconPlayBadge?: string;
  iconPlay?: string;
  /** Gradient or colour token painted once behind a whole page (document, dashboard). */
  pageBackdrop?: string;
  /** Class string of a page section's root, when the page supplies the backdrop. */
  pageRoot?: string;
  /** Icon family that draws icon names: "phosphor". Without it icons are Lucide. */
  iconSet?: string;
  /** How charts are finished: style "ringed" (ringed bars, axis grid), "block", "tile", "pillar", "sticker" (flat bars with an ink outline) or "hatch" (pale hatched bars, one solid), and one colour token per series. */
  chart?: { style?: string; palette?: string[] };
  /** Class string of the card a canvas answer sits in. */
  canvasRoot?: string;
  /**
   * Which token plays each generic part. Kit components (forms, map, diagram,
   * table ...) are styled only through these, so they follow any design
   * system that fills this in. Colour parts name a colour token; radius a
   * radius token; fontDisplay a font token.
   */
  semantic?: {
    ink?: string;
    inkMuted?: string;
    onInk?: string;
    surface?: string;
    surfaceAlt?: string;
    line?: string;
    accent?: string;
    radius?: string;
    fontDisplay?: string;
  };
  /** Width of one answer card, e.g. "600px". Shells and canvas cards share it. */
  cardWidth?: string;
  fallbackLogo?: string;
  fallbackPhoto?: string;
  displayItalic?: boolean;
  displayUppercase?: boolean;
  layout?: "mobile" | "wide";
}

export interface ResolvedEntity {
  key: string;
  name: string;
  short: string;
  logo: string | null;
  /** Crest to use on the entity's own colour or any dark surface. */
  logoOnColor: string | null;
  /** "r,g,b" of the entity colour, for rgba() fades. */
  rgb: string;
  bg: string;
  text: string;
  isLight: boolean;
}

export interface CompetitionEntry {
  name: string;
  short?: string;
  /** Mark for light surfaces (asset key or URL). */
  logo?: string;
  logoOnDark?: string;
  /** Background of the action strip under a match card. */
  strip?: string;
  /** Title-band image used when a whole card belongs to this competition. */
  header?: string;
  color?: string;
  text?: string;
  /** CSS background for the competition badge; defaults to `color`. */
  badge?: string;
  aliases?: string[];
}

export interface ResolvedCompetition {
  key: string;
  name: string;
  short: string;
  logo: string | null;
  logoOnDark: string | null;
  strip: string | null;
  header: string | null;
  badge: string;
  text: string;
}

export interface DesignSystemTokens {
  fonts: Record<string, string>;
  colors: Record<string, string>;
  radius: Record<string, string>;
  shadows: Record<string, string>;
  /** Named text shadows, used as text-shadow-<name> (outlined or extruded lettering). */
  textShadows?: Record<string, string>;
  spacing: Record<string, string>;
  fontSize: Record<string, string>;
  fontWeight: Record<string, string>;
  borderWeight: Record<string, string>;
  gradients: Record<string, string>;
  backgroundImages: Record<string, string>;
  icons: Record<string, string>;
  roles?: DesignSystemRoles;
}

export interface DesignSystem {
  id: string;
  slug: string;
  name: string;
  description: string;
  notes: string;
  version: string;
  fontLinks: FontLink[];
  tokens: DesignSystemTokens;
  teamColors?: Record<string, TeamColorEntry>;
  competitions?: Record<string, CompetitionEntry>;
  /** Reference compositions in OpenUI Lang (prompt material; the Studio previews the first). */
  recipes?: { id: string; when?: string; code: string }[];
  isSystem?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ResolvedDesignSystem {
  raw: DesignSystem;
  isDark: boolean;
  isMobileFirst: boolean;
  displayItalic: boolean;
  swatches: [string, string, string];
  colors: {
    surfaceBase: string;
    surfaceElevated: string;
    surfaceOverlay: string;
    surfaceHigh: string;
    surfaceSubtle: string;
    surfaceContent: string;
    baseWhiteFocus: string;
    baseNeutral: string;
    baseNeutralContent2: string;
    surfaceContentMuted: string;
    baseBlack: string;
    baseWhite: string;
    brandPrimary: string;
    brandPrimary50: string;
    brandPrimary200: string;
    brandSecondary: string;
    statusSuccess: string;
    statusError: string;
    statusWarning: string;
    statusInfo: string;
    borderDefault: string;
    borderSubtle: string;
    borderStrong: string;
    borderPrimary: string;
    borderSecondary: string;
    borderInverse: string;
    overlayBlack: string;
    overlayBlackStrong: string;
    overlayWhite: string;
    overlayWhiteStrong: string;
    overlayPrimary: string;
    overlaySecondary: string;
    overlaySuccess: string;
    overlayError: string;
    chart: [string, string, string, string, string];
  };
  fonts: {
    sans: string;
    display: string;
    body: string;
  };
  fontSize: {
    h1: string;
    h2: string;
    h3: string;
    h4: string;
    h5: string;
    h6: string;
    sub3: string;
    sub5: string;
    sub6: string;
    sub7: string;
    body4: string;
    body5: string;
    body6: string;
  };
  radius: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    "2xl": string;
    pill: string;
    circle: string;
  };
  shadows: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    primary: string;
    focusRing: string;
  };
  borderWeight: {
    sm: string;
    md: string;
    lg: string;
  };
  gradients: {
    base: string;
    horiz: string;
    vert: string;
    horiz1: string;
  };
  displayUppercase: boolean;
  roles: DesignSystemRoles;
  /** Asset URL for a semantic role, or null when the design system has none. */
  roleAsset: (role: keyof DesignSystemRoles) => string | null;
  resolveAsset: (keyOrUrl?: string | null) => string | null;
  /** Resolve an entity by key, name, short code or alias. */
  resolveEntity: (ref?: string | null) => ResolvedEntity | null;
  /** Resolve a competition by key, name, short name or alias. */
  resolveCompetition: (ref?: string | null) => ResolvedCompetition | null;
  /** Inline SVG source of an icon key, or null. */
  iconSvg: (key?: string | null) => string | null;
  /** CSS custom properties that drive the token utility classes. */
  cssVars: Record<string, string>;
  resolveClub: (clubKey?: string | null) => { bg: string; text: string; isLight: boolean; name: string } | null;
}

/**
 * Converts a design token color value ("239 83 39", "239 83 39 / 0.15", "#EF5327", "rgb(...)")
 * into a valid CSS color string.
 */
export function parseColorToCss(raw?: string | null, fallback = "rgb(0 0 0)"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const v = raw.trim();
  if (!v) return fallback;
  if (v.startsWith("#") || v.startsWith("rgb") || v.startsWith("hsl") || v === "transparent") {
    return v;
  }
  // Handle "239 83 39 / 0.15" or "239 83 39"
  if (/^\d{1,3}\s+\d{1,3}\s+\d{1,3}(\s*\/\s*[\d.]+)?$/.test(v)) {
    return `rgb(${v})`;
  }
  // Handle "239,83,39"
  if (/^\d{1,3},\s*\d{1,3},\s*\d{1,3}$/.test(v)) {
    return `rgb(${v})`;
  }
  return v;
}

export function parseColorToHex(raw?: string | null, fallback = "#000000"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const v = raw.trim();
  if (v.startsWith("#") && (v.length === 7 || v.length === 4)) {
    if (v.length === 4) {
      return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
    }
    return v;
  }
  const nums = v.split("/")[0].trim().split(/[\s,]+/).map(Number);
  if (nums.length >= 3 && nums.every((n) => !Number.isNaN(n))) {
    const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    return `#${toHex(nums[0])}${toHex(nums[1])}${toHex(nums[2])}`;
  }
  return fallback;
}

export function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `${r} ${g} ${b}`;
}

export function parseRgbLuminance(raw?: string | null): number {
  if (!raw || typeof raw !== "string") return 0.5;
  const hex = parseColorToHex(raw, "#000000");
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const loadedFontUrls = new Set<string>();

export function loadDesignSystemFonts(fontLinks?: FontLink[]) {
  if (typeof document === "undefined" || !Array.isArray(fontLinks)) return;
  for (const link of fontLinks) {
    if (!link?.href || loadedFontUrls.has(link.href)) continue;
    loadedFontUrls.add(link.href);
    const el = document.createElement("link");
    el.rel = "stylesheet";
    el.href = link.href;
    el.setAttribute("data-ds-font", link.family || "custom");
    document.head.appendChild(el);
  }
}

export function resolveDesignSystem(ds: DesignSystem): ResolvedDesignSystem {
  const t = ds.tokens || ({} as DesignSystemTokens);
  const c = t.colors || {};
  const f = t.fonts || {};
  const r = t.radius || {};
  const s = t.shadows || {};
  const fs = t.fontSize || {};
  const bw = t.borderWeight || {};
  const g = t.gradients || {};
  const bgImages = t.backgroundImages || {};
  const icons = t.icons || {};
  const teamColors = ds.teamColors || {};

  const surfaceBaseRaw = c["surface-base"] || c["base-black"] || "0 0 0";
  const isDark = parseRgbLuminance(surfaceBaseRaw) < 0.45;
  const isMobileFirst =
    /mobile|450|500px/i.test(ds.description || "") ||
    /mobile|450|500px/i.test(ds.notes || "");
  const displayItalic =
    /italic/i.test(ds.notes || "") || /italic/i.test(ds.description || "");

  const surfaceBase = parseColorToCss(surfaceBaseRaw, isDark ? "rgb(0 0 0)" : "rgb(255 255 255)");
  const surfaceElevated = parseColorToCss(
    c["surface-elevated"],
    isDark ? "rgb(25 25 25)" : "rgb(248 250 252)"
  );
  const surfaceOverlay = parseColorToCss(
    c["surface-overlay"],
    isDark ? "rgb(30 30 30)" : "rgb(241 245 249)"
  );
  const surfaceHigh = parseColorToCss(
    c["surface-high"],
    isDark ? "rgb(60 60 60)" : "rgb(226 232 240)"
  );
  const surfaceSubtle = parseColorToCss(c["surface-subtle"], "rgb(241 241 241)");
  const surfaceContent = parseColorToCss(
    c["surface-content"],
    isDark ? "rgb(255 255 255)" : "rgb(17 17 19)"
  );
  const baseWhiteFocus = parseColorToCss(
    c["base-white-focus"],
    isDark ? "rgb(231 231 231)" : "rgb(55 65 81)"
  );
  const baseNeutral = parseColorToCss(c["base-neutral"], "rgb(109 109 109)");
  const baseNeutralContent2 = parseColorToCss(
    c["base-neutral-content-2"],
    isDark ? "rgb(136 136 136)" : "rgb(100 116 139)"
  );
  const surfaceContentMuted = parseColorToCss(
    c["surface-content-muted"],
    "rgb(109 109 109)"
  );
  const baseBlack = parseColorToCss(c["base-black"], "rgb(0 0 0)");
  const baseWhite = parseColorToCss(c["base-white"], "rgb(255 255 255)");

  const brandPrimary = parseColorToCss(c["brand-primary"], "rgb(239 83 39)");
  const brandPrimary50 = parseColorToCss(c["brand-primary-50"], "rgb(0 174 239)");
  const brandPrimary200 = parseColorToCss(c["brand-primary-200"], "rgb(186 164 105)");
  const brandSecondary = parseColorToCss(c["brand-secondary"], "rgb(187 41 187)");

  const statusSuccess = parseColorToCss(c["status-success"], "rgb(0 152 43)");
  const statusError = parseColorToCss(c["status-error"], "rgb(235 0 0)");
  const statusWarning = parseColorToCss(c["status-warning"], "rgb(255 191 0)");
  const statusInfo = parseColorToCss(c["status-info"], "rgb(67 164 255)");

  const borderDefault = parseColorToCss(
    c["border-default"],
    isDark ? "rgb(30 30 30)" : "rgb(229 231 235)"
  );
  const borderSubtle = parseColorToCss(
    c["border-subtle"],
    isDark ? "rgb(25 25 25)" : "rgb(243 244 246)"
  );
  const borderStrong = parseColorToCss(
    c["border-strong"],
    isDark ? "rgb(60 60 60)" : "rgb(209 213 219)"
  );
  const borderPrimary = parseColorToCss(c["border-primary"], brandPrimary);
  const borderSecondary = parseColorToCss(c["border-secondary"], brandSecondary);
  const borderInverse = parseColorToCss(c["border-inverse"], "rgb(209 209 209)");

  const overlayBlack = parseColorToCss(c["overlay-black"], "rgb(0 0 0 / 0.2)");
  const overlayBlackStrong = parseColorToCss(c["overlay-black-strong"], "rgb(0 0 0 / 0.65)");
  const overlayWhite = parseColorToCss(c["overlay-white"], "rgb(255 255 255 / 0.2)");
  const overlayWhiteStrong = parseColorToCss(c["overlay-white-strong"], "rgb(255 255 255 / 0.65)");
  const overlayPrimary = parseColorToCss(c["overlay-primary"], "rgb(239 83 39 / 0.15)");
  const overlaySecondary = parseColorToCss(c["overlay-secondary"], "rgb(187 41 187 / 0.15)");
  const overlaySuccess = parseColorToCss(c["overlay-success"], "rgb(0 152 43 / 0.15)");
  const overlayError = parseColorToCss(c["overlay-error"], "rgb(235 0 0 / 0.15)");

  const roles: DesignSystemRoles = { ...(t.roles || {}) };
  if (roles.displayItalic === undefined) roles.displayItalic = displayItalic;
  if (roles.layout === undefined) roles.layout = isMobileFirst ? "mobile" : "wide";

  const norm = (v: string) =>
    v
      .toLowerCase()
      .trim()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

  const lookupAsset = (key: string): string | null =>
    bgImages[key] || (icons[key] && !icons[key].trim().startsWith("<") ? icons[key] : null) || null;

  // Index every entity by key, name, short code and alias so the model can
  // refer to "arsenal", "Arsenal", "ARS" or an alias and get the same result.
  const entityIndex = new Map<string, string>();
  for (const [key, entry] of Object.entries(teamColors)) {
    if (!entry) continue;
    entityIndex.set(norm(key), key);
    if (entry.name) entityIndex.set(norm(entry.name), key);
    if (entry.short) entityIndex.set(norm(entry.short), key);
    for (const alias of entry.aliases || []) entityIndex.set(norm(alias), key);
  }

  const resolveEntity = (ref?: string | null): ResolvedEntity | null => {
    if (!ref || typeof ref !== "string") return null;
    const key = entityIndex.get(norm(ref));
    if (!key) return null;
    const entry = teamColors[key];
    const logoRef = entry.logo || "";
    const logo =
      lookupAsset(logoRef) ||
      (/^https?:\/\//i.test(logoRef) ? logoRef : null) ||
      (roles.fallbackLogo ? lookupAsset(roles.fallbackLogo) : null);
    const rgbParts = String(entry.color || "").match(/\d{1,3}/g) || [];
    return {
      key,
      name: entry.name || key,
      short: entry.short || (entry.name || key).slice(0, 3).toUpperCase(),
      logo,
      logoOnColor: (entry.logoOnColor && lookupAsset(entry.logoOnColor)) || logo,
      rgb: rgbParts.length >= 3 ? rgbParts.slice(0, 3).join(",") : "0,0,0",
      bg: parseColorToCss(entry.color, brandPrimary),
      text: parseColorToCss(entry.text, baseWhite),
      isLight: parseRgbLuminance(entry.color) > 0.55,
    };
  };

  const resolveAsset = (keyOrUrl?: string | null): string | null => {
    if (!keyOrUrl || typeof keyOrUrl !== "string") return null;
    const trimmed = keyOrUrl.trim();
    if (!trimmed) return null;
    const direct = lookupAsset(trimmed);
    if (direct) return direct;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    // An entity reference where a logo was expected resolves to its logo.
    const entity = resolveEntity(trimmed);
    return entity ? entity.logo : null;
  };

  const roleAsset = (role: keyof DesignSystemRoles): string | null => {
    const ref = roles[role];
    return typeof ref === "string" ? lookupAsset(ref) || null : null;
  };

  const competitions = ds.competitions || {};
  const competitionIndex = new Map<string, string>();
  for (const [key, entry] of Object.entries(competitions)) {
    if (!entry) continue;
    competitionIndex.set(norm(key), key);
    if (entry.name) competitionIndex.set(norm(entry.name), key);
    if (entry.short) competitionIndex.set(norm(entry.short), key);
    for (const alias of entry.aliases || []) competitionIndex.set(norm(alias), key);
  }
  const assetOrUrl = (ref?: string): string | null =>
    !ref ? null : lookupAsset(ref) || (/^https?:\/\//i.test(ref) ? ref : null);
  const resolveCompetition = (ref?: string | null): ResolvedCompetition | null => {
    if (!ref || typeof ref !== "string") return null;
    const key = competitionIndex.get(norm(ref));
    if (!key) return null;
    const entry = competitions[key];
    const color = parseColorToCss(entry.color, brandPrimary);
    return {
      key,
      name: entry.name || key,
      short: entry.short || entry.name || key,
      logo: assetOrUrl(entry.logo),
      logoOnDark: assetOrUrl(entry.logoOnDark) || assetOrUrl(entry.logo),
      strip: assetOrUrl(entry.strip),
      header: assetOrUrl(entry.header),
      badge: entry.badge || color,
      text: parseColorToCss(entry.text, baseWhite),
    };
  };

  const iconSvg = (key?: string | null): string | null => {
    const v = key ? icons[key] : null;
    return v && v.trim().startsWith("<") ? v : null;
  };

  // The token utility classes (bg-surface-subtle, text-h3, font-ciron,
  // rounded-pill ...) read these variables, so one stylesheet serves every
  // design system and every message keeps its own snapshot's values.
  const cssVars: Record<string, string> = {};
  const triplet = (v: string) => (/^[\d.\s/%]+$/.test(v.trim()) ? `rgb(${v.trim()})` : v.trim());
  for (const [k, v] of Object.entries(c)) if (v) cssVars[`--c-${k}`] = triplet(String(v));
  for (const [k, v] of Object.entries(r)) if (v) cssVars[`--r-${k}`] = String(v);
  const sem = roles.semantic || {};
  const semColour: [string, string | undefined][] = [
    ["ink", sem.ink], ["ink-muted", sem.inkMuted], ["on-ink", sem.onInk], ["surface", sem.surface],
    ["surface-alt", sem.surfaceAlt], ["line", sem.line], ["accent", sem.accent],
  ];
  for (const [part, token] of semColour) if (token && c[token]) cssVars[`--k-${part}`] = triplet(String(c[token]));
  if (sem.radius && r[sem.radius]) cssVars["--k-radius"] = String(r[sem.radius]);
  if (sem.fontDisplay && f[sem.fontDisplay]) cssVars["--k-font-display"] = String(f[sem.fontDisplay]);
  if (roles.cardWidth && /^\d{2,4}px$/.test(String(roles.cardWidth))) cssVars["--card-w"] = String(roles.cardWidth);
  for (const [k, v] of Object.entries(f)) if (v) cssVars[`--f-${k}`] = String(v);
  for (const [k, v] of Object.entries(fs)) if (v) cssVars[`--fs-${k}`] = String(v);
  for (const [k, v] of Object.entries(t.fontWeight || {})) if (v) cssVars[`--fw-${k}`] = String(v);
  for (const [k, v] of Object.entries(t.shadows || {})) if (v) cssVars[`--s-${k}`] = String(v);
  for (const [k, v] of Object.entries(t.textShadows || {})) if (v) cssVars[`--ts-${k}`] = String(v);
  for (const [k, v] of Object.entries(t.gradients || {})) if (v) cssVars[`--g-${k}`] = String(v);

  const resolveClub = (clubKey?: string | null) => {
    const entity = resolveEntity(clubKey);
    if (!entity) return null;
    return { bg: entity.bg, text: entity.text, isLight: entity.isLight, name: entity.name };
  };

  return {
    raw: ds,
    isDark,
    isMobileFirst: roles.layout ? roles.layout === "mobile" : isMobileFirst,
    displayItalic: roles.displayItalic ?? displayItalic,
    displayUppercase: roles.displayUppercase ?? false,
    roles,
    roleAsset,
    resolveEntity,
    resolveCompetition,
    iconSvg,
    cssVars,
    swatches: [
      parseColorToHex(c["surface-base"], "#000000"),
      parseColorToHex(c["brand-primary"], "#EF5327"),
      parseColorToHex(c["brand-secondary"] || c["brand-primary-50"], "#BB29BB"),
    ],
    colors: {
      surfaceBase,
      surfaceElevated,
      surfaceOverlay,
      surfaceHigh,
      surfaceSubtle,
      surfaceContent,
      baseWhiteFocus,
      baseNeutral,
      baseNeutralContent2,
      surfaceContentMuted,
      baseBlack,
      baseWhite,
      brandPrimary,
      brandPrimary50,
      brandPrimary200,
      brandSecondary,
      statusSuccess,
      statusError,
      statusWarning,
      statusInfo,
      borderDefault,
      borderSubtle,
      borderStrong,
      borderPrimary,
      borderSecondary,
      borderInverse,
      overlayBlack,
      overlayBlackStrong,
      overlayWhite,
      overlayWhiteStrong,
      overlayPrimary,
      overlaySecondary,
      overlaySuccess,
      overlayError,
      chart: [brandPrimary, brandPrimary50, brandPrimary200, statusSuccess, statusInfo],
    },
    fonts: {
      sans: f.sans || f.body || "Archivo, -apple-system, BlinkMacSystemFont, sans-serif",
      display: f.display || f.ciron || f.sans || "Ciron, Archivo, sans-serif",
      body: f.body || f.sans || "Archivo, -apple-system, BlinkMacSystemFont, sans-serif",
    },
    fontSize: {
      h1: fs.h1 || "36px",
      h2: fs.h2 || "24px",
      h3: fs.h3 || "20px",
      h4: fs.h4 || "18px",
      h5: fs.h5 || "16px",
      h6: fs.h6 || "14px",
      sub3: fs["sub-3"] || "16px",
      sub5: fs["sub-5"] || "14px",
      sub6: fs["sub-6"] || "12px",
      sub7: fs["sub-7"] || "10px",
      body4: fs["body-4"] || "16px",
      body5: fs["body-5"] || "14px",
      body6: fs["body-6"] || "12px",
    },
    radius: {
      xs: r.xs || "2px",
      sm: r.sm || "4px",
      md: r.md || "8px",
      lg: r.lg || "12px",
      xl: r.xl || "16px",
      "2xl": r["2xl"] || "24px",
      pill: r.pill || "999px",
      circle: r.circle || "50%",
    },
    shadows: {
      xs: s.xs || "none",
      sm: s.sm || "none",
      md: s.md || "none",
      lg: s.lg || "none",
      xl: s.xl || "none",
      primary: s.primary || "none",
      focusRing: s["focus-ring"] || `0 0 0 2px ${brandPrimary}`,
    },
    borderWeight: {
      sm: bw.sm || "1px",
      md: bw.md || "2px",
      lg: bw.lg || "3px",
    },
    gradients: {
      base:
        g["gradient-base"] ||
        "linear-gradient(180deg, rgb(0 0 0 / 0) 0%, rgb(0 0 0 / 1) 100%)",
      horiz:
        g["gradient-horiz"] ||
        `linear-gradient(90deg, rgb(245 158 11) 0%, ${brandPrimary} 100%)`,
      vert:
        g["gradient-vert"] ||
        `linear-gradient(180deg, rgb(245 158 11) 0%, ${brandPrimary} 100%)`,
      horiz1:
        g["gradient-horiz-1"] ||
        `linear-gradient(90deg, ${brandPrimary} 0%, ${brandSecondary} 100%)`,
    },
    resolveAsset,
    resolveClub,
  };
}

/**
 * What a card is drawn with before the design systems have loaded, or when a
 * saved answer carries none. Deliberately plain: the real design systems live
 * in the database (seeded from backend/src/seeds).
 */
export const FALLBACK_DESIGN_SYSTEM: DesignSystem = {
  id: "fallback",
  slug: "fallback",
  name: "Default",
  isSystem: true,
  version: "1.0.0",
  description: "Neutral light fallback.",
  notes: "",
  fontLinks: [],
  tokens: {
    fonts: { body: "system-ui, sans-serif", sans: "system-ui, sans-serif", display: "system-ui, sans-serif" },
    colors: {
      "base-black": "17 17 19",
      "base-white": "255 255 255",
      "base-neutral": "101 99 97",
      "surface-base": "255 255 255",
      "surface-elevated": "255 255 255",
      "surface-overlay": "246 246 247",
      "surface-high": "236 236 238",
      "surface-subtle": "243 243 244",
      "surface-content": "17 17 19",
      "surface-content-muted": "101 99 97",
      "border-default": "17 17 19 / 0.08",
      "border-inverse": "17 17 19 / 0.12",
      "brand-primary": "17 17 19",
      "brand-secondary": "45 49 56",
      "status-success": "68 181 143",
      "status-error": "199 101 104",
      "status-warning": "222 170 60",
      "status-info": "69 123 209",
    },
    radius: { none: "0", xs: "4px", sm: "6px", md: "10px", lg: "14px", xl: "22px", "2xl": "28px", pill: "999px", circle: "50%" },
    shadows: { none: "none", sm: "0 1px 2px 0 rgb(24 28 48 / 0.06)", md: "0 6px 16px -6px rgb(24 28 48 / 0.16)" },
    spacing: {},
    fontSize: {
      h1: "34px", h2: "26px", h3: "22px", h4: "18px", h5: "16px", h6: "14px",
      "sub-1": "18px", "sub-2": "16px", "sub-3": "15px", "sub-4": "14px", "sub-5": "13px", "sub-6": "12px", "sub-7": "11px",
      "body-1": "18px", "body-2": "16px", "body-3": "15px", "body-4": "14px", "body-5": "13px", "body-6": "12px", "body-7": "11px",
    },
    fontWeight: { regular: "400", medium: "500", semibold: "600", bold: "700", black: "800" },
    borderWeight: {},
    gradients: {},
    backgroundImages: {},
    icons: {},
    roles: {
      cardWidth: "600px", layout: "wide", displayItalic: false,
      semantic: {
        ink: "surface-content", inkMuted: "surface-content-muted", onInk: "base-white",
        surface: "surface-base", surfaceAlt: "surface-subtle", line: "border-default",
        accent: "brand-secondary", radius: "lg", fontDisplay: "display",
      },
    },
  },
  teamColors: {},
} as unknown as DesignSystem;
