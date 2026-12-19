const db = require('../db');
const { DEFAULT_DESIGN_SYSTEM, DEFAULT_DESIGN_SYSTEM_SLUG, SYSTEM_DESIGN_SYSTEMS, isRetiredTheme } = require('../seeds');
const { serializeDesignSystemRow } = require('../routes/designSystems');

function parseRgbLuminance(colorVal) {
  if (!colorVal || typeof colorVal !== 'string') return 0.5;
  const trimmed = colorVal.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    const r = parseInt(full.slice(0, 2), 16) || 0;
    const g = parseInt(full.slice(2, 4), 16) || 0;
    const b = parseInt(full.slice(4, 6), 16) || 0;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  const parts = trimmed.split('/')[0].trim().split(/[\s,]+/).map(Number);
  if (parts.length >= 3 && parts.every((n) => !Number.isNaN(n))) {
    return (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
  }
  return 0.5;
}

async function resolveDesignSystem(userId, slugOrId) {
  const key = String(slugOrId || DEFAULT_DESIGN_SYSTEM_SLUG).trim();
  if (key === DEFAULT_DESIGN_SYSTEM_SLUG || isRetiredTheme(key)) {
    return DEFAULT_DESIGN_SYSTEM;
  }
  // A system design system is read from the code that defines it, so it is the same on a new database.
  const system = SYSTEM_DESIGN_SYSTEMS.find((d) => d.slug === key);
  if (system) return system;
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);

  const { rows } = await db.query(
    isUuid
      ? `SELECT * FROM design_systems WHERE id = $1 AND (is_system = TRUE OR (user_id = $2 AND $3::boolean)) LIMIT 1`
      : `SELECT * FROM design_systems WHERE slug = $1 AND (is_system = TRUE OR (user_id = $2 AND $3::boolean)) LIMIT 1`,
    [key, userId, process.env.THEME_EDITING === 'true']
  );

  if (rows[0]) {
    return serializeDesignSystemRow(rows[0]);
  }

  return DEFAULT_DESIGN_SYSTEM;
}

/**
 * Turns a design system (data) into the part of the prompt that describes it.
 *
 * Nothing here knows about any one design system. Everything the model is told
 * comes from the row: tokens, roles, entities, assets, designer notes, recipes.
 * Adding a design system, a sport or a client is a data change.
 *
 * The directive is static for a given design-system version, so the agent
 * sends it as a cached system block.
 */
