const DEFAULT_DESIGN_SYSTEM = require('./lilac');
const SYSTEM_DESIGN_SYSTEMS = [
  DEFAULT_DESIGN_SYSTEM, require('./skeuomorphism'), require('./quest'), require('./sketchbook'),
  require('./bonfire'), require('./paprika'), require('./signal'),
];
const DEFAULT_DESIGN_SYSTEM_SLUG = DEFAULT_DESIGN_SYSTEM.slug;
const RETIRED_DESIGN_SYSTEM_SLUGS = [
  'wsl-default', 'glass', 'blueprint', 'orbit', 'lumen', 'frost', 'canvas-light', 'fallback',
  'arcade', 'blaze', 'halo', 'tactile', 'campus', 'whiteboard', 'drop',
];

function isRetiredTheme(slug) {
  return RETIRED_DESIGN_SYSTEM_SLUGS.includes(slug) || String(slug || '').startsWith('showcase-');
}

// Keep the original snapshots available for recovery. Only substitute the
// neutral tokens when presenting a record that references a retired theme.
function withoutRetiredTheme(row) {
  if (!row || row.design_system_snapshot?.slug === "fallback" || !isRetiredTheme(row.design_system_snapshot?.slug || row.theme_id)) return row;
  return { ...row, theme_id: 'fallback', design_system_snapshot: require('../generated/fallback.json') };
}

module.exports = { isRetiredTheme, withoutRetiredTheme, SYSTEM_DESIGN_SYSTEMS, DEFAULT_DESIGN_SYSTEM, DEFAULT_DESIGN_SYSTEM_SLUG, RETIRED_DESIGN_SYSTEM_SLUGS };
