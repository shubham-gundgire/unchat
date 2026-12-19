/**
 * What a model is asked to do while a document is being taken in:
 *   - read a page that has no text layer (a scan) by sight;
 *   - say what a picture shows, so it can be found by search and placed with
 *     the right caption;
 *   - draw the map of the document: what it is, a short summary, and its
 *     parts with the page range of each. The map is what the chat agent sees
 *     of a document before it reads anything, so it knows where to look.
 *
 * Each call is small and independent; a failure costs that one result (a
 * picture without a caption is dropped, a missing map falls back to the
 * headings found in the text) and never the upload.
 */
const Anthropic = require('@anthropic-ai/sdk');

const INGEST_MODEL = process.env.INGEST_MODEL || 'claude-haiku-5-5';
const MAP_INPUT_CHARS = Number(process.env.DOCUMENT_MAP_INPUT_CHARS) || 160000;

let client = null;
function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not configured');
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}

/** One call that must answer through `tool`; returns the tool input. */
async function ask({ system, content, tool, maxTokens }) {
  const response = await anthropic().messages.create({
    model: INGEST_MODEL,
    max_tokens: maxTokens,
    thinking: { type: 'disabled' },
    system,
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
    messages: [{ role: 'user', content }],
  });
  const block = response.content.find((b) => b.type === 'tool_use');
  if (!block || !block.input || typeof block.input !== 'object') throw new Error('The model returned no result');
  if (response.stop_reason === 'max_tokens') throw new Error('The result was cut off');
  return block.input;
}

const imageBlock = (buffer, mime) => ({
  type: 'image',
  source: { type: 'base64', media_type: mime, data: Buffer.from(buffer).toString('base64') },
});

/** Reads a page picture and returns its text in reading order. */
async function readPageBySight(pngBuffer) {
  const response = await anthropic().messages.create({
    model: INGEST_MODEL,
    max_tokens: 5000,
    thinking: { type: 'disabled' },
    system:
      'You transcribe a page of a document from its picture. Write every word on the page in reading order, exactly as printed: do not summarise, correct or add anything. Write a heading on its own line starting with "# ". Write a table one row per line with " | " between cells. Where the page has a chart, diagram or photo, write one line in square brackets saying what it shows, with the figures that can be read from it. If the page is empty, reply with nothing. Reply with the transcription only.',
    messages: [{ role: 'user', content: [imageBlock(pngBuffer, 'image/png'), { type: 'text', text: 'Transcribe this page.' }] }],
  });
  return response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

const CAPTION_TOOL = {
  name: 'describe_picture',
  description: 'Record what the picture shows.',
  input_schema: {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: ['chart', 'table', 'diagram', 'photo', 'screenshot', 'map', 'logo', 'decoration'],
        description: 'logo: a brand mark or signature. decoration: a background, divider, icon or stock ornament that carries no information.',
      },
      shows: {
        type: 'string',
        description:
          'One or two sentences: what the picture shows, in the words a reader would search for. For a chart or table, name what is measured and the figures or trend that can be read from it. State only what is visible.',
      },
    },
    required: ['kind', 'shows'],
  },
};

/** Says what a picture shows. Returns { kind, shows }. */
async function describePicture({ buffer, mime, documentName, nearbyText }) {
  const out = await ask({
    system: 'You describe one picture taken from a document so that it can be found and captioned later. Be exact and brief.',
    tool: CAPTION_TOOL,
    maxTokens: 400,
    content: [
      imageBlock(buffer, mime),
      {
        type: 'text',
        text: `The picture is from "${documentName}". Text printed near it, for context only:\n${String(nearbyText || '').slice(0, 700)}`,
      },
    ],
  });
  return { kind: String(out.kind || 'photo'), shows: String(out.shows || '').replace(/\s+/g, ' ').trim().slice(0, 500) };
}

const MAP_TOOL = {
  name: 'record_document_map',
  description: 'Record the map of the document.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', description: 'What sort of document this is, in a few words.' },
      summary: {
        type: 'string',
        description: 'Four to six sentences: what the document is, who or what it is about, the period or scope it covers, and its main points. Facts from the text only.',
      },
      parts: {
        type: 'array',
        description:
          'The document divided into its real parts, in order, covering it from the first part number to the last with no gaps and no overlaps. Between 3 and 40 parts: follow the document\'s own structure, and group small neighbours rather than listing every heading.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'The part\'s own heading, or a few words naming it.' },
            from: { type: 'integer', description: 'First part number it covers.' },
            to: { type: 'integer', description: 'Last part number it covers.' },
            about: { type: 'string', description: 'One sentence: what a reader finds here (the subjects, the kinds of figures), so they know whether to look here.' },
          },
          required: ['title', 'from', 'to', 'about'],
        },
      },
      topics: {
        type: 'array',
        items: { type: 'string' },
        description: 'Up to 15 names, terms and subjects the document is about, as written in it.',
      },
    },
    required: ['kind', 'summary', 'parts', 'topics'],
  },
};

