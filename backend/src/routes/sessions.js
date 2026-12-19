const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const { removeFilesOf } = require('../services/ingest');

const router = express.Router();
router.use(requireAuth);

const { DEFAULT_DESIGN_SYSTEM_SLUG: DEFAULT_THEME_SLUG, isRetiredTheme, withoutRetiredTheme } = require('../seeds');

// List all sessions for current user
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `
        SELECT
          s.id,
          s.title,
          s.theme_id,
          s.pinned,
          s.created_at,
          s.updated_at,
          (SELECT COUNT(*)::int FROM sources src WHERE src.session_id = s.id) AS file_count,
          (SELECT COUNT(*)::int FROM session_folders sf WHERE sf.session_id = s.id) AS folder_count
        FROM sessions s
        WHERE s.user_id = $1
          AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id)
        ORDER BY s.pinned DESC, s.updated_at DESC
      `,
      [req.user.id]
    );
    return res.json({ sessions: rows });
  } catch (err) {
    console.error('List sessions error:', err);
    return res.status(500).json({ error: 'Failed to load sessions' });
  }
});

// Create a new session
router.post('/', async (req, res) => {
  try {
    const title = String(req.body?.title || 'New Chat').trim().slice(0, 120) || 'New Chat';
    const requestedTheme = String(req.body?.theme_id || '').trim();
    const themeId = requestedTheme && !isRetiredTheme(requestedTheme) ? requestedTheme.slice(0, 80) : DEFAULT_THEME_SLUG;

    const { rows } = await db.query(
      `
        INSERT INTO sessions (user_id, title, theme_id)
        VALUES ($1, $2, $3)
        RETURNING id, title, theme_id, pinned, created_at, updated_at
      `,
      [req.user.id, title, themeId]
    );

    return res.status(201).json({ session: rows[0] });
  } catch (err) {
    console.error('Create session error:', err);
    return res.status(500).json({ error: 'Failed to create session' });
  }
});

// The files of folders that were given to a chat one by one, oldest first.
const ATTACHED_SOURCES_SQL = `
  SELECT s.id, s.folder_id, f.name AS folder_name, s.name, s.kind, s.table_name, s.row_count,
         s.chunk_count, s.source_url, s.size_bytes, s.created_at
  FROM session_sources ss
  JOIN sources s ON s.id = ss.source_id
  LEFT JOIN folders f ON f.id = s.folder_id
  WHERE ss.session_id = $1 AND s.user_id = $2
  ORDER BY ss.attached_at ASC, s.name ASC
`;
const MAX_ATTACH_PER_CALL = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Get full session details: session info, messages, direct sources, and mounted folders
router.get('/:id', async (req, res) => {
  try {
    const { rows: sessionRows } = await db.query(
      'SELECT id, title, theme_id, pinned, created_at, updated_at FROM sessions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (!sessionRows[0]) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const [msgRes, srcRes, folderRes, attachedRes] = await Promise.all([
      db.query(
        `SELECT id, role, content, openui_code, tool_calls, theme_id, design_system_snapshot, query_results, created_at, artifact_id, attachments, (SELECT jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'subtitle', a.subtitle, 'sectionCount', jsonb_array_length(a.sections)) FROM artifacts a WHERE a.id = messages.artifact_id) AS artifact FROM messages WHERE session_id = $1 ORDER BY created_at ASC`,
        [req.params.id]
      ),
      db.query(
        'SELECT id, name, kind, table_name, row_count, chunk_count, source_url, size_bytes, created_at FROM sources WHERE session_id = $1 AND user_id = $2 ORDER BY created_at ASC',
        [req.params.id, req.user.id]
      ),
      db.query(
        `
          SELECT f.id, f.name, f.color,
            (SELECT COUNT(*)::int FROM sources s WHERE s.folder_id = f.id) AS file_count
          FROM session_folders sf
          JOIN folders f ON f.id = sf.folder_id
          WHERE sf.session_id = $1 AND f.user_id = $2
          ORDER BY sf.mounted_at ASC
        `,
        [req.params.id, req.user.id]
      ),
      db.query(ATTACHED_SOURCES_SQL, [req.params.id, req.user.id]),
    ]);

    return res.json({
      session: sessionRows[0],
      messages: msgRes.rows.map(withoutRetiredTheme),
      sources: srcRes.rows,
      mountedFolders: folderRes.rows,
      attachedSources: attachedRes.rows,
    });
  } catch (err) {
    console.error('Get session error:', err);
    return res.status(500).json({ error: 'Failed to load session' });
  }
});

