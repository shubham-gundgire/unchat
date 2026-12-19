/**
 * Reading documents that were taken in: by name, in whole parts, in order.
 * Search (services/embeddings.js) finds a passage; this reads a stretch of
 * the document in full, which is what a summary or a rewrite needs.
 */
const db = require('../db');
const { pictureUrl } = require('./embeddings');

const READ_CHARS = Number(process.env.READ_DOCUMENT_CHARS) || 48000;

const unitOf = (source) => source.unit || 'part';

/** The document a name refers to. Throws with the names that exist when it is not clear. */
function findDocument(docSources, name) {
  const docs = docSources || [];
  if (docs.length === 0) throw new Error('No documents are attached to this chat');
  const wanted = String(name || '').trim().toLowerCase();
  if (!wanted) {
    if (docs.length === 1) return docs[0];
    throw new Error(`Say which document. Attached: ${docs.map((d) => `"${d.name}"`).join(', ')}`);
  }
  const exact = docs.filter((d) => d.name.toLowerCase() === wanted);
  if (exact.length >= 1) return exact[exact.length - 1];
  const strip = (s) => s.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const loose = docs.filter((d) => strip(d.name) === strip(wanted) || strip(d.name).includes(strip(wanted)) || strip(wanted).includes(strip(d.name)));
  if (loose.length === 1) return loose[0];
  throw new Error(`No document is called "${name}". Attached: ${docs.map((d) => `"${d.name}"`).join(', ')}`);
}

/** The parts of a document in order, numbered as the document numbers them. */
async function loadParts(source, from, to) {
  const { rows } = await db.query(
    'SELECT page_no AS n, title, content AS text FROM document_pages WHERE source_id = $1 AND page_no BETWEEN $2 AND $3 ORDER BY page_no',
    [source.id, from, to]
  );
  if (rows.length > 0) return rows;
  // Taken in before whole parts were kept: its passages, in order, stand in.
  const old = await db.query(
    'SELECT chunk_index + 1 AS n, content AS text FROM document_chunks WHERE source_id = $1 AND image_id IS NULL AND chunk_index + 1 BETWEEN $2 AND $3 ORDER BY chunk_index',
    [source.id, from, to]
  );
  return old.rows.map((r) => ({ ...r, title: '' }));
}

async function picturesOf(source, from, to) {
  const { rows } = await db.query(
    'SELECT id, page_no, width, height, kind, caption FROM source_images WHERE source_id = $1 AND page_no BETWEEN $2 AND $3 ORDER BY page_no, created_at',
    [source.id, from, to]
  );
  return rows.map((r) => ({ address: pictureUrl(r.id), [unitOf(source)]: r.page_no, width: r.width, height: r.height, kind: r.kind, shows: r.caption }));
}

/**
 * Reads parts `from`..`to` of a document in full. When the stretch is longer
 * than maxChars it stops at a part boundary and says where to continue.
 */
async function readDocument({ source, from, to, maxChars = READ_CHARS }) {
  const last = source.page_count || source.chunk_count || 1;
  const start = Math.max(1, Math.round(Number(from) || 1));
  const end = Math.max(start, Math.min(Math.round(Number(to) || start), last, start + 400));
  const parts = await loadParts(source, start, end);
  const unit = unitOf(source);
  const taken = [];
  let used = 0;
  for (const p of parts) {
    if (taken.length > 0 && used + p.text.length > maxChars) break;
    taken.push(p);
    used += p.text.length;
  }
  const readTo = taken.length ? taken[taken.length - 1].n : start;
  let text = taken.map((p) => `[${unit} ${p.n}]\n${p.text}`).join('\n\n');
  // One part alone can be longer than the room there is.
  let cut = false;
  if (text.length > maxChars * 1.2) {
    text = text.slice(0, Math.floor(maxChars * 1.2));
    cut = true;
  }
  return {
    document: source.name,
    unit,
    from: start,
    to: readTo,
    of: last,
    text,
    pictures: taken.length ? await picturesOf(source, start, readTo) : [],
    ...(readTo < end ? { more: `Stopped after ${unit} ${readTo} to stay within the reading limit. Call again with from=${readTo + 1} for the rest.` } : {}),
    ...(cut ? { note: `${unit} ${readTo} is very long and was cut short.` } : {}),
  };
}

/**
 * A stretch of a document for a section writer: the parts in full when they
 * fit, otherwise the same share of every part, so nothing is silently skipped.
 */
async function materialFor({ source, from, to, maxChars }) {
  const last = source.page_count || source.chunk_count || 1;
  const start = Math.max(1, Math.min(Math.round(Number(from) || 1), last));
  const end = Math.max(start, Math.min(Math.round(Number(to) || start), last));
  const parts = await loadParts(source, start, end);
  if (parts.length === 0) return null;
  const unit = unitOf(source);
  const total = parts.reduce((n, p) => n + p.text.length, 0);
  const share = total > maxChars ? Math.max(400, Math.floor(maxChars / parts.length)) : Infinity;
  const text = parts
    .map((p) => `[${unit} ${p.n}]\n${p.text.length > share ? `${p.text.slice(0, share)}\n[... the rest of this ${unit} is not shown]` : p.text}`)
    .join('\n\n');
  return { document: source.name, unit, from: start, to: end, text, shortened: total > maxChars, pictures: await picturesOf(source, start, end) };
}

module.exports = { findDocument, readDocument, materialFor, unitOf };
