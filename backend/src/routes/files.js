const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { fetchAndExtractUrl } = require('../services/extractor');
const { ingestTable, ingestDocument, ingestText, ingestImage, removeFilesOf } = require('../services/ingest');
const { tableForEdit, saveEditedTable, replaceTable } = require('../services/tableEdit');

const router = express.Router();
router.use(requireAuth);

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'data', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const TABLE_EXTENSIONS = new Set(['.csv', '.tsv']);
const DOCUMENT_EXTENSIONS = new Set(['.pdf', '.docx', '.pptx', '.txt', '.md', '.json']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const ALLOWED_EXTENSIONS = new Set([...TABLE_EXTENSIONS, ...DOCUMENT_EXTENSIONS, ...IMAGE_EXTENSIONS]);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 40;

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 10 },
  fileFilter: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      const hint = ext === '.doc' || ext === '.ppt' ? ' Save it as .docx or .pptx first.' : ext === '.xlsx' || ext === '.xls' ? ' Export the sheet as CSV first.' : '';
      return cb(new Error(`"${file.originalname}" is not a supported file type. Supported: CSV, TSV, PDF, Word (.docx), PowerPoint (.pptx), TXT, MD, JSON, and pictures (PNG, JPG, WEBP, GIF).${hint}`));
    }
    return cb(null, true);
  },
});

async function verifyTargetOwnership(userId, sessionId, folderId) {
  if (sessionId) {
    const { rows } = await db.query(
      'SELECT id FROM sessions WHERE id = $1 AND user_id = $2',
      [sessionId, userId]
    );
    if (!rows[0]) throw new Error('Session not found');
  }
  if (folderId) {
    const { rows } = await db.query(
      'SELECT id FROM folders WHERE id = $1 AND user_id = $2',
      [folderId, userId]
    );
    if (!rows[0]) throw new Error('Folder not found');
  }
  if (!sessionId && !folderId) {
    throw new Error('Either sessionId or folderId is required');
  }
}

// Upload one or more files into a session or reusable folder
router.post('/upload', (req, res, next) => {
  upload.array('files', 10)(req, res, (err) => {
    if (err) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `A file is larger than the ${MAX_UPLOAD_MB} MB limit.`
          : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? 'At most 10 files can be added at once.'
            : err.message;
      return res.status(400).json({ error: message });
    }
    return next();
  });
}, async (req, res) => {
  const sessionId = req.body?.sessionId || null;
  const folderId = req.body?.folderId || null;

  try {
    await verifyTargetOwnership(req.user.id, sessionId, folderId);
  } catch (err) {
    // Cleanup uploaded temp files on unauthorized target
    for (const f of req.files || []) {
      fs.unlink(f.path, () => {});
    }
    return res.status(404).json({ error: err.message });
  }

  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No files uploaded' });
  }

  // Files are taken in one after another. One that cannot be read is
  // reported by name and does not stop the others.
  const createdSources = [];
  const failed = [];
  for (const file of req.files) {
    const ext = path.extname(file.originalname).toLowerCase();
    const common = {
      userId: req.user.id,
      sessionId,
      folderId,
      filePath: file.path,
      name: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    };
    try {
      createdSources.push(TABLE_EXTENSIONS.has(ext) ? await ingestTable(common) : IMAGE_EXTENSIONS.has(ext) ? await ingestImage(common) : await ingestDocument(common));
    } catch (err) {
      console.error(`File ingestion error (${file.originalname}):`, err);
      fs.unlink(file.path, () => {});
      const why = String(err.message || 'it could not be processed').slice(0, 300);
      failed.push({ name: file.originalname, error: why.includes(file.originalname) ? why : `"${file.originalname}" could not be read: ${why}` });
    }
  }

  if (createdSources.length === 0) {
    return res.status(422).json({ error: failed.map((f) => f.error).join(' '), failed });
  }
  if (sessionId) {
    await db.query('UPDATE sessions SET updated_at = NOW() WHERE id = $1', [sessionId]).catch(() => {});
  }
  return res.status(201).json({ sources: createdSources, failed });
});

