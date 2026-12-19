/**
 * Artifacts: a document or a dashboard that opens beside the chat.
 *
 * An artifact is a list of sections. Each section is its own small OpenUI
 * program. That is what makes a long page fast and editable:
 *   - the chat agent only writes the outline (one short tool call);
 *   - every section is then written by its own model call, all at the same
 *     time, so a six-section page takes about as long as one section;
 *   - a later edit rewrites one section and leaves the rest untouched.
 *
 * Sections never import from the chat agent; the agent passes in what they
 * need (the model client, the cached prompt prefix, the validator helpers).
 */
const crypto = require('crypto');
const db = require('../db');
const { querySessionCsvs, BOUND_MAX_ROWS } = require('./duckdb');
const { findDocument, materialFor } = require('./documents');
const { searchDocumentChunks } = require('./embeddings');
const { extractQueries } = require('./openuiValidator');
const { normalizeDashboardFilters } = require('./dashboardFilters');
const { selectKits, kitsBlock } = require('./kits');

const SECTION_MAX_TOKENS = Number(process.env.SECTION_MAX_TOKENS) || 7000;
const MAX_SECTIONS = Number(process.env.ARTIFACT_MAX_SECTIONS) || 16;
// How much of a document one section writer is given to read in full.
const SECTION_SOURCE_CHARS = Number(process.env.SECTION_SOURCE_CHARS) || 60000;
const KINDS = ['document', 'dashboard', 'presentation'];
const PAGE_WIDTH = process.env.ARTIFACT_PAGE_WIDTH || '760px';

const ARTIFACT_COLUMNS =
  'id, user_id, session_id, kind, title, subtitle, sections, theme_id, design_system_snapshot, query_results, share_token, editable, state, live_sources, refreshed_at, auto_refresh, created_at, updated_at';

const CREATE_ARTIFACT_TOOL = {
  name: 'create_artifact',
  // The input is acted on while it is still being written (see startArtifact).
  eager_input_streaming: true,
  description:
    'Open a full page in the side panel beside the chat and write it there, instead of answering inside the chat. Use it ONLY when the person asks for a page by name (a document, a report, a write-up, a presentation, a deck, slides, a dashboard, a page, something to share or keep), or asks for a whole attached file to be summarised, restyled or turned into something. For an interactive app or a set of live research results use open_board. Keep small answers in chat. kind "document" is a page to read. kind "presentation" is a deck: one section is one slide. kind "dashboard" is a live board over the tables, where every figure, chart and list is bound to a query that runs again each time the page is opened, by its owner or by anyone with its link. You write only the outline: each section is then written at the same time by its own writer, who sees your brief for that section, the whole outline, the description of every table, and the stretch of a document you point it at with `source`. Three ways to feed a writer, by where the content comes from. (1) From an attached document: you do not need to read the document yourself first. Plan the outline from its map in the session context, and give each section the `source` range it is written from; its writer reads that range in full, with the pictures on it. Give `source` whenever the content of a section comes from a document, even if you have read it: without it the writer sees neither the document nor its pictures. Together the ranges cover every part the page is meant to carry, so nothing the person would look for is dropped; a range longer than about 25 pages is split over more sections. The brief then says what to make of that stretch, not what it contains. (2) From the tables: the brief names the tables, the columns and the measures (what is counted, summed or compared, grouped and filtered by what, over which period). One section holds one subject with several figures and charts, so a board of twenty or thirty components is six to ten sections. Define each measure once and repeat that definition word for word in every brief that uses it (which rows count and which are left out), so two sections never show different values for the same thing. (3) From what you looked up this turn: the brief carries every fact, figure, name, address, picture address and link the section needs, copied exactly. Every brief also says how the section differs from its neighbours. Use as many sections as the content needs, from 3 to 16; the first one opens the page. Give the fields in the order listed: kind, title, subtitle, outline, then sections; the writer of a section starts the moment its brief is complete. After this tool returns, the page is finished.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['document', 'dashboard', 'presentation'] },
      title: { type: 'string', description: 'The page title, a few words.' },
      subtitle: { type: 'string', description: 'One line under the title: what this page is and what it is based on.' },
      outline: {
        type: 'array',
        items: { type: 'string' },
        description: 'Every section heading, in order. Written before the sections so the page can open at once.',
      },
      sections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            heading: { type: 'string', description: 'The section heading, a few words.' },
            source: {
              type: 'object',
              description: 'The stretch of an attached document this section is written from. Its writer reads it in full.',
              properties: {
                document: { type: 'string', description: 'The document name as listed in the session context.' },
                from: { type: 'integer', description: 'First page, slide or section of the stretch.' },
                to: { type: 'integer', description: 'Last page, slide or section of the stretch.' },
              },
              required: ['document', 'from', 'to'],
            },
            brief: { type: 'string', description: 'What this section shows and how; and the facts it needs when they do not come from `source` or the tables.' },
          },
          required: ['heading', 'brief'],
        },
      },
    },
    required: ['kind', 'title', 'outline', 'sections'],
  },
};