// Update session title, theme, or pin state
router.patch('/:id', async (req, res) => {
  try {
    const updates = [];
    const params = [];
    let idx = 1;

    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      updates.push(`title = $${idx++}`);
      params.push(req.body.title.trim().slice(0, 120));
    }
    if (typeof req.body?.theme_id === 'string' && req.body.theme_id.trim()) {
      updates.push(`theme_id = $${idx++}`);
      const requested = req.body.theme_id.trim().slice(0, 80);
      params.push(isRetiredTheme(requested) ? DEFAULT_THEME_SLUG : requested);
    }
    if (typeof req.body?.pinned === 'boolean') {
      updates.push(`pinned = $${idx++}`);
      params.push(req.body.pinned);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    updates.push(`updated_at = NOW()`);
    params.push(req.params.id, req.user.id);

    const { rows } = await db.query(
      `UPDATE sessions SET ${updates.join(', ')} WHERE id = $${idx++} AND user_id = $${idx} RETURNING id, title, theme_id, pinned, created_at, updated_at`,
      params
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Session not found' });
    }
    return res.json({ session: rows[0] });
  } catch (err) {
    console.error('Update session error:', err);
    return res.status(500).json({ error: 'Failed to update session' });
  }
});

// Delete session
router.delete('/:id', async (req, res) => {
  try {
    const files = await db.query('SELECT id, file_path FROM sources WHERE session_id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    const { rowCount } = await db.query(
      'DELETE FROM sessions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rowCount) {
      return res.status(404).json({ error: 'Session not found' });
    }
    removeFilesOf(files.rows);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete session error:', err);
    return res.status(500).json({ error: 'Failed to delete session' });
  }
});

// Set which single files of folders a chat has: `add` are given to it, `remove`
// are taken away, in one step. Answers with the full list afterwards.
router.post('/:id/sources', async (req, res) => {
  const ids = (value) =>
    [...new Set((Array.isArray(value) ? value : []).filter((id) => typeof id === 'string' && UUID.test(id)))];
  const add = ids(req.body?.add);
  const remove = ids(req.body?.remove);
  if (add.length + remove.length === 0) {
    return res.status(400).json({ error: 'Choose at least one file' });
  }
  if (add.length > MAX_ATTACH_PER_CALL || remove.length > MAX_ATTACH_PER_CALL) {
    return res.status(400).json({ error: `At most ${MAX_ATTACH_PER_CALL} files can be changed at once` });
  }
  const client = await db.pool.connect();
  try {
    const sess = await client.query('SELECT id FROM sessions WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!sess.rows[0]) return res.status(404).json({ error: 'Session not found' });

    await client.query('BEGIN');
    if (remove.length) {
      await client.query('DELETE FROM session_sources WHERE session_id = $1 AND source_id = ANY($2::uuid[])', [req.params.id, remove]);
    }
    if (add.length) {
      // Only the person's own files that live in a folder: a file uploaded to
      // another chat belongs to that chat.
      await client.query(
        `INSERT INTO session_sources (session_id, source_id)
         SELECT $1, s.id FROM sources s
         WHERE s.id = ANY($2::uuid[]) AND s.user_id = $3 AND s.folder_id IS NOT NULL
         ON CONFLICT DO NOTHING`,
        [req.params.id, add, req.user.id]
      );
    }
    await client.query('UPDATE sessions SET updated_at = NOW() WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    const { rows } = await client.query(ATTACHED_SOURCES_SQL, [req.params.id, req.user.id]);
    return res.json({ attachedSources: rows });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Attach files error:', err);
    return res.status(500).json({ error: 'The files could not be attached' });
  } finally {
    client.release();
  }
});

// Mount a reusable folder into a session
router.post('/:id/folders', async (req, res) => {
  try {
    const folderId = req.body?.folderId;
    if (!folderId) {
      return res.status(400).json({ error: 'folderId is required' });
    }

    // Verify ownership of both session and folder
    const [sessCheck, folderCheck] = await Promise.all([
      db.query('SELECT id FROM sessions WHERE id = $1 AND user_id = $2', [
        req.params.id,
        req.user.id,
      ]),
      db.query('SELECT id, name, color FROM folders WHERE id = $1 AND user_id = $2', [
        folderId,
        req.user.id,
      ]),
    ]);

    if (!sessCheck.rows[0] || !folderCheck.rows[0]) {
      return res.status(404).json({ error: 'Session or folder not found' });
    }

    await db.query(
      `INSERT INTO session_folders (session_id, folder_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [req.params.id, folderId]
    );

    return res.json({ ok: true, folder: folderCheck.rows[0] });
  } catch (err) {
    console.error('Mount folder error:', err);
    return res.status(500).json({ error: 'Failed to mount folder' });
  }
});

// Unmount a folder from a session
router.delete('/:id/folders/:folderId', async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT id FROM sessions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'Session not found' });
    }

    await db.query(
      'DELETE FROM session_folders WHERE session_id = $1 AND folder_id = $2',
      [req.params.id, req.params.folderId]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('Unmount folder error:', err);
    return res.status(500).json({ error: 'Failed to unmount folder' });
  }
});

module.exports = router;
