/**
 * Taking a file in. One entry point per kind of source:
 *
 *   ingestTable     a CSV or TSV becomes a DuckDB store, with a measured
 *                   description of every column;
 *   ingestDocument  a PDF, Word file, deck or text file is read into ordered
 *                   parts, which are kept whole (to be read in full), cut into
 *                   passages (to be searched), mapped (so the agent knows what
 *                   the document holds and where), and its pictures are kept,
 *                   described and made searchable;
 *   ingestText      text already in hand (a fetched web page), same path;
 *   ingestImage     a picture (a screenshot, a photo) is made small enough to
 *                   send to the model and kept as it is: the assistant sees it.
 *
 * A source is either taken in completely or not at all: if any step fails,
 * its row, passages, pictures and files are removed and the error is raised.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { importTable, removeStore } = require('./duckdb');
const { extractDocument, extractPlain, inBatches } = require('./extractor');

// The longest side a stored picture may have: what the model reads at full detail.
const PICTURE_MAX_SIDE = Number(process.env.PICTURE_MAX_SIDE) || 1568;
const { chunkPages, indexPassages } = require('./embeddings');
const { readPageBySight, describePicture, buildDocumentMap } = require('./docIntel');

const IMAGE_DIR = path.join(__dirname, '..', '..', 'data', 'doc-images');
fs.mkdirSync(IMAGE_DIR, { recursive: true });

const SOURCE_COLUMNS =
  'id, name, kind, mime_type, table_name, row_count, chunk_count, page_count, image_count, unit, source_url, size_bytes, created_at';

/** Removes everything a source left on disk. The database rows go with the source row. */
function removeSourceFiles(sourceId) {
  removeStore(sourceId);
  const dir = path.join(IMAGE_DIR, String(sourceId));
  if (!/^[0-9a-f-]{36}$/i.test(String(sourceId)) || !fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    try {
      fs.unlinkSync(path.join(dir, f));
    } catch {
      // Already gone.
    }
  }
  try {
    fs.rmdirSync(dir);
  } catch {
    // Not empty or already gone.
  }
}

async function discard(sourceId) {
  try {
    await db.query('DELETE FROM sources WHERE id = $1', [sourceId]);
  } catch (err) {
    console.error('[ingest] could not remove a half-made source:', err.message);
  }
  removeSourceFiles(sourceId);
}

async function ingestTable({ userId, sessionId, folderId, filePath, name, mimeType, sizeBytes }) {
  const sourceId = crypto.randomUUID();
  try {
    const info = await importTable({ filePath, name, sourceId });
    const { rows } = await db.query(
      `INSERT INTO sources (id, user_id, session_id, folder_id, name, kind, mime_type, file_path, table_name, row_count, schema_json, size_bytes)
       VALUES ($1, $2, $3, $4, $5, 'csv', $6, $7, $8, $9, $10, $11)
       RETURNING ${SOURCE_COLUMNS}`,
      [
        sourceId,
        userId,
        sessionId,
        folderId,
        name,
        mimeType,
        filePath,
        info.tableName,
        info.rowCount,
        JSON.stringify({ columns: info.columns, sampleRows: info.sampleRows, profile: info.profile, rejectedRows: info.rejectedRows }),
        sizeBytes,
      ]
    );
    return { ...rows[0], rejected_rows: info.rejectedRows };
  } catch (err) {
    await discard(sourceId);
    throw err;
  }
}

