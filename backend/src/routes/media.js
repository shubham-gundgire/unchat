/**
 * Public pictures that need a server key to fetch (place photos). The browser
 * asks for a short id; the id maps to a reference stored when a tool returned
 * the picture, so this route can only serve pictures the app itself handed
 * out. Each picture is fetched once and then served from disk.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const db = require('../db');

const router = express.Router();
const CACHE_DIR = path.join(__dirname, '..', '..', 'uploads', 'media-cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

router.use(
  rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false })
);

const inFlight = new Map();

async function fetchPlacePhoto(ref, file) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error('Place photos are not configured');
  if (!/^places\/[\w-]+\/photos\/[\w-]+$/.test(ref)) throw new Error('Bad photo reference');
  const res = await fetch(`https://places.googleapis.com/v1/${ref}/media?maxWidthPx=900&key=${encodeURIComponent(key)}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Photo fetch failed (${res.status})`);
  const type = res.headers.get('content-type') || 'image/jpeg';
  if (!type.startsWith('image/')) throw new Error('Not an image');
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Image too large');
  await fs.promises.writeFile(file, bytes);
  await fs.promises.writeFile(`${file}.type`, type);
  return type;
}

// A picture taken from an uploaded document. Its id is 128 random bits and
// is only ever handed to the document's owner, who may then place it on a
// page they share: knowing the address is the permission to see the picture.
router.get('/doc/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[\w-]{22}$/.test(id)) return res.status(404).end();
  try {
    const { rows } = await db.query('SELECT mime_type, file_path FROM source_images WHERE id = $1', [id]);
    if (!rows[0] || !fs.existsSync(rows[0].file_path)) return res.status(404).end();
    res.setHeader('Content-Type', rows[0].mime_type);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return fs.createReadStream(rows[0].file_path).pipe(res);
  } catch (err) {
    console.error('Document picture error:', err.message);
    return res.status(500).end();
  }
});

// A picture the person uploaded to a chat or a folder. Its id is a random
// UUID that only its owner is given, as with document pictures above.
router.get('/picture/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(404).end();
  try {
    const { rows } = await db.query("SELECT mime_type, file_path FROM sources WHERE id = $1 AND kind = 'image'", [id]);
    if (!rows[0] || !rows[0].file_path || !fs.existsSync(rows[0].file_path)) return res.status(404).end();
    res.setHeader('Content-Type', rows[0].mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return fs.createReadStream(rows[0].file_path).pipe(res);
  } catch (err) {
    console.error('Uploaded picture error:', err.message);
    return res.status(500).end();
  }
});

router.get('/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[\w-]{16}$/.test(id)) return res.status(404).end();
  const file = path.join(CACHE_DIR, id);
  try {
    let type = null;
    if (fs.existsSync(file) && fs.existsSync(`${file}.type`)) {
      type = (await fs.promises.readFile(`${file}.type`, 'utf8')).trim();
    } else {
      const { rows } = await db.query('SELECT kind, ref FROM media_refs WHERE id = $1', [id]);
      if (!rows[0] || rows[0].kind !== 'place-photo') return res.status(404).end();
      if (!inFlight.has(id)) {
        inFlight.set(
          id,
          fetchPlacePhoto(rows[0].ref, file).finally(() => inFlight.delete(id))
        );
      }
      type = await inFlight.get(id);
    }
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error('Media error:', err.message);
    return res.status(502).end();
  }
});

module.exports = router;
