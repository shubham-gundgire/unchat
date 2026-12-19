const db = require('../db');

const GEMINI_EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIM = 768;

function chunkText(rawText, chunkSize = 1100, overlap = 180) {
  const cleaned = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return [];

  const chunks = [];
  let start = 0;
  // A whole long report is indexed (about 2.7 million characters at this cap).
  const maxChunks = Number(process.env.MAX_DOCUMENT_CHUNKS) || 3000;

  while (start < cleaned.length && chunks.length < maxChunks) {
    let end = Math.min(start + chunkSize, cleaned.length);
    if (end < cleaned.length) {
      // Try to split on a paragraph or sentence boundary
      const paraBreak = cleaned.lastIndexOf('\n\n', end);
      const sentenceBreak = cleaned.lastIndexOf('. ', end);
      if (paraBreak > start + chunkSize * 0.55) {
        end = paraBreak + 2;
      } else if (sentenceBreak > start + chunkSize * 0.55) {
        end = sentenceBreak + 2;
      }
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice.length > 20) {
      chunks.push(slice);
    }
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

async function embedText(text, taskType = 'RETRIEVAL_DOCUMENT') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:embedContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${GEMINI_EMBED_MODEL}`,
      content: { parts: [{ text: text.slice(0, 8000) }] },
      taskType,
      outputDimensionality: EMBED_DIM,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini embedding failed (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!data?.embedding?.values?.length) {
    throw new Error('Gemini embedding response missing values');
  }
  return data.embedding.values;
}

function toVectorLiteral(values) {
  return `[${values.map((v) => Number(v).toFixed(6)).join(',')}]`;
}

const EMBED_BATCH = 100;
const EMBED_PARALLEL = 4;

/** Embeds up to 100 texts in one request. Retries when the service is busy. */
async function embedBatch(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    GEMINI_EMBED_MODEL +
    ':batchEmbedContents?key=' +
    encodeURIComponent(apiKey);
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: 'models/' + GEMINI_EMBED_MODEL,
          content: { parts: [{ text: text.slice(0, 8000) }] },
          taskType,
          outputDimensionality: EMBED_DIM,
        })),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const vectors = (data?.embeddings || []).map((e) => e.values);
      if (vectors.length !== texts.length || vectors.some((v) => !v || v.length === 0)) {
        throw new Error('Gemini batch embedding returned the wrong number of vectors');
      }
      return vectors;
    }
    const body = await res.text();
    lastError = new Error('Gemini batch embedding failed (' + res.status + '): ' + body.slice(0, 200));
    // Busy or rate limited: wait and try again. Anything else will not get better.
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw lastError;
}

/**
 * Cuts a document's parts into passages for search. A passage never crosses a
 * part, and remembers its part number and the heading it sits under.
 */
function chunkPages(pages) {
  const maxChunks = Number(process.env.MAX_DOCUMENT_CHUNKS) || 3000;
  const out = [];
  let heading = '';
  for (const page of pages) {
    if (page.title) heading = page.title;
    const pieces = chunkText(page.text);
    for (const piece of pieces) {
      // The heading in force is the last heading line at or before this passage.
      const own = piece.split('\n').find((l) => /^#{1,3}\s+\S/.test(l.trim()));
      if (own) heading = own.replace(/^#+\s*/, '').trim().slice(0, 140);
      out.push({ content: piece, page: page.n, heading });
      if (out.length >= maxChunks) return out;
    }
    // A part too short to make a passage (a slide with a few words) is still searchable.
    if (pieces.length === 0 && page.text.trim().length > 0) {
      out.push({ content: page.text.trim(), page: page.n, heading });
    }
  }
  return out;
}

/**
 * Stores and embeds passages. Each is embedded together with the document
 * name and its heading, so a passage that only says "it rose 4%" is still
 * found by a question that names the subject.
 * passages: [{ content, page, heading, imageId? }]
 */
async function indexPassages({ sourceId, userId, documentName, passages, startIndex = 0 }) {
  if (passages.length === 0) return 0;
  const batches = [];
  for (let i = 0; i < passages.length; i += EMBED_BATCH) {
    batches.push({ at: i, items: passages.slice(i, i + EMBED_BATCH) });
  }
  for (let i = 0; i < batches.length; i += EMBED_PARALLEL) {
    await Promise.all(
      batches.slice(i, i + EMBED_PARALLEL).map(async ({ at, items }) => {
        const vectors = await embedBatch(
          items.map((p) => `${documentName}${p.heading ? ` | ${p.heading}` : ''}\n${p.content}`)
        );
        const values = [];
        const params = [];
        items.forEach((p, j) => {
          const n = params.length;
          values.push(`($${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}, $${n + 5}, $${n + 6}, $${n + 7}, $${n + 8}, $${n + 9}::vector)`);
          params.push(
            sourceId,
            userId,
            startIndex + at + j,
            p.content,
            JSON.stringify({ fileName: documentName }),
            p.page ?? null,
            p.heading || null,
            p.imageId || null,
            toVectorLiteral(vectors[j])
          );
        });
        await db.query(
          `INSERT INTO document_chunks (source_id, user_id, chunk_index, content, metadata, page_no, heading, image_id, embedding) VALUES ${values.join(', ')}`,
          params
        );
      })
    );
  }
  return passages.length;
}

/** The words of a question as an OR query for exact-word search, or null. */
function keywordQuery(query) {
  const words = [...new Set(String(query).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])].slice(0, 24);
  return words.length ? words.join(' | ') : null;
}

/**
 * Finds passages two ways at once and merges the two rankings: by meaning
 * (the embedding) and by exact words (names, codes, figures a meaning search
 * blurs). A passage high on either list is returned; high on both comes first.
 */
async function searchDocumentChunks({ userId, sourceIds, query, limit = 6 }) {
  if (!sourceIds || sourceIds.length === 0) return [];
  const take = Math.min(Math.max(Number(limit) || 6, 1), 16);
  const vecLit = toVectorLiteral(await embedText(query, 'RETRIEVAL_QUERY'));

  const { rows } = await db.query(
    `
      WITH by_meaning AS (
        SELECT id, row_number() OVER (ORDER BY embedding <=> $1::vector) AS r
        FROM document_chunks
        WHERE user_id = $2 AND source_id = ANY($3::uuid[]) AND embedding IS NOT NULL
        ORDER BY embedding <=> $1::vector
        LIMIT 40
      ),
      by_words AS (
        SELECT c.id, row_number() OVER (ORDER BY ts_rank_cd(c.tsv, q.q) DESC) AS r
        FROM document_chunks c, (SELECT to_tsquery('english', $4) AS q) q
        WHERE $4::text IS NOT NULL AND c.user_id = $2 AND c.source_id = ANY($3::uuid[]) AND c.tsv @@ q.q
        ORDER BY ts_rank_cd(c.tsv, q.q) DESC
        LIMIT 40
      ),
      merged AS (
        SELECT COALESCE(m.id, w.id) AS id,
               COALESCE(1.0 / (60 + m.r), 0) + COALESCE(1.0 / (60 + w.r), 0) AS score
        FROM by_meaning m FULL JOIN by_words w ON m.id = w.id
      )
      SELECT c.source_id, s.name AS source_name, s.kind AS source_kind, s.source_url, s.unit,
             c.chunk_index, c.content, c.page_no, c.heading, c.image_id,
             i.width AS image_width, i.height AS image_height, i.kind AS image_kind,
             merged.score
      FROM merged
      JOIN document_chunks c ON c.id = merged.id
      JOIN sources s ON s.id = c.source_id
      LEFT JOIN source_images i ON i.id = c.image_id
      ORDER BY merged.score DESC, c.chunk_index ASC
      LIMIT $5
    `,
    [vecLit, userId, sourceIds, keywordQuery(query), take]
  );

  return rows.map((r) => ({
    sourceId: r.source_id,
    sourceName: r.source_name,
    sourceKind: r.source_kind,
    sourceUrl: r.source_url,
    unit: r.unit || 'part',
    page: r.page_no,
    heading: r.heading || undefined,
    chunkIndex: r.chunk_index,
    content: r.content,
    ...(r.image_id
      ? { picture: { address: pictureUrl(r.image_id), width: r.image_width, height: r.image_height, kind: r.image_kind } }
      : {}),
  }));
}

/** The public address of a picture taken from a document. */
function pictureUrl(id) {
  const base = (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 4001}`).replace(/\/$/, '');
  return `${base}/api/media/doc/${id}`;
}

module.exports = {
  chunkText,
  chunkPages,
  embedText,
  indexPassages,
  searchDocumentChunks,
  pictureUrl,
};
