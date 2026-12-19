const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const { removeFilesOf } = require('../services/ingest');

const router = express.Router();
router.use(requireAuth);

// List all folders and their files for current user
router.get('/', async (req, res) => {
  try {
    const { rows: folders } = await db.query(
      `
        SELECT id, name, color, created_at
        FROM folders
        WHERE user_id = $1
        ORDER BY created_at DESC
      `,
      [req.user.id]
    );

    const { rows: files } = await db.query(
      `
        SELECT id, folder_id, name, kind, table_name, row_count, chunk_count, source_url, size_bytes, created_at
        FROM sources
        WHERE user_id = $1 AND folder_id IS NOT NULL
        ORDER BY created_at ASC
      `,
      [req.user.id]
    );

    const byFolder = new Map();
    for (const f of files) {
      if (!byFolder.has(f.folder_id)) byFolder.set(f.folder_id, []);
      byFolder.get(f.folder_id).push(f);
    }

    return res.json({
      folders: folders.map((folder) => ({
        ...folder,
        files: byFolder.get(folder.id) || [],
      })),
    });
  } catch (err) {
    console.error('List folders error:', err);
    return res.status(500).json({ error: 'Failed to load folders' });
  }
});

// Create a new folder
router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) {
      return res.status(400).json({ error: 'Folder name is required' });
    }
    const color = ['sky', 'emerald', 'amber', 'violet', 'rose'].includes(req.body?.color)
      ? req.body.color
      : 'sky';

    const { rows } = await db.query(
      `INSERT INTO folders (user_id, name, color) VALUES ($1, $2, $3) RETURNING id, name, color, created_at`,
      [req.user.id, name, color]
    );

    return res.status(201).json({ folder: { ...rows[0], files: [] } });
  } catch (err) {
    console.error('Create folder error:', err);
    return res.status(500).json({ error: 'Failed to create folder' });
  }
});

// Delete a folder
router.delete('/:id', async (req, res) => {
  try {
    const files = await db.query('SELECT id, file_path FROM sources WHERE folder_id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    const { rowCount } = await db.query(
      'DELETE FROM folders WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rowCount) {
      return res.status(404).json({ error: 'Folder not found' });
    }
    removeFilesOf(files.rows);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete folder error:', err);
    return res.status(500).json({ error: 'Failed to delete folder' });
  }
});

module.exports = router;