// Ingest a public URL (e.g., Wikipedia) into a session or folder as Gemini RAG embeddings
router.post('/url', async (req, res) => {
  const sessionId = req.body?.sessionId || null;
  const folderId = req.body?.folderId || null;
  const rawUrl = String(req.body?.url || '').trim();

  if (!rawUrl) {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    await verifyTargetOwnership(req.user.id, sessionId, folderId);
    const extracted = await fetchAndExtractUrl(rawUrl);

    const source = await ingestText({
      userId: req.user.id,
      sessionId,
      folderId,
      name: extracted.title,
      text: extracted.text,
      url: extracted.url,
    });

    return res.status(201).json({ source });
  } catch (err) {
    console.error('URL ingestion error:', err);
    return res.status(400).json({ error: err.message || 'Failed to ingest URL' });
  }
});

// Every file the person has added: to a chat or to a folder
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `
        SELECT src.id, src.name, src.kind, src.mime_type, src.size_bytes, src.row_count, src.chunk_count,
               src.page_count, src.image_count, src.unit,
               src.source_url, src.created_at, src.session_id, src.folder_id,
               s.title AS session_title, f.name AS folder_name
        FROM sources src
        LEFT JOIN sessions s ON s.id = src.session_id
        LEFT JOIN folders f ON f.id = src.folder_id
        WHERE src.user_id = $1
        ORDER BY src.created_at DESC
        LIMIT 500
      `,
      [req.user.id]
    );
    return res.json({ files: rows });
  } catch (err) {
    console.error('List files error:', err);
    return res.status(500).json({ error: 'Failed to load files' });
  }
});

// ---- Editing a table ----

function sendTableError(res, err, what) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message, code: err.code, broken: err.broken });
  }
  console.error(`${what} error:`, err);
  const reason = String(err.message || '').split('\n')[0].replace(/^[A-Za-z ]+Error:\s*/, '').slice(0, 200);
  const changed = what === 'Opening the table' ? '' : ' Nothing was changed.';
  return res.status(500).json({ error: `${what} failed${reason ? `: ${reason}` : ''}.${changed}` });
}

const saveOptions = (req) => ({
  revision: req.query.revision != null && req.query.revision !== '' ? Number(req.query.revision) : null,
  force: req.query.force === '1' || req.query.force === 'true',
});

// The table as text, for the editor
router.get('/:id/table', async (req, res) => {
  try {
    return res.json(await tableForEdit(req.user.id, req.params.id));
  } catch (err) {
    return sendTableError(res, err, 'Opening the table');
  }
});

// Save an edit made in the editor: the whole table as CSV text
router.put('/:id/table', express.text({ type: ['text/csv', 'text/plain'], limit: `${MAX_UPLOAD_MB}mb` }), async (req, res) => {
  try {
    if (typeof req.body !== 'string') return res.status(400).json({ error: 'Send the table as CSV text.' });
    return res.json(await saveEditedTable({ userId: req.user.id, sourceId: req.params.id, csvText: req.body, ...saveOptions(req) }));
  } catch (err) {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: `The table is larger than the ${MAX_UPLOAD_MB} MB limit.` });
    return sendTableError(res, err, 'Saving the table');
  }
});

// Replace a table with a new file
router.post('/:id/replace', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? `The file is larger than the ${MAX_UPLOAD_MB} MB limit.` : err.message;
      return res.status(400).json({ error: message });
    }
    return next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file was sent' });
  if (!TABLE_EXTENSIONS.has(path.extname(req.file.originalname).toLowerCase())) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: `"${req.file.originalname}" is not a CSV or TSV file. A table can only be replaced by another table.` });
  }
  try {
    return res.json(await replaceTable({ userId: req.user.id, sourceId: req.params.id, tempPath: req.file.path, ...saveOptions(req) }));
  } catch (err) {
    return sendTableError(res, err, 'Replacing the file');
  }
});

// Delete a source file
router.delete('/:id', async (req, res) => {
  try {
    const { rows } = await db.query(
      'DELETE FROM sources WHERE id = $1 AND user_id = $2 RETURNING id, file_path',
      [req.params.id, req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'Source not found' });
    }
    removeFilesOf(rows);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete source error:', err);
    return res.status(500).json({ error: 'Failed to delete source' });
  }
});

module.exports = router;
