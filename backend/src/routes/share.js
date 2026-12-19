const { withoutRetiredTheme } = require('../seeds');
/**
 * Public, read-only access to a shared page. No sign-in.
 *
 * What a visitor can do is fixed by the page itself:
 *   - read the page as it was saved;
 *   - ask for its data to be refreshed. The server then runs the SQL that is
 *     stored in the page, against the owner's files. A visitor never sends
 *     SQL, a file name or an id other than the link token, so there is
 *     nothing to inject and nothing else to reach.
 * Both are rate limited per address, and a refresh is reused for a short time
 * so many visitors cost one set of queries.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { publicPlan } = require('../services/outings');
const { getSessionContextSources } = require('../services/agent');
const { ARTIFACT_COLUMNS, refreshArtifactData } = require('../services/artifacts');

const router = express.Router();

const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
const refreshLimiter = rateLimit({ windowMs: 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false });

const TOKEN_RE = /^[\w-]{20,64}$/;
const REFRESH_TTL_MS = Number(process.env.SHARE_REFRESH_TTL_MS) || 30000;
const refreshed = new Map(); // artifact id -> { at, pending }

async function byToken(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const { rows } = await db.query(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE share_token = $1`, [token]);
  return rows[0] || null;
}

function shared(artifact) {
  return {
    kind: artifact.kind,
    title: artifact.title,
    subtitle: artifact.subtitle,
    sections: (artifact.sections || []).map((s) => ({ id: s.id, heading: s.heading, code: s.code, status: s.status, card: s.card,
      research: s.research && Object.fromEntries(Object.entries(s.research)
        .filter(([ref]) => s.code?.includes('"' + ref + '"'))
        .map(([ref, { pictureId, ...snapshot }]) => [ref, {
          ...snapshot, readOnly: true,
          sharedPlan: publicPlan(snapshot, artifact.state?.[s.id]?.['$route_' + snapshot.searchId]),
        }])) })),
    design_system_snapshot: withoutRetiredTheme(artifact).design_system_snapshot,
    query_results: artifact.query_results || {},
    updated_at: artifact.updated_at,
  };
}

router.get('/:token', readLimiter, async (req, res) => {
  try {
    const artifact = await byToken(req.params.token);
    if (!artifact) return res.status(404).json({ error: 'This link does not exist or is no longer shared.' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.json({ artifact: shared(artifact) });
  } catch (err) {
    console.error('Shared page error:', err);
    return res.status(500).json({ error: 'Failed to load the page' });
  }
});

router.post('/:token/refresh', refreshLimiter, async (req, res) => {
  try {
    const artifact = await byToken(req.params.token);
    if (!artifact) return res.status(404).json({ error: 'This link does not exist or is no longer shared.' });
    res.setHeader('Cache-Control', 'no-store');
    if (!artifact.session_id) {
      return res.json({ query_results: artifact.query_results || {} });
    }
    const last = refreshed.get(artifact.id);
    if (!last || Date.now() - last.at > REFRESH_TTL_MS) {
      const pending = getSessionContextSources(artifact.user_id, artifact.session_id).then((sources) =>
        refreshArtifactData(artifact, sources.filter((s) => s.kind === 'csv'))
      );
      refreshed.set(artifact.id, { at: Date.now(), pending });
      pending.catch(() => refreshed.delete(artifact.id));
    }
    return res.json({ query_results: await refreshed.get(artifact.id).pending });
  } catch (err) {
    console.error('Shared refresh error:', err);
    return res.status(500).json({ error: 'Failed to refresh the data' });
  }
});

module.exports = router;