function newSectionId() {
  return crypto.randomBytes(5).toString('hex');
}

/** The design system a page is drawn with: the chat one, at page width. */
function pageDesignSystem(designSystem) {
  const { recipes: _recipes, ...snapshot } = designSystem;
  const tokens = snapshot.tokens || {};
  return {
    ...snapshot,
    tokens: { ...tokens, roles: { ...(tokens.roles || {}), cardWidth: PAGE_WIDTH } },
  };
}

function sectionGuide({ kind, title, subtitle, sections, index, userMessage, editing, pageRoot }) {
  const outline = sections
    .map((s, i) => `${i + 1}. ${s.heading}${i === index ? '   <- you write this one' : ''}${s.brief ? `\n   ${s.brief.replace(/\s+/g, ' ').slice(0, i === index ? 6000 : 220)}` : ''}`)
    .join('\n');
  const isDashboard = kind === 'dashboard';
  const isDeck = kind === 'presentation';
  const what = isDashboard ? 'live dashboard' : isDeck ? 'presentation' : 'document';
  const opening =
    index === 0 && !editing
      ? isDeck
        ? `You write the title slide: the title "${title}", one line saying what the deck is about, and nothing else that needs reading.`
        : `You open the page: lead with its title "${title}", one line saying what it is, and the headline ${isDashboard ? 'figures' : 'facts'}. Use the richest opening the design system has.`
      : isDeck
        ? 'Start with the slide\'s own title, set in the design system\'s heading style. Do not repeat the deck title or the logo.'
        : 'Start with the section heading, set in the design system\'s heading style. Do not repeat the page title, the logo or an introduction to the page.';
  const form = isDeck
    ? `- One section is one slide, shown ${PAGE_WIDTH} wide in a 16:9 frame (about ${Math.round((parseInt(PAGE_WIDTH, 10) * 9) / 16)}px tall) and presented full screen one at a time. A slide carries one idea: its title, and one main element (at most five short points, or one chart, or one picture with a few words, or three or four big figures, or one short table). Everything fits the frame without scrolling. Say it in few words, in large type; what does not fit belongs on another slide, not in smaller type. Slides next to each other must not look alike.`
    : `- The page is ${PAGE_WIDTH} wide and is read like a designed report, not a chat bubble: use the width (columns, grids, a chart beside its explanation), and give the section real substance. Neighbouring sections must not look alike, so choose the form that fits THIS content (figures, a chart, a comparison, a ranked list, steps, a timeline, a table, a quote, a map, pictures) rather than a generic stack of text.`;
  const truth = isDashboard
    ? `Every figure, chart, table and list is bound to a Query over the tables, so the board is correct every time it is opened. Never type a value from the tables. A currency sign or a unit is shown only when the tables state it (in a column name or in the values); otherwise a figure is a plain number. Give this section a single analytical purpose. Lead with its main measure and pair it with the most informative comparison. Keep units, periods and number formatting consistent across sections. Use a separate query for each distinct view. A bound query may return at most ${BOUND_MAX_ROWS} rows: aggregate in SQL.`
    : 'Use only facts from your brief, the material below and bound queries. If a fact is missing, leave it out; never invent a figure, a name or a quote.';
  return `## You are writing one section of a ${what}
The page is "${title}"${subtitle ? ` (${subtitle})` : ''}. It was asked for with: "${String(userMessage || '').replace(/\s+/g, ' ').slice(0, 500)}"
It is shown in a side panel and can be shared as a page, ${PAGE_WIDTH} wide. Every section is written by a different writer at the same time, then ${isDeck ? 'shown in order' : 'stacked top to bottom'}.

Outline:
${outline}

How to write your section:
- Reply with <openui>...</openui> only: no <summary>, nothing before or after. root = Stack([...]) holds this section and nothing else.
- ${opening}
${pageRoot ? `- The page itself supplies the backdrop, so this replaces the design system's root card rule: your root is exactly Box([...], "${pageRoot}"), with no background, outer padding or outer radius of its own. Inside it, everything follows the design system.\n` : ''}- Stay inside your own brief. The other sections cover the rest; do not restate them.
${form}
- It is a page, not a conversation: no follow-up chips, and no button whose only job is to ask another question. Links to real addresses are welcome.
- ${truth}
- When you are given a stretch of a document to write from, the section carries what matters in it: its figures exactly as printed (with unit and period), its named people, places and dates, its findings and its tables, reorganised so they are easy to take in. Shorten wording, never drop a fact a reader of that stretch would look for, and add nothing that is not in it. A picture listed with the material is shown with Img (its address copied exactly) where it helps, with its caption.`;
}

/** The stretch of a document a section is written from, in full. */
async function sourceMaterial({ docSources, source }) {
  if (!source || !source.document) return '';
  try {
    const doc = findDocument(docSources, source.document);
    const got = await materialFor({ source: doc, from: source.from, to: source.to, maxChars: SECTION_SOURCE_CHARS });
    if (!got) return '';
    const pictures = got.pictures.length
      ? `\n\nPictures on these ${got.unit}s (show with Img, address copied exactly):\n${got.pictures
          .map((p) => `- ${p.address} (${p.width}x${p.height}, ${p.kind}, ${got.unit} ${p[got.unit]}): ${p.shows}`)
          .join('\n')}`
      : '';
    return `## The stretch of "${got.document}" this section is written from (${got.unit}s ${got.from} to ${got.to}${
      got.shortened ? '; too long to give in full, so each is cut to the same length' : ', in full'
    })\n${got.text}${pictures}`;
  } catch (err) {
    console.error('[artifact] source material failed:', err.message);
    return '';
  }
}

/** Passages of the attached documents that match a section. */
async function retrieveMaterial({ userId, docSourceIds, query, limit = 10 }) {
  if (!docSourceIds || docSourceIds.length === 0) return '';
  try {
    const hits = await searchDocumentChunks({ userId, sourceIds: docSourceIds, query: query.slice(0, 2000), limit });
    if (hits.length === 0) return '';
    const ordered = [...hits].sort((a, b) =>
      a.sourceName === b.sourceName ? (a.page ?? 0) - (b.page ?? 0) || a.chunkIndex - b.chunkIndex : a.sourceName.localeCompare(b.sourceName)
    );
    return `## Material from the attached documents (passages matching this section)\n${ordered
      .map((h) => `[${h.sourceName}${h.page != null ? ` · ${h.unit} ${h.page}` : ''}${h.heading ? ` · ${h.heading}` : ''}]\n${h.content}${h.picture ? `\n(picture address: ${h.picture.address}, ${h.picture.width}x${h.picture.height})` : ''}`)
      .join('\n\n')}`;
  } catch (err) {
    console.error('[artifact] retrieval failed:', err.message);
    return '';
  }
}

/** Runs each distinct SQL once, announces the rows, remembers the outcome. */
/**
 * A currency sign that the tables themselves never state. A writer that adds
 * one is guessing, and two writers guess differently.
 */
function inventedCurrency(text, tablesText) {
  const found = new Set();
  for (const m of String(text || '').matchAll(/[£€₹¥₩₽]|'\$\s?'|"\$\s?"|\$(?=\d)/g)) found.add(m[0].replace(/['"\s]/g, ''));
  return [...found].filter((sym) => !String(tablesText || '').includes(sym));
}

function createQueryRunner({ csvSources, emit, artifactId, tablesText, dashboard = false }) {
  const runs = new Map();
  const run = (sql) => {
    if (!runs.has(sql)) {
      runs.set(
        sql,
        querySessionCsvs(csvSources, sql, BOUND_MAX_ROWS)
          .then((res) =>
            res.truncated
              ? { ok: false, error: `it returns more than ${BOUND_MAX_ROWS} rows. Aggregate in SQL (GROUP BY, count, sum) or add ORDER BY and LIMIT.` }
              : { ok: true, result: { rows: res.rows || [] } }
          )
          .catch((err) => ({ ok: false, error: err.message }))
          .then((outcome) => {
            if (outcome.ok) emit({ type: 'artifact_data', artifactId, key: sql, result: outcome.result });
            return outcome;
          })
      );
    }
    return runs.get(sql);
  };
  const sqlOf = (q) => (q.args && typeof q.args.sql === 'string' ? q.args.sql.trim() : '');
  return {
    start(code) {
      if (csvSources.length === 0) return;
      for (const q of extractQueries(code)) {
        if (q.tool === 'query_csv_sql' && sqlOf(q)) run(sqlOf(q));
      }
    },
    async settle(code) {
      const problems = [];
      const queries = extractQueries(code);
      if (dashboard && csvSources.length && !queries.length) {
        problems.push('A live dashboard section needs a Query("query_csv_sql", {sql: "..."}) bound to the displayed data. Replace static measures with references to the query result.');
      }
      for (const q of queries) {
        const sql = sqlOf(q);
        if (q.tool !== 'query_csv_sql') problems.push(`${q.id}: Query("${q.tool}") is not available. Only query_csv_sql can be bound.`);
        else if (!sql) problems.push(`${q.id}: the Query needs a literal {sql: "..."} argument.`);
        else if (csvSources.length === 0) problems.push(`${q.id}: there are no CSV tables to query. Write the content directly.`);
        else {
          const outcome = await run(sql);
          if (!outcome.ok) problems.push(`${q.id}: the SQL failed: ${outcome.error}`);
        }
      }
      // On a board over the tables every unit must come from the tables.
      if (dashboard && csvSources.length > 0) {
        const invented = inventedCurrency(code, tablesText);
        if (invented.length > 0) {
          problems.push(`The currency sign ${invented.join(' ')} is not stated anywhere in the tables, so it is a guess. Show these figures as plain numbers, with no currency sign in the SQL or in the text.`);
        }
      }
      return problems;
    },
    async results(code) {
      const used = code && new Set(extractQueries(code).map(sqlOf));
      const out = {};
      for (const [sql, pending] of runs) {
        if (used && !used.has(sql)) continue;
        const outcome = await pending;
        if (outcome.ok) out[sql] = outcome.result;
      }
      return out;
    },
  };
}

function openuiOf(text, parse) {
  const parsed = parse(text);
  if (parsed.openuiCode) return parsed.openuiCode;
  // A cut-off answer has no closing tag: keep the whole lines that arrived.
  const at = text.indexOf('<openui>');
  if (at < 0) return null;
  const body = text.slice(at + 8);
  const lastBreak = body.lastIndexOf('\n');
  return lastBreak > 0 ? body.slice(0, lastBreak).trim() : null;
}

/**
 * Writes one section. ctx carries what the chat agent already built:
 *   client, model, request, effort, tools, prefix (cached system blocks),
 *   contextBlock (tables and binding rules), check, repairPrompt, applyRepair,
 *   parseAgentOutput, addUsage, usage, designSystem, userId, docSourceIds.
 */
async function writeSection({ ctx, plan, index, artifactId, queries, emit, userTurn, editing = false, extraMaterial = '' }) {
  const section = plan.sections[index];
  const started = Date.now();
  // A section pointed at a stretch of a document reads that stretch in full,
  // and it always gets the passages, from anywhere in the documents, that
  // match its brief: an opening section draws on the whole document.
  const [fromSource, matching] = extraMaterial
    ? ['', '']
    : await Promise.all([
        sourceMaterial({ docSources: ctx.docSources, source: section.source }),
        retrieveMaterial({
          userId: ctx.userId,
          docSourceIds: ctx.docSourceIds,
          query: `${section.heading}. ${section.brief}`,
          limit: section.source ? 8 : 12,
        }),
      ]);
  const material = extraMaterial || [fromSource, matching].filter(Boolean).join('\n\n');
  const kits = kitsBlock(selectKits(`${ctx.userMessage || ''} ${plan.title} ${section.heading} ${section.brief} ${userTurn || ''}`, []));
  const system = [
    ...ctx.prefix,
    {
      type: 'text',
      text: [
        sectionGuide({ ...plan, index, userMessage: ctx.userMessage, editing, pageRoot: ctx.designSystem?.tokens?.roles?.pageRoot }),
        kits,
        ctx.contextBlock,
        material,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
  const messages = [
    {
      role: 'user',
      content:
        userTurn ||
        `Write section ${index + 1}, "${section.heading}".${
          section.brief
            ? `\n\nBrief: ${section.brief}`
            : `\n\nNo brief was written for this section. Take its facts from the conversation the page came from${
                ctx.conversation ? `:\n<conversation>\n${ctx.conversation}\n</conversation>` : ', if any is given above'
              }\nWhere that gives nothing, write what is well established about the subject and leave out ratings, prices, quotes and figures you cannot support.`
        }`,
    },
  ];

  const call = async (live) => {
    const stream = ctx.client.messages.stream({
      model: ctx.model,
      max_tokens: SECTION_MAX_TOKENS,
      output_config: { effort: ctx.effort },
      ...(ctx.request || {}),
      system,
      // The same tool list as the chat call keeps the cached prompt prefix
      // valid; a section never calls a tool.
      ...(ctx.tools && ctx.tools.length > 0 ? { tools: ctx.tools, tool_choice: { type: 'none' } } : {}),
      messages,
    });
    if (live) {
      let soFar = '';
      stream.on('text', (text) => {
        emit({ type: 'artifact_delta', artifactId, sectionId: section.id, text });
        soFar += text;
        if (text.includes('\n') && soFar.includes('Query(')) {
          const at = soFar.indexOf('<openui>');
          if (at >= 0) queries.start(soFar.slice(at + 8, soFar.lastIndexOf('\n')));
        }
      });
    }
    const response = await stream.finalMessage();
    ctx.addUsage(ctx.usage, response.usage);
    return response;
  };
  const textOf = (response) =>
    response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');

  let code = null;
  let errors = [];
  try {
    let response = await call(true);
    if (response.stop_reason === 'refusal') throw new Error('The model declined to write this section.');
    code = openuiOf(textOf(response), ctx.parseAgentOutput);
    if (!code && response.stop_reason !== 'max_tokens') {
      // An empty reply is not an answer. Ask once more, plainly.
      console.warn(`[artifact] section "${section.heading}" came back empty, asking again. stop_reason=${response.stop_reason} text: ${textOf(response).slice(0, 300)}`);
      messages[messages.length - 1] = {
        role: 'user',
        content: `${messages[messages.length - 1].content}\n\nA first attempt did not contain the section. It must be written: reply with <openui>...</openui> holding it and nothing else. Where the material lacks something the brief asks for, leave that out and build the section from what the material does give; do not explain what is missing.`,
      };
      response = await call(true);
      code = openuiOf(textOf(response), ctx.parseAgentOutput);
    }
    if (!code) {
      console.warn(`[artifact] section "${section.heading}" had no interface. stop_reason=${response.stop_reason} text: ${textOf(response).slice(0, 400)}`);
      throw new Error('The section came back empty.');
    }
    let verdict = ctx.check(code, ctx.designSystem);
    errors = [...verdict.errors, ...(await queries.settle(code))];

    if (errors.length > 0 && response.stop_reason !== 'max_tokens') {
      console.warn(`[artifact] section "${section.heading}" repair needed: ${errors.join(' | ')}`);
      messages.push({ role: 'assistant', content: response.content });
      messages.push({ role: 'user', content: ctx.repairPrompt(errors) });
      try {
        const fix = await call(false);
        const candidate = ctx.applyRepair(code, textOf(fix));
        if (candidate) {
          verdict = ctx.check(candidate, ctx.designSystem);
          const after = [...verdict.errors, ...(await queries.settle(candidate))];
          if (after.length < errors.length) {
            code = candidate;
            errors = after;
          }
        }
      } catch (err) {
        console.error('[artifact] section repair failed:', err.message);
      }
    }
  } catch (err) {
    console.error(`[artifact] section "${section.heading}" failed:`, err.message);
    const done = { ...section, code: code || '', status: code ? 'ready' : 'error', error: err.message };
    emit({ type: 'artifact_section', artifactId, section: done });
    return done;
  }
  // Do not save a failed binding as a live chart with plausible but empty values.
  if (errors.length && plan.kind === 'dashboard' && ctx.csvSources.length &&
      ((await queries.settle(code)).length || errors.some(e => e.includes('SQL is static')))) {
    const failed = { ...section, code: '', status: 'error', error: 'This section could not connect to the table. Retry the section.' };
    emit({ type: 'artifact_section', artifactId, section: failed });
    return failed;
  }
  if (plan.kind === 'dashboard' && code.includes('@Filter(')) {
    const normalized = normalizeDashboardFilters(code, await queries.results(code));
    if (normalized !== code && ctx.check(normalized, ctx.designSystem).ok) code = normalized;
  }
  if (errors.length > 0) console.warn(`[artifact] section "${section.heading}" unresolved: ${errors.join(' | ')}`);
  const done = { ...section, code, status: 'ready', ms: Date.now() - started };
  emit({ type: 'artifact_section', artifactId, section: done });
  return done;
}

/**
 * Builds a page while its outline is still being written.
 *
 * The chat model streams the create_artifact input. feed() is called with
 * each partial copy of it: as soon as the headings are known the page opens in
 * the browser, and as soon as one section's brief is complete its writer
 * starts, without waiting for the briefs that follow. finish() is called with
 * the complete input and resolves with the saved page.
 */
// Pages with a writer running in this process. A section still marked pending
// on a page that is not listed here was interrupted (a failed turn, a restart)
// and will never finish by itself.
const writing = new Set();
const isWriting = (id) => writing.has(id);
const markWriting = (id, on) => (on ? writing.add(id) : writing.delete(id));

/** The sections as they really stand: a pending one nobody is writing is marked interrupted. */
function settledSections(row) {
  const sections = Array.isArray(row?.sections) ? row.sections : [];
  if (isWriting(row.id)) return sections;
  return sections.map((s) => (s.status === 'pending' && !s.code ? { ...s, status: 'interrupted' } : s));
}

function startArtifact({ ctx, sessionId, emit }) {
  let rowPromise = null;
  let ids = [];
  const writers = new Map(); // index -> promise of the written section
  let queries = null;
  let lastPlan = null;

  const partialPlan = (input) => {
    const headings = Array.isArray(input?.outline) ? input.outline.map((h) => String(h || '').trim()) : [];
    const given = Array.isArray(input?.sections) ? input.sections : [];
    const count = Math.min(Math.max(headings.length, given.length), MAX_SECTIONS);
    while (ids.length < count) ids.push(newSectionId());
    const sections = [];
    for (let i = 0; i < count; i++) {
      const src = given[i]?.source;
      const from = Math.round(Number(src?.from));
      const to = Math.round(Number(src?.to));
      sections.push({
        id: ids[i],
        heading: String(given[i]?.heading || headings[i] || '').trim().slice(0, 120) || `Section ${i + 1}`,
        brief: String(given[i]?.brief || '').trim().slice(0, 6000),
        ...(src && typeof src.document === 'string' && Number.isFinite(from) && Number.isFinite(to)
          ? { source: { document: src.document.slice(0, 300), from, to: Math.max(from, to) } }
          : {}),
      });
    }
    return {
      kind: KINDS.includes(input?.kind) ? input.kind : 'document',
      title: String(input?.title || '').trim().slice(0, 140) || 'Untitled',
      subtitle: String(input?.subtitle || '').trim().slice(0, 240),
      sections,
    };
  };

  const openPage = (plan) => {
    if (rowPromise) return rowPromise;
    const pending = plan.sections.map((s) => ({ ...s, code: '', status: 'pending' }));
    rowPromise = db
      .query(
        `INSERT INTO artifacts (user_id, session_id, kind, title, subtitle, sections, theme_id, design_system_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb)
         RETURNING ${ARTIFACT_COLUMNS}`,
        [
          ctx.userId,
          sessionId,
          plan.kind,
          plan.title,
          plan.subtitle,
          JSON.stringify(pending),
          ctx.designSystem.slug || null,
          JSON.stringify(pageDesignSystem(ctx.designSystem)),
        ]
      )
      .then(({ rows }) => {
        queries = createQueryRunner({ csvSources: ctx.csvSources, emit, artifactId: rows[0].id, tablesText: ctx.tablesText, dashboard: plan.kind === 'dashboard' });
        writing.add(rows[0].id);
        emit({ type: 'artifact_start', artifact: publicShape(rows[0]) });
        return rows[0];
      });
    return rowPromise;
  };

  const startWriter = (plan, index) => {
    if (writers.has(index)) return;
    // The writer sees the outline as it stands now: every heading, and the
    // briefs written so far.
    const frozen = { ...plan, sections: plan.sections.map((s) => ({ ...s })) };
    writers.set(
      index,
      openPage(plan).then((row) => writeSection({ ctx, plan: frozen, index, artifactId: row.id, queries, emit }))
    );
  };

  return {
    started: () => Boolean(rowPromise),
    /** Call when the turn is over, however it ended. */
    async release() {
      if (!rowPromise) return;
      try {
        writing.delete((await rowPromise).id);
      } catch {
        // The page was never saved, so there is nothing to release.
      }
    },
    /** A partial copy of the tool input. Values still being written may be cut short. */
    feed(input) {
      if (!input || typeof input !== 'object') return;
      // "sections" appears only after kind, title, subtitle and outline are complete.
      if (!Array.isArray(input.sections) || !Array.isArray(input.outline) || input.outline.length === 0) return;
      const plan = partialPlan(input);
      lastPlan = plan;
      openPage(plan);
      // A section is complete once the next one has begun.
      for (let i = 0; i < input.sections.length - 1 && i < plan.sections.length; i++) {
        if (plan.sections[i].brief) startWriter(plan, i);
      }
    },
    /** The complete tool input (or, after a cut-off, the last partial one). */
    async finish(input) {
      const given = Array.isArray(input?.sections) ? input.sections.filter((s) => s && s.heading) : [];
      // The detailed sections are the truth; headings are only the early announcement.
      const plan = partialPlan({ ...input, outline: given.map((s) => s.heading), sections: given });
      if (plan.sections.length === 0) {
        if (lastPlan && lastPlan.sections.length > 0) return this.finish({ ...lastPlan, outline: lastPlan.sections.map((s) => s.heading) });
        throw new Error('The outline has no sections');
      }
      const reopened = !rowPromise;
      const row = await openPage(plan);
      if (!reopened) emit({ type: 'artifact_sections', artifactId: row.id, sections: plan.sections.map((s) => ({ ...s, code: '', status: 'pending' })), keep: true });
      for (let i = 0; i < plan.sections.length; i++) startWriter(plan, i);
      const sections = await Promise.all(plan.sections.map((_, i) => writers.get(i)));
      const queryResults = await queries.results();
      const saved = await db.query(
        `UPDATE artifacts SET kind = $1, title = $2, subtitle = $3, sections = $4::jsonb, query_results = $5::jsonb, updated_at = NOW()
         WHERE id = $6 RETURNING ${ARTIFACT_COLUMNS}`,
        [plan.kind, plan.title, plan.subtitle, JSON.stringify(sections), JSON.stringify(queryResults), row.id]
      );
      return saved.rows[0];
    },
  };
}

/** What the browser is sent while a page is being written (never the owner or the link token). */
/**
 * Writes every section of a page that has no content yet, in parallel. Used
 * to finish a page whose writing was interrupted.
 */
async function resumeArtifact({ ctx, artifact, emit }) {
  const sections = (artifact.sections || []).map((s) => ({ ...s }));
  const missing = sections.map((s, i) => (s.code ? -1 : i)).filter((i) => i >= 0);
  if (missing.length === 0) return artifact;
  for (const i of missing) sections[i] = { ...sections[i], status: 'pending', error: undefined };
  emit({ type: 'artifact_sections', artifactId: artifact.id, sections, keep: true });
  const plan = { kind: artifact.kind, title: artifact.title, subtitle: artifact.subtitle, sections };
  const queries = createQueryRunner({ csvSources: ctx.csvSources, emit, artifactId: artifact.id, tablesText: ctx.tablesText, dashboard: artifact.kind === 'dashboard' });
  const written = await Promise.all(missing.map((index) => writeSection({ ctx, plan, index, artifactId: artifact.id, queries, emit })));
  missing.forEach((index, n) => {
    sections[index] = { ...sections[index], ...written[n] };
  });
  const fresh = await queries.results();
  const saved = await db.query(
    `UPDATE artifacts SET sections = $1::jsonb, query_results = COALESCE(query_results, '{}'::jsonb) || $2::jsonb, updated_at = NOW()
     WHERE id = $3 AND user_id = $4 RETURNING ${ARTIFACT_COLUMNS}`,
    [JSON.stringify(sections), JSON.stringify(fresh), artifact.id, ctx.userId]
  );
  return saved.rows[0];
}

function publicShape(row) {
  const { user_id: _userId, share_token: token, ...rest } = row;
  return { ...rest, shared: Boolean(token), share_url: null };
}

/**
 * Rewrites one section from an instruction, or writes a new one after
 * `afterId`. Everything else on the page is left exactly as it is.
 */
async function reviseArtifact({ ctx, artifact, sectionId, afterId, instruction, pointed, emit }) {
  const sections = [...(artifact.sections || [])];
  const ask = String(instruction || '').trim().slice(0, 2000);
  if (!ask) throw new Error('Say what to change');

  let index;
  let userTurn;
  let editing = false;
  if (sectionId) {
    index = sections.findIndex((s) => s.id === sectionId);
    if (index < 0) throw new Error('Section not found');
    editing = true;
    userTurn = `This is section ${index + 1}, "${sections[index].heading}", as it is now:\n<openui>\n${sections[index].code}\n</openui>\n\nChange requested: ${ask}${
      pointed ? `\nThe person pointed at this part of the section when asking: "${String(pointed).replace(/\s+/g, ' ').slice(0, 300)}"` : ''
    }\n\nReturn the whole section again with the change made. Keep everything the request does not touch exactly as it is.`;
  } else {
    if (sections.length >= MAX_SECTIONS + 6) throw new Error('This page has the maximum number of sections');
    const at = afterId ? sections.findIndex((s) => s.id === afterId) : sections.length - 1;
    index = at + 1;
    const heading = ask.replace(/\s+/g, ' ').slice(0, 60);
    sections.splice(index, 0, { id: newSectionId(), heading, brief: ask, code: '', status: 'pending' });
    userTurn = `Write a new section for this page, placed at position ${index + 1}. What it should be: ${ask}\n\nGive it a short heading of its own.`;
    emit({ type: 'artifact_sections', artifactId: artifact.id, sections });
  }

  const plan = { kind: artifact.kind, title: artifact.title, subtitle: artifact.subtitle, sections };
  const queries = createQueryRunner({ csvSources: ctx.csvSources, emit, artifactId: artifact.id, tablesText: ctx.tablesText, dashboard: artifact.kind === 'dashboard' });
  const material = await retrieveMaterial({
    userId: ctx.userId,
    docSourceIds: ctx.docSourceIds,
    query: `${sections[index].heading}. ${ask}`,
  });
  const written = await writeSection({
    ctx,
    plan,
    index,
    artifactId: artifact.id,
    queries,
    emit,
    userTurn,
    editing,
    extraMaterial: material,
  });
  if (written.status === 'error') {
    // A failed edit leaves the page as it was.
    if (sectionId) throw new Error(written.error || 'The change could not be made');
    sections.splice(index, 1);
    throw new Error(written.error || 'The section could not be written');
  }
  sections[index] = { ...sections[index], ...written, heading: sectionId ? sections[index].heading : headingFromCode(written.code) || sections[index].heading };

  const fresh = await queries.results();
  const saved = await db.query(
    `UPDATE artifacts SET sections = $1::jsonb, query_results = query_results || $2::jsonb, updated_at = NOW()
     WHERE id = $3 AND user_id = $4 RETURNING ${ARTIFACT_COLUMNS}`,
    [JSON.stringify(sections), JSON.stringify(fresh), artifact.id, ctx.userId]
  );
  return saved.rows[0];
}

/** The first short text in a program, used to name a section the user added. */
function headingFromCode(code) {
  const m = String(code || '').match(/Txt\("([^"\n]{3,70})"/);
  return m ? m[1] : '';
}

/** Runs every query the page declares again, and stores the new rows. */
async function refreshArtifactData(artifact, csvSources) {
  const sqls = new Set();
  for (const s of artifact.sections || []) {
    for (const q of extractQueries(s.code || '')) {
      if (q.tool === 'query_csv_sql' && q.args && typeof q.args.sql === 'string' && q.args.sql.trim()) sqls.add(q.args.sql.trim());
    }
  }
  if (sqls.size === 0) return artifact.query_results || {};
  const out = { ...(artifact.query_results || {}) };
  await Promise.all(
    [...sqls].map(async (sql) => {
      try {
        const res = await querySessionCsvs(csvSources, sql, BOUND_MAX_ROWS);
        out[sql] = { rows: res.rows || [] };
      } catch (err) {
        // Keep the last good rows: a removed file must not blank the page.
        console.error('[artifact] refresh query failed:', err.message);
      }
    })
  );
  await db.query('UPDATE artifacts SET query_results = $1::jsonb WHERE id = $2', [JSON.stringify(out), artifact.id]);
  return out;
}

module.exports = {
  CREATE_ARTIFACT_TOOL,
  ARTIFACT_COLUMNS,
  startArtifact,
  reviseArtifact,
  resumeArtifact,
  refreshArtifactData,
  markWriting,
  settledSections,
};