/** Keeps the pictures, has each described, and returns the ones worth showing. */
async function keepPictures({ sourceId, userId, documentName, images, pages }) {
  if (images.length === 0) return [];
  const dir = path.join(IMAGE_DIR, sourceId);
  fs.mkdirSync(dir, { recursive: true });
  const textOf = new Map(pages.map((p) => [p.n, p.text]));
  const described = await inBatches(images, 5, async (img) => {
    try {
      const said = await describePicture({ buffer: img.buffer, mime: img.mime, documentName, nearbyText: textOf.get(img.page) });
      return { ...img, ...said };
    } catch (err) {
      console.warn(`[ingest] a picture of "${documentName}" could not be described: ${err.message}`);
      return null;
    }
  });
  const kept = [];
  for (const img of described) {
    // A picture nobody could describe, a logo or an ornament is not content.
    if (!img || !img.shows || img.kind === 'logo' || img.kind === 'decoration') continue;
    const id = crypto.randomBytes(16).toString('base64url');
    const file = path.join(dir, `${id}.jpg`);
    await fs.promises.writeFile(file, img.buffer);
    await db.query(
      `INSERT INTO source_images (id, source_id, user_id, page_no, width, height, kind, caption, mime_type, file_path)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, sourceId, userId, img.page, img.width, img.height, img.kind, img.shows, img.mime, file]
    );
    kept.push({ id, page: img.page, kind: img.kind, caption: img.shows });
  }
  return kept;
}

/** Stores what was read: the parts, their passages, the pictures and the map. */
async function storeDocument({ sourceId, userId, name, read }) {
  const pages = read.pages.filter((p) => p.text && p.text.trim());
  if (pages.length === 0) {
    throw new Error(`No text could be read from "${name}". If it is a scan, check that pictures of pages are clear enough to read.`);
  }

  const savePages = async () => {
    for (let i = 0; i < pages.length; i += 200) {
      const slice = pages.slice(i, i + 200);
      const params = [];
      const values = slice.map((p) => {
        params.push(sourceId, p.n, (p.title || '').slice(0, 200), p.text);
        return `($${params.length - 3}, $${params.length - 2}, $${params.length - 1}, $${params.length})`;
      });
      await db.query(`INSERT INTO document_pages (source_id, page_no, title, content) VALUES ${values.join(', ')}`, params);
    }
  };

  const passages = chunkPages(pages);
  const [, , pictures, map] = await Promise.all([
    savePages(),
    indexPassages({ sourceId, userId, documentName: name, passages }),
    keepPictures({ sourceId, userId, documentName: name, images: read.images || [], pages }),
    buildDocumentMap({ name, unit: read.unit, pages }),
  ]);

  // A picture is found by what it shows.
  const partTitle = (n) => map.parts.find((p) => n >= p.from && n <= p.to)?.title || '';
  await indexPassages({
    sourceId,
    userId,
    documentName: name,
    startIndex: passages.length,
    passages: pictures.map((pic) => ({
      content: `Picture (${pic.kind}) on ${read.unit} ${pic.page}: ${pic.caption}`,
      page: pic.page,
      heading: partTitle(pic.page),
      imageId: pic.id,
    })),
  });

  const profile = {
    format: read.format,
    ...map,
    ...(read.totalParts > pages.length ? { truncatedAt: pages[pages.length - 1].n, totalParts: read.totalParts } : {}),
    ...(read.readBySight ? { readBySight: read.readBySight } : {}),
    ...(read.unreadPages ? { unreadPages: read.unreadPages } : {}),
  };
  const { rows } = await db.query(
    `UPDATE sources SET chunk_count = $1, page_count = $2, image_count = $3, unit = $4, profile_json = $5::jsonb
     WHERE id = $6 RETURNING ${SOURCE_COLUMNS}`,
    [passages.length + pictures.length, pages.length, pictures.length, read.unit, JSON.stringify(profile), sourceId]
  );
  return rows[0];
}

async function ingestDocument({ userId, sessionId, folderId, filePath, name, mimeType, sizeBytes }) {
  const read = await extractDocument(filePath, mimeType, name, { ocrPage: (png) => readPageBySight(png) });
  const sourceId = crypto.randomUUID();
  try {
    await db.query(
      `INSERT INTO sources (id, user_id, session_id, folder_id, name, kind, mime_type, file_path, size_bytes)
       VALUES ($1, $2, $3, $4, $5, 'document', $6, $7, $8)`,
      [sourceId, userId, sessionId, folderId, name, mimeType, filePath, sizeBytes]
    );
    return await storeDocument({ sourceId, userId, name, read });
  } catch (err) {
    await discard(sourceId);
    throw err;
  }
}

/** The address a browser (and an answer) can show an uploaded picture at. Its id is random: knowing it is the permission. */
function pictureUrl(sourceId) {
  const base = (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 4001}`).replace(/\/$/, '');
  return `${base}/api/media/picture/${sourceId}`;
}

async function ingestImage({ userId, sessionId, folderId, filePath, name, sizeBytes }) {
  const { loadImage, createCanvas } = require('@napi-rs/canvas');
  const img = await loadImage(await fs.promises.readFile(filePath));
  if (!img.width || !img.height) throw new Error('the picture is empty');
  const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const bytes = await canvas.encode('jpeg', 90);
  const sourceId = crypto.randomUUID();
  const stored = path.join(path.dirname(filePath), `${sourceId}.jpg`);
  await fs.promises.writeFile(stored, bytes);
  if (stored !== filePath) fs.unlink(filePath, () => {});
  try {
    const { rows } = await db.query(
      `INSERT INTO sources (id, user_id, session_id, folder_id, name, kind, mime_type, file_path, size_bytes, profile_json)
       VALUES ($1, $2, $3, $4, $5, 'image', 'image/jpeg', $6, $7, $8::jsonb)
       RETURNING ${SOURCE_COLUMNS}`,
      [sourceId, userId, sessionId, folderId, name, stored, bytes.length || sizeBytes, JSON.stringify({ width: w, height: h })]
    );
    return { ...rows[0], url: pictureUrl(sourceId) };
  } catch (err) {
    fs.unlink(stored, () => {});
    throw err;
  }
}

async function ingestText({ userId, sessionId, folderId, name, text, url }) {
  const read = extractPlain(text);
  const sourceId = crypto.randomUUID();
  try {
    await db.query(
      `INSERT INTO sources (id, user_id, session_id, folder_id, name, kind, source_url, size_bytes)
       VALUES ($1, $2, $3, $4, $5, 'url', $6, $7)`,
      [sourceId, userId, sessionId, folderId, name, url || null, Buffer.byteLength(text, 'utf8')]
    );
    return await storeDocument({ sourceId, userId, name, read });
  } catch (err) {
    await discard(sourceId);
    throw err;
  }
}

/**
 * Reads a document that was taken in before parts, pictures and maps existed
 * again from its file, in place. Its id, chat and folder stay the same.
 */
async function reingestDocument(source) {
  if (!source.file_path || !fs.existsSync(source.file_path)) throw new Error('The original file is no longer on the server');
  const read = await extractDocument(source.file_path, source.mime_type, source.name, { ocrPage: (png) => readPageBySight(png) });
  await db.query('DELETE FROM document_chunks WHERE source_id = $1', [source.id]);
  await db.query('DELETE FROM document_pages WHERE source_id = $1', [source.id]);
  await db.query('DELETE FROM source_images WHERE source_id = $1', [source.id]);
  return storeDocument({ sourceId: source.id, userId: source.user_id, name: source.name, read });
}

/** Removes what deleted sources left on disk: the uploaded file, the table store, the pictures. */
function removeFilesOf(rows) {
  for (const row of rows || []) {
    if (row.file_path) fs.unlink(row.file_path, () => {});
    removeSourceFiles(row.id);
  }
}

module.exports = { ingestImage, pictureUrl, ingestTable, ingestDocument, ingestText, reingestDocument, removeFilesOf, SOURCE_COLUMNS };
