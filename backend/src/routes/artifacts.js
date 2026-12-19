const { withoutRetiredTheme } = require('../seeds');
/**
 * Pages beside the chat (documents and dashboards): read, edit one section,
 * add or remove a section, refresh the data, and share by link.
 */
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { getSessionContextSources, buildArtifactContext } = require('../services/agent');
const { ARTIFACT_COLUMNS, reviseArtifact, resumeArtifact, refreshArtifactData, markWriting, settledSections } = require('../services/artifacts');
const { saveBoardState } = require('../services/boardState');

const router = express.Router();
const { appPredicate } = require('../services/appLibrary');

function appUrl() {
  // FRONTEND_URL may list several origins (comma separated); links use the first.
  return (process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/$/, '');
}

/** The artifact as a browser may see it. The owner's id never leaves the server. */
function publicArtifact(row) {
  if (!row) return null;
  const { user_id: _userId, share_token: token, ...rest } = withoutRetiredTheme(row);
  return { ...rest, sections: settledSections(row), shared: Boolean(token), share_url: token ? `${appUrl()}/s/${token}` : null };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadOwned(req, res) {
  if (!UUID_RE.test(req.params.id)) {
    res.status(404).json({ error: 'Page not found' });
    return null;
  }
  const { rows } = await db.query(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id = $1 AND user_id = $2`, [
    req.params.id,
    req.user.id,
  ]);
  if (!rows[0]) {
    res.status(404).json({ error: 'Page not found' });
    return null;
  }
  return rows[0];
}

router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const sessionId = String(req.query.sessionId || '');
    const bySession = UUID_RE.test(sessionId);
    const { rows } = await db.query(
      `SELECT id, kind, title, subtitle, session_id, share_token IS NOT NULL AS shared,
              jsonb_array_length(sections) AS "sectionCount", created_at, updated_at
       FROM artifacts WHERE user_id = $1 ${bySession ? 'AND session_id = $2' : ''}
       ORDER BY updated_at DESC LIMIT 100`,
      bySession ? [req.user.id, sessionId] : [req.user.id]
    );
    return res.json({ artifacts: rows });
  } catch (err) {
    console.error('List artifacts error:', err);
    return res.status(500).json({ error: 'Failed to list pages' });
  }
});

// The person's apps: boards with behaviour (they keep state and change it), the same
// test the agent uses to put an answer on the board. Each comes with its program, its
// design system and its saved state, so the Apps page can draw a real preview.
router.get('/apps', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, a.kind, a.title, a.subtitle, a.session_id, s.title AS session_title,
              a.share_token IS NOT NULL AS shared, a.sections, a.state, a.design_system_snapshot,
              a.created_at, a.updated_at
       FROM artifacts a LEFT JOIN sessions s ON s.id = a.session_id
       WHERE a.user_id = $1 AND a.app_archived_at IS NULL AND ${appPredicate}
       ORDER BY a.updated_at DESC LIMIT 60`,
      [req.user.id]
    );
    return res.json({
      apps: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        subtitle: r.subtitle || '',
        session_id: r.session_id,
        session_title: r.session_title || '',
        shared: r.shared,
        sections: (r.sections || []).map((sec) => ({ id: sec.id, heading: sec.heading, code: sec.code || '', status: sec.status, card: sec.card, research: sec.research })),
        state: r.state || {},
        design_system_snapshot: withoutRetiredTheme(r).design_system_snapshot,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    });
  } catch (err) {
    console.error('List apps error:', err);
    return res.status(500).json({ error: 'Failed to list apps' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    return res.json({ artifact: publicArtifact(artifact) });
  } catch (err) {
    console.error('Get artifact error:', err);
    return res.status(500).json({ error: 'Failed to load the page' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    // Whether opening the board brings a stale one up to date by itself.
    if (typeof req.body?.auto_refresh === 'boolean' && req.body?.title === undefined) {
      const out = await db.query(`UPDATE artifacts SET auto_refresh = $1 WHERE id = $2 RETURNING ${ARTIFACT_COLUMNS}`, [
        req.body.auto_refresh,
        artifact.id,
      ]);
      return res.json({ artifact: publicArtifact(out.rows[0]) });
    }
    const title = String(req.body?.title || '').trim().slice(0, 140);
    if (!title) return res.status(400).json({ error: 'Title cannot be empty' });
    const { rows } = await db.query(
      `UPDATE artifacts SET title = $1, updated_at = NOW() WHERE id = $2 RETURNING ${ARTIFACT_COLUMNS}`,
      [title, artifact.id]
    );
    return res.json({ artifact: publicArtifact(rows[0]) });
  } catch (err) {
    console.error('Rename artifact error:', err);
    return res.status(500).json({ error: 'Failed to rename the page' });
  }
});

/**
 * Saves what the person has done on a board (its state variables), so it is
 * there when the board is opened again and when the assistant next reads it.
 * Body: {state: {sectionId: {"$name": value}}}. Does not count as an edit.
 */
router.put('/:id/state', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Page not found' });
    const state = await saveBoardState({ artifactId: req.params.id, userId: req.user.id, state: req.body?.state });
    return res.json({ ok: Boolean(state) });
  } catch (err) {
    console.error('Save board state error:', err);
    return res.status(500).json({ error: 'Failed to save the board state' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    await db.query('DELETE FROM artifacts WHERE id = $1', [artifact.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete artifact error:', err);
    return res.status(500).json({ error: 'Failed to delete the page' });
  }
});

// Only one edit of a page runs at a time, so two edits cannot overwrite each other.
const revising = new Set();

/**
 * Change one section (sectionId) or add one (afterId), from an instruction.
 * Answers as a stream of server-sent events, like a chat turn.
 */
router.post('/:id/revise', async (req, res) => {
  let streaming = false;
  const send = (event, data) => {
    if (!streaming || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  let locked = null;
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    const instruction = String(req.body?.instruction || '').trim();
    if (!instruction) return res.status(400).json({ error: 'Say what to change' });
    if (instruction.length > 2000) return res.status(400).json({ error: 'The instruction is too long' });
    if (revising.has(artifact.id)) return res.status(409).json({ error: 'This page is already being changed. Try again in a moment.' });
    revising.add(artifact.id);
    markWriting(artifact.id, true);
    locked = artifact.id;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    streaming = true;

    const ctx = await buildArtifactContext({
      userId: req.user.id,
      sessionId: artifact.session_id,
      designSystem: artifact.design_system_snapshot,
      modelId: req.body?.modelId,
      userMessage: instruction,
    });
    const saved = await reviseArtifact({
      ctx,
      artifact,
      sectionId: req.body?.sectionId || null,
      afterId: req.body?.afterId || null,
      instruction,
      pointed: req.body?.pointed || '',
      emit: (event) => send(event.type, event),
    });
    const u = ctx.usage;
    console.log(`[artifact] revise model=${ctx.model} in=${u.input} out=${u.output} cacheRead=${u.cacheRead} cacheWrite=${u.cacheWrite}`);
    send('done', { artifact: publicArtifact(saved) });
    return res.end();
  } catch (err) {
    console.error('Revise artifact error:', err);
    const error = err.message || 'The change could not be made';
    if (streaming) {
      send('error', { error });
      return res.end();
    }
    return res.status(500).json({ error });
  } finally {
    if (locked) {
      revising.delete(locked);
      markWriting(locked, false);
    }
  }
});

/** Finish a page whose writing was interrupted: writes every section that has no content. */
router.post('/:id/resume', async (req, res) => {
  let streaming = false;
  const send = (event, data) => {
    if (!streaming || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  let locked = null;
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    if (revising.has(artifact.id)) return res.status(409).json({ error: 'This page is already being written. Try again in a moment.' });
    revising.add(artifact.id);
    markWriting(artifact.id, true);
    locked = artifact.id;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    streaming = true;
    const ctx = await buildArtifactContext({
      userId: req.user.id,
      sessionId: artifact.session_id,
      designSystem: artifact.design_system_snapshot,
      modelId: req.body?.modelId,
      userMessage: artifact.title,
      // Sections whose brief never arrived are written from the conversation.
      history: artifact.session_id
        ? (await db.query('SELECT role, COALESCE(prompt, content) AS content, openui_code FROM messages WHERE session_id = $1 ORDER BY created_at ASC', [artifact.session_id])).rows
        : [],
    });
    const saved = await resumeArtifact({ ctx, artifact, emit: (event) => send(event.type, event) });
    markWriting(artifact.id, false);
    send('done', { artifact: publicArtifact(saved) });
    return res.end();
  } catch (err) {
    console.error('Resume artifact error:', err);
    const error = err.message || 'The page could not be finished';
    if (streaming) {
      send('error', { error });
      return res.end();
    }
    return res.status(500).json({ error });
  } finally {
    if (locked) {
      revising.delete(locked);
      markWriting(locked, false);
    }
  }
});

router.delete('/:id/sections/:sectionId', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    const sections = (artifact.sections || []).filter((s) => s.id !== req.params.sectionId);
    if (sections.length === artifact.sections.length) return res.status(404).json({ error: 'Section not found' });
    if (sections.length === 0) return res.status(400).json({ error: 'A page needs at least one section' });
    const { rows } = await db.query(
      `UPDATE artifacts SET sections = $1::jsonb, updated_at = NOW() WHERE id = $2 RETURNING ${ARTIFACT_COLUMNS}`,
      [JSON.stringify(sections), artifact.id]
    );
    return res.json({ artifact: publicArtifact(rows[0]) });
  } catch (err) {
    console.error('Delete section error:', err);
    return res.status(500).json({ error: 'Failed to remove the section' });
  }
});

/** Move a section up or down by one. */
router.post('/:id/sections/:sectionId/move', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    const sections = [...(artifact.sections || [])];
    const from = sections.findIndex((s) => s.id === req.params.sectionId);
    const to = from + (req.body?.direction === 'up' ? -1 : 1);
    if (from < 0) return res.status(404).json({ error: 'Section not found' });
    if (to < 0 || to >= sections.length) return res.json({ artifact: publicArtifact(artifact) });
    [sections[from], sections[to]] = [sections[to], sections[from]];
    const { rows } = await db.query(
      `UPDATE artifacts SET sections = $1::jsonb, updated_at = NOW() WHERE id = $2 RETURNING ${ARTIFACT_COLUMNS}`,
      [JSON.stringify(sections), artifact.id]
    );
    return res.json({ artifact: publicArtifact(rows[0]) });
  } catch (err) {
    console.error('Move section error:', err);
    return res.status(500).json({ error: 'Failed to move the section' });
  }
});

/** The tables a dashboard's figures are read from, for "Edit source". */
router.get('/:id/tables', async (req, res) => {
  try {
    const { pageTables } = require('../services/tableEdit');
    return res.json({ tables: await pageTables(req.user.id, req.params.id) });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('Page tables error:', err);
    return res.status(500).json({ error: 'Failed to list the tables' });
  }
});

/** Run the page's queries again against the current files. */
router.post('/:id/refresh', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    if (!artifact.session_id) return res.json({ query_results: artifact.query_results || {} });
    const sources = await getSessionContextSources(req.user.id, artifact.session_id);
    const results = await refreshArtifactData(artifact, sources.filter((s) => s.kind === 'csv'));
    return res.json({ query_results: results });
  } catch (err) {
    console.error('Refresh artifact error:', err);
    return res.status(500).json({ error: 'Failed to refresh the data' });
  }
});

/** Turn the public link on. The token is random and cannot be guessed. */
router.post('/:id/share', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    const token = artifact.share_token || crypto.randomBytes(18).toString('base64url');
    const { rows } = await db.query(
      `UPDATE artifacts SET share_token = $1 WHERE id = $2 RETURNING ${ARTIFACT_COLUMNS}`,
      [token, artifact.id]
    );
    return res.json({ artifact: publicArtifact(rows[0]) });
  } catch (err) {
    console.error('Share artifact error:', err);
    return res.status(500).json({ error: 'Failed to create the link' });
  }
});

/** Turn the public link off. The old link stops working at once. */
router.delete('/:id/share', async (req, res) => {
  try {
    const artifact = await loadOwned(req, res);
    if (!artifact) return undefined;
    const { rows } = await db.query(
      `UPDATE artifacts SET share_token = NULL WHERE id = $1 RETURNING ${ARTIFACT_COLUMNS}`,
      [artifact.id]
    );
    return res.json({ artifact: publicArtifact(rows[0]) });
  } catch (err) {
    console.error('Unshare artifact error:', err);
    return res.status(500).json({ error: 'Failed to remove the link' });
  }
});

module.exports = router;
module.exports.publicArtifact = publicArtifact;
