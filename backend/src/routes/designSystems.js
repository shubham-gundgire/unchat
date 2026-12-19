const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { DEFAULT_DESIGN_SYSTEM_SLUG } = require('../seeds');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const ASSET_DIR = path.join(__dirname, '../../uploads/design-assets');
fs.mkdirSync(ASSET_DIR, { recursive: true });

const ALLOWED_ASSET_EXTS = new Set(['.png', '.svg', '.jpg', '.jpeg', '.webp', '.gif']);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, ASSET_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_ASSET_EXTS.has(ext) ? ext : '.png';
      const rand = crypto.randomBytes(10).toString('hex');
      cb(null, `asset_${Date.now()}_${rand}${safeExt}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_ASSET_EXTS.has(ext)) {
      return cb(new Error('Only PNG, SVG, JPG, WEBP, and GIF assets are allowed'));
    }
    cb(null, true);
  },
});

function toSlug(name) {
  const base = String(name || 'custom-theme')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `theme-${crypto.randomBytes(3).toString('hex')}`;
}

function serializeRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    notes: row.notes || '',
    version: row.version || '1.0.0',
    fontLinks: Array.isArray(row.font_links) ? row.font_links : [],
    tokens: row.tokens || {},
    teamColors: row.team_colors || {},
    competitions: row.competitions || {},
    recipes: Array.isArray(row.recipes) ? row.recipes : [],
    isSystem: Boolean(row.is_system),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeTokensPayload(body) {
  const rawTokens = body.tokens && typeof body.tokens === 'object' ? body.tokens : {};
  // Keep the curated token categories the user wants (fonts, colors, radius, shadows, spacing, fontSize, fontWeight, borderWeight, gradients, backgroundImages, icons)
  const tokens = {
    fonts: rawTokens.fonts && typeof rawTokens.fonts === 'object' ? rawTokens.fonts : {},
    colors: rawTokens.colors && typeof rawTokens.colors === 'object' ? rawTokens.colors : {},
    radius: rawTokens.radius && typeof rawTokens.radius === 'object' ? rawTokens.radius : {},
    shadows: rawTokens.shadows && typeof rawTokens.shadows === 'object' ? rawTokens.shadows : {},
    textShadows: rawTokens.textShadows && typeof rawTokens.textShadows === 'object' ? rawTokens.textShadows : {},
    spacing: rawTokens.spacing && typeof rawTokens.spacing === 'object' ? rawTokens.spacing : {},
    fontSize: rawTokens.fontSize && typeof rawTokens.fontSize === 'object' ? rawTokens.fontSize : {},
    fontWeight: rawTokens.fontWeight && typeof rawTokens.fontWeight === 'object' ? rawTokens.fontWeight : {},
    borderWeight: rawTokens.borderWeight && typeof rawTokens.borderWeight === 'object' ? rawTokens.borderWeight : {},
    gradients: rawTokens.gradients && typeof rawTokens.gradients === 'object' ? rawTokens.gradients : {},
    backgroundImages:
      rawTokens.backgroundImages && typeof rawTokens.backgroundImages === 'object'
        ? rawTokens.backgroundImages
        : {},
    icons: rawTokens.icons && typeof rawTokens.icons === 'object' ? rawTokens.icons : {},
    // Semantic roles (brand logo, textures, display style) that components read instead of fixed asset keys.
    roles: rawTokens.roles && typeof rawTokens.roles === 'object' ? rawTokens.roles : {},
  };

  // Support both flat JSON keys ("tokens.teamColors") and nested (teamColors)
  const teamColors =
    body.teamColors ||
    body['tokens.teamColors'] ||
    rawTokens.teamColors ||
    {};
  const competitions =
    body.competitions ||
    body['tokens.competitions'] ||
    rawTokens.competitions ||
    {};

  const fontLinks = Array.isArray(body.fontLinks)
    ? body.fontLinks.filter((f) => f && typeof f.href === 'string' && f.href.trim())
    : [];

  // Recipes: reference OpenUI programs that teach the agent this design system's compositions.
  // `undefined` means the client did not send them, so an update keeps what is stored.
  const recipes = Array.isArray(body.recipes)
    ? body.recipes
        .filter((r) => r && typeof r.code === 'string' && r.code.trim())
        .slice(0, 20)
        .map((r) => ({
          id: String(r.id || '').slice(0, 60),
          when: String(r.when || '').slice(0, 200),
          code: String(r.code).slice(0, 6000),
        }))
    : undefined;

  return { tokens, teamColors, competitions, fontLinks, recipes };
}

// Public read for uploaded design system assets (strictly sanitized single filename)
router.get('/assets/:filename', (req, res) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!filename || filename !== req.params.filename || filename.includes('..')) {
    return res.status(400).json({ error: 'Invalid asset filename' });
  }
  const fullPath = path.join(ASSET_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Asset not found' });
  }
  return res.sendFile(fullPath);
});

router.use(requireAuth);

// List all available design systems (system + user's own)
const themeEditing = () => process.env.THEME_EDITING === 'true';

router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `
        SELECT *
        FROM design_systems
        WHERE is_system = TRUE OR (user_id = $1 AND $2::boolean)
        ORDER BY is_system DESC, (slug = $3) DESC, created_at ASC
      `,
      [req.user.id, themeEditing(), DEFAULT_DESIGN_SYSTEM_SLUG]
    );
    return res.json({ designSystems: rows.map(serializeRow) });
  } catch (err) {
    console.error('List design systems error:', err);
    return res.status(500).json({ error: 'Failed to load design systems' });
  }
});

// Get one design system by slug or UUID
router.get('/:slugOrId', async (req, res) => {
  const key = String(req.params.slugOrId || '').trim();
  try {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
    const { rows } = await db.query(
      isUuid
        ? `SELECT * FROM design_systems WHERE id = $1 AND (is_system = TRUE OR user_id = $2)`
        : `SELECT * FROM design_systems WHERE slug = $1 AND (is_system = TRUE OR user_id = $2)`,
      [key, req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'Design system not found' });
    }
    return res.json({ designSystem: serializeRow(rows[0]) });
  } catch (err) {
    console.error('Get design system error:', err);
    return res.status(500).json({ error: 'Failed to fetch design system' });
  }
});

// Create a new design system
// Themes are the built-in ones. Creating, editing, deleting and asset uploads
// are switched off unless THEME_EDITING=true is set for the server.
router.use((req, res, next) => {
  if (req.method === 'GET' || themeEditing()) return next();
  return res.status(403).json({ error: 'Themes are fixed. Pick one of the built-in themes in the chat.' });
});

router.post('/', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) {
    return res.status(400).json({ error: 'Design system name is required' });
  }

  try {
    let slug = toSlug(req.body?.slug || req.body?.id || name);
    const { rows: existing } = await db.query(
      'SELECT id FROM design_systems WHERE slug = $1',
      [slug]
    );
    if (existing.length > 0) {
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const { tokens, teamColors, competitions, fontLinks, recipes } = normalizeTokensPayload(req.body || {});
    const { rows } = await db.query(
      `
        INSERT INTO design_systems (
          slug, user_id, name, description, notes, version, font_links, tokens, team_colors, competitions, recipes, is_system
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, FALSE)
        RETURNING *
      `,
      [
        slug,
        req.user.id,
        name,
        String(req.body?.description || ''),
        String(req.body?.notes || ''),
        String(req.body?.version || '1.0.0'),
        JSON.stringify(fontLinks),
        JSON.stringify(tokens),
        JSON.stringify(teamColors),
        JSON.stringify(competitions),
        JSON.stringify(recipes || []),
      ]
    );

    return res.status(201).json({ designSystem: serializeRow(rows[0]) });
  } catch (err) {
    console.error('Create design system error:', err);
    return res.status(500).json({ error: err.message || 'Failed to create design system' });
  }
});

// Update an existing design system
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { rows: existingRows } = await db.query(
      `SELECT * FROM design_systems WHERE id = $1 AND (is_system = TRUE OR user_id = $2)`,
      [id, req.user.id]
    );
    if (!existingRows[0]) {
      return res.status(404).json({ error: 'Design system not found' });
    }

    const name = String(req.body?.name || existingRows[0].name).trim();
    const { tokens, teamColors, competitions, fontLinks, recipes } = normalizeTokensPayload(req.body || {});
    // The Studio does not edit roles or recipes yet; keep the stored ones unless the client sends them.
    if (!req.body?.tokens?.roles && existingRows[0].tokens?.roles) {
      tokens.roles = existingRows[0].tokens.roles;
    }

    const { rows } = await db.query(
      `
        UPDATE design_systems
        SET name = $1,
            description = $2,
            notes = $3,
            version = $4,
            font_links = $5::jsonb,
            tokens = $6::jsonb,
            team_colors = $7::jsonb,
            competitions = $8::jsonb,
            recipes = $10::jsonb,
            updated_at = NOW()
        WHERE id = $9
        RETURNING *
      `,
      [
        name,
        String(req.body?.description ?? existingRows[0].description ?? ''),
        String(req.body?.notes ?? existingRows[0].notes ?? ''),
        String(req.body?.version ?? existingRows[0].version ?? '1.0.0'),
        JSON.stringify(fontLinks),
        JSON.stringify(tokens),
        JSON.stringify(teamColors),
        JSON.stringify(competitions),
        id,
        JSON.stringify(recipes === undefined ? existingRows[0].recipes || [] : recipes),
      ]
    );

    return res.json({ designSystem: serializeRow(rows[0]) });
  } catch (err) {
    console.error('Update design system error:', err);
    return res.status(500).json({ error: 'Failed to update design system' });
  }
});

// Upload an SVG/PNG/image asset for icons or backgroundImages
router.post('/upload-asset', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No image or SVG file provided' });
  }
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const url = `${baseUrl}/api/design-systems/assets/${req.file.filename}`;
  return res.status(201).json({
    url,
    filename: req.file.filename,
    originalName: req.file.originalname,
  });
});

// Delete a user-created design system
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { rows } = await db.query(
      'SELECT id, is_system FROM design_systems WHERE id = $1 AND (is_system = TRUE OR user_id = $2)',
      [id, req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'Design system not found' });
    }
    const { rows: countRows } = await db.query(
      'SELECT COUNT(*)::int AS cnt FROM design_systems WHERE is_system = TRUE OR user_id = $1',
      [req.user.id]
    );
    if (countRows[0].cnt <= 1) {
      return res.status(400).json({ error: 'Cannot delete the last remaining design system' });
    }
    await db.query('DELETE FROM design_systems WHERE id = $1', [id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete design system error:', err);
    return res.status(500).json({ error: 'Failed to delete design system' });
  }
});

module.exports = router;
module.exports.serializeDesignSystemRow = serializeRow;