function looksLikeHeading(line) {
  const t = line.trim();
  if (t.length < 4 || t.length > 90 || /[.,;:]$/.test(t)) return false;
  if (/^#{1,4}\s+\S/.test(t)) return true;
  if (/^(item|part|chapter|section|note|appendix)\s+[\dIVXA-Z]+/i.test(t)) return true;
  if (/^\d+(\.\d+)*[.)]?\s+[A-Z]/.test(t) && t.split(/\s+/).length <= 10) return true;
  const words = t.split(/\s+/);
  if (words.length > 9) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  return letters.length >= 4 && letters === letters.toUpperCase();
}

/** The whole document, shortened evenly so it fits one reading: the top of every part and its heading lines. */
function digest(pages) {
  const budget = Math.max(160, Math.min(1600, Math.floor(MAP_INPUT_CHARS / Math.max(1, pages.length))));
  return pages
    .map((p) => {
      const head = p.text.slice(0, budget);
      const later = p.text
        .slice(budget)
        .split('\n')
        .filter(looksLikeHeading)
        .slice(0, 6)
        .map((l) => l.trim());
      return `[${p.n}]${p.title ? ` ${p.title}` : ''}\n${head}${later.length ? `\n(headings further down: ${later.join(' | ')})` : ''}`;
    })
    .join('\n\n');
}

/** A map made without a model: the headings found, each running to the next. */
function fallbackMap(pages) {
  const starts = [];
  for (const p of pages) {
    const heading = p.title || p.text.split('\n').slice(0, 6).find(looksLikeHeading) || '';
    const title = heading.replace(/^#+\s*/, '').trim();
    if (title && (starts.length === 0 || starts[starts.length - 1].title !== title)) starts.push({ title, from: p.n });
  }
  const last = pages[pages.length - 1]?.n || 1;
  const step = Math.max(1, Math.ceil(starts.length / 40));
  const kept = starts.filter((_, i) => i % step === 0);
  if (kept.length === 0) kept.push({ title: 'Whole document', from: pages[0]?.n || 1 });
  kept[0].from = pages[0]?.n || 1;
  return {
    kind: '',
    summary: pages.map((p) => p.text).join(' ').replace(/\s+/g, ' ').slice(0, 600),
    parts: kept.map((s, i) => ({ title: s.title.slice(0, 100), from: s.from, to: i + 1 < kept.length ? Math.max(s.from, kept[i + 1].from - 1) : last, about: '' })),
    topics: [],
    made: 'headings',
  };
}

/** Makes the parts a clean cover of first..last: ordered, inside the range, no gaps or overlaps. */
function cleanParts(parts, first, last) {
  const ok = (Array.isArray(parts) ? parts : [])
    .map((p) => ({
      title: String(p?.title || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      from: Math.round(Number(p?.from)),
      to: Math.round(Number(p?.to)),
      about: String(p?.about || '').replace(/\s+/g, ' ').trim().slice(0, 240),
    }))
    .filter((p) => p.title && Number.isFinite(p.from) && Number.isFinite(p.to))
    .sort((a, b) => a.from - b.from)
    .slice(0, 40);
  const out = [];
  let next = first;
  for (const p of ok) {
    const from = Math.max(first, Math.min(p.from, last));
    const to = Math.max(from, Math.min(p.to, last));
    if (to < next) continue;
    // Two parts may share a page (one ends where the next begins); a gap is closed.
    out.push({ ...p, from: Math.min(from, next), to });
    next = to + 1;
  }
  if (out.length === 0) return [];
  out[0].from = first;
  out[out.length - 1].to = last;
  return out;
}

/** Draws the map of a document. Never throws: falls back to the headings found. */
async function buildDocumentMap({ name, unit, pages }) {
  if (pages.length === 0) return fallbackMap(pages);
  const first = pages[0].n;
  const last = pages[pages.length - 1].n;
  try {
    const out = await ask({
      system: `You are given a document, shortened: for each ${unit} (numbered in square brackets) its opening text and the headings found further down. Draw its map so that someone who has not read it knows what it holds and where. Use ${unit} numbers exactly as given.`,
      tool: MAP_TOOL,
      maxTokens: 6000,
      content: `Document: "${name}" (${pages.length} ${unit}s, numbered ${first} to ${last})\n\n${digest(pages)}`,
    });
    const parts = cleanParts(out.parts, first, last);
    if (parts.length === 0) throw new Error('The map had no usable parts');
    return {
      kind: String(out.kind || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      summary: String(out.summary || '').replace(/\s+/g, ' ').trim().slice(0, 1400),
      parts,
      topics: (Array.isArray(out.topics) ? out.topics : []).map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 15),
      made: 'model',
    };
  } catch (err) {
    console.warn(`[ingest] map of "${name}" fell back to headings: ${err.message}`);
    return fallbackMap(pages);
  }
}

module.exports = { readPageBySight, describePicture, buildDocumentMap, looksLikeHeading };