function compileDesignSystemDirective(ds) {
  const tokens = ds.tokens || {};
  const colors = tokens.colors || {};
  const fonts = tokens.fonts || {};
  const roles = tokens.roles || {};
  const bgImages = tokens.backgroundImages || {};
  const icons = tokens.icons || {};
  const entities = ds.teamColors || {};
  const recipes = Array.isArray(ds.recipes) ? ds.recipes : [];

  const safe = (k) => /^[a-z0-9][a-z0-9-]*$/i.test(k);
  const list = (obj, fmt) =>
    Object.entries(obj || {})
      .filter(([k, v]) => safe(k) && v !== undefined && v !== null && v !== '')
      .map(([k, v]) => fmt(k, String(v).trim()))
      .join(', ');

  const lines = [
    `# ACTIVE DESIGN SYSTEM: ${ds.name}`,
    '',
    'You apply this design system yourself, through the token classes and the designer rules below. A value that is not a token here does not exist.',
  ];
  if (ds.description) lines.push('', '## What it is', String(ds.description).trim());

  // Token classes: the model's whole palette. Values are shown so it can judge
  // contrast and scale; it writes the class, never the value.
  lines.push('', '## Token classes');
  const colourList = list(colors, (k, v) => `${k} (${v})`);
  if (colourList) {
    lines.push(
      `Colours, used as bg-<name>, text-<name>, border-<name>, fill-<name> (values are R G B): ${colourList}.`
    );
  }
  const sizeList = list(tokens.fontSize, (k, v) => `text-${k} (${v})`);
  if (sizeList) lines.push(`Type sizes: ${sizeList}.`);
  const fontList = list(fonts, (k, v) => `font-${k} (${v})`);
  if (fontList) lines.push(`Fonts: ${fontList}.`);
  const weightList = list(tokens.fontWeight, (k, v) => `font-${k} (${v})`);
  if (weightList) lines.push(`Weights: ${weightList}.`);
  const radiusList = list(tokens.radius, (k, v) => `rounded-${k} (${v})`);
  if (radiusList) lines.push(`Radii: ${radiusList}.`);
  const shadowList = list(tokens.shadows, (k) => `shadow-${k}`);
  if (shadowList) lines.push(`Shadows: ${shadowList}.`);
  const textShadowList = list(tokens.textShadows, (k) => `text-shadow-${k}`);
  if (textShadowList) lines.push(`Text shadows (lettering finishes): ${textShadowList}.`);
  const gradientList = list(tokens.gradients, (k, v) => `bg-${k} (${v})`);
  if (gradientList) lines.push(`Gradients (background classes): ${gradientList}.`);

  const cardWidth = tokens.roles && tokens.roles.cardWidth;
  if (cardWidth) lines.push(`Card width: ${cardWidth}. The class max-w-card is this width; every answer card is w-full max-w-card and its content is laid out for that width.`);

  if (ds.notes) lines.push('', '## Designer rules (follow these exactly)', String(ds.notes).trim());

  // Entities: one key gives name, short code, logo and colours.
  const entityKeys = Object.keys(entities);
  const entityLogos = new Set();
  if (entityKeys.length > 0) {
    lines.push(
      '',
      '## Entities',
      'Each key brings a name, a short code, a logo and colours: Img("crest:<key>") draws the logo, and Box(..., entity) makes bg-entity and text-entity-content that entity\'s colours. For anything not listed, write its plain name; never guess a key.'
    );
    for (const key of entityKeys) {
      const e = entities[key] || {};
      if (e.logo) entityLogos.add(e.logo);
      if (e.logoOnColor) entityLogos.add(e.logoOnColor);
      lines.push(`- ${key}: ${e.name || key}${e.short ? ` (${e.short})` : ''}`);
    }
  }

  // Competitions: one key gives the name, mark, action strip and badge colour.
  const competitions = ds.competitions && typeof ds.competitions === 'object' ? ds.competitions : {};
  const competitionAssets = new Set();
  if (Object.keys(competitions).length > 0) {
    lines.push(
      '',
      '## Competitions',
      'A competition comes from the data for that row, never from which entities appear. Leave it out when unknown. In visible text write the name exactly as listed.'
    );
    for (const [key, c] of Object.entries(competitions)) {
      if (!c) continue;
      for (const field of ['logo', 'logoOnDark', 'strip', 'header']) if (c[field]) competitionAssets.add(c[field]);
      lines.push(`- ${key}: ${c.name || key}${c.short && c.short !== c.name ? ` (short: ${c.short})` : ''}`);
    }
  }

  // Assets and icons the model may place itself, each with what it is for.
  // Left out: crests (reached by entity key) and competition art (reached by
  // competition key). The description comes from the design system's own
  // assetNotes, so a new design system documents its art as data.
  const assetNotes = tokens.assetNotes && typeof tokens.assetNotes === 'object' ? tokens.assetNotes : {};
  const assetKeys = Object.keys(bgImages).filter(
    (k) => safe(k) && !entityLogos.has(k) && (assetNotes[k] || !competitionAssets.has(k))
  );
  const described = assetKeys.filter((k) => assetNotes[k]);
  if (described.length > 0) {
    lines.push(
      '',
      '## Assets',
      'Use as Img("asset:<key>") or inside a class as bg-[url(\'asset:<key>\')]. These are the only images that exist besides crests and https URLs that came from the data.'
    );
    for (const k of described) lines.push(`- ${k}: ${assetNotes[k]}`);
  }
  const iconKeys = Object.keys(icons).filter((k) => safe(k) && String(icons[k]).trim().startsWith('<'));
  if (iconKeys.length > 0) {
    lines.push(
      '',
      '## Icons',
      `The design system's own icons, for Icon(name): ${iconKeys.join(', ')}. Prefer these; use a Lucide icon name only when none fits.`
    );
  }

  lines.push(
    '',
    '## Staying on-system',
    `- Brand marks and entities, when this design system lists any, belong to its own subject. When the request is about something else, keep the look and leave them out.`
  );

  if (recipes.length > 0) {
    lines.push(
      '',
      '## Reference compositions',
      'Designer-approved examples in this design system. They show the anatomy and the standard of craft: reuse their surfaces, type pairings, chips, controls and buttons exactly. They are deliberately different compositions: choose the opening and the body blocks from the content in front of you and never fall back to one skeleton. Do not copy their content.'
    );
    for (const r of recipes) {
      if (!r || !r.code) continue;
      lines.push('', `### ${r.id}${r.when ? `: ${r.when}` : ''}`, '<openui>', String(r.code).trim(), '</openui>');
    }
  }

  return lines.join('\n');
}

module.exports = {
  resolveDesignSystem,
  compileDesignSystemDirective,
};
