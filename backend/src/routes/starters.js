const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { loadStarters } = require('../seeds/starterApps');
const { createStarterCopy, starterPreview } = require('../services/appLibrary');

const router = express.Router();
router.use(requireAuth);
router.get('/', (_req, res) => res.json({ starters:loadStarters().map(starterPreview) }));

router.post('/:id/open', async (req, res) => {
  const starter = loadStarters().find(s => s.id === req.params.id);
  if (!starter) return res.status(404).json({ error:'There is no starter app with that name' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const copy = await createStarterCopy(client, req.user.id, starter);
    await client.query('COMMIT');
    return res.status(201).json(copy);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Open starter error:', err);
    return res.status(500).json({ error:'Opening the app failed. Nothing was created.' });
  } finally { client.release(); }
});
module.exports = router;
