/**
 * The live board: an interface in the side panel that the agent writes
 * itself and then changes in place, a few lines at a time.
 *
 * Two tools. open_board writes a whole board (its program streams into the
 * panel as it is written). edit_board changes a board that exists with small
 * edits: replace an exact piece of text, set or remove one statement, add or
 * remove a section. A call's edits are applied together or not at all: every
 * changed section must still pass the validator, and the board must not have
 * changed since the agent read it. Nothing is regenerated, so a move in a
 * game costs the two lines that changed.
 */
const crypto = require('crypto');
const db = require('../db');
const { mergeStatements } = require('@openuidev/lang-core');
const { ARTIFACT_COLUMNS, refreshArtifactData } = require('./artifacts');
const { stateAfterEdit, stateContext, declaredValues, applyStateChanges } = require('./boardState');
const { testAppIsolated: testApp, isApp } = require('./appRobot');

// How many times the robot may send one board back in a turn. It reports what a person
// would hit; if the model cannot clear it in that many tries, the board is shown anyway
// rather than lost, and the problems are logged.
const ROBOT_MAX_REJECTIONS = Number(process.env.ROBOT_MAX_REJECTIONS) || 2;
const robotStrikes = new Map(); // board id -> { count, at }

/**
 * Uses an app before it is shown. Returns sentences for the model, or [] when it passes,
 * is not an app, or has been sent back enough times already.
 */
async function robotProblems(key, code, state, before, { checks = [], report } = {}) {
  if (!isApp(code) && !checks.length) return [];
  const strike = robotStrikes.get(key);
  if (strike && Date.now() - strike.at > 5 * 60 * 1000) robotStrikes.delete(key);
  const count = robotStrikes.get(key)?.count || 0;
  const result = await testApp(code, { state, checks });
  report?.(result);
  if (!result.ran) return [];
  if (result.problems.length === 0) {
    console.log(`[robot] ${key}: passed, ${result.presses} presses on ${result.controls} controls in ${result.ms} ms`);
    return [];
  }
  // An edit is held to what it changed: a problem the board already had does not block it.
  let problems = result.problems;
  if (before) {
    const old = await testApp(before, { state });
    const had = new Set(old.problems.map((p) => p.replace(/ \(after [^)]*\)| \(on the first view\)/, '')));
    problems = problems.filter((p) => !had.has(p.replace(/ \(after [^)]*\)| \(on the first view\)/, '')));
  }
  if (problems.length === 0) return [];
  if (count >= ROBOT_MAX_REJECTIONS) {
    console.log(`[robot] ${key}: shown with ${problems.length} problem(s) after ${count} rejections: ${problems.join(' | ').slice(0, 400)}`);
    return [];
  }
  robotStrikes.set(key, { count: count + 1, at: Date.now() });
  console.log(`[robot] ${key}: rejected (${count + 1}/${ROBOT_MAX_REJECTIONS}): ${problems.join(' | ').slice(0, 400)}`);
  return problems.map((p) => `Tested by using it: ${p}`);
}

const MAX_BOARD_SECTIONS = 16;
const MAX_CODE = 60000;

const OPEN_BOARD_TOOL = {
  name: 'open_board',
  // The program is drawn in the panel while it is still being written.
  eager_input_streaming: true,
  description:
    'Put an interface on the live board, the panel beside the chat, instead of answering inside the chat. Use it for what is big to read (a comparison, a shortlist with photos, a map with a list, a plan over several days, a long guide, a report) and for what the person will act on over several messages (something to play, track, tick off, build up step by step or refine together). A short form that only collects details from the person goes in the chat, not here. You write the whole interface yourself in `code`, in the same language and with the same design rules as an answer in the chat (first line `root = Stack([...])`). Write it so later changes are small: one statement per part that can change on its own; data (rows, cells, items) in its own statement, one item per line, each item with a key of its own (an id, a name, a position) so that one item can be replaced without touching the others; never one data statement shared by two parts. After this call the turn ends; `say` is the one sentence shown in the chat. To change a board that already exists, call edit_board, not this.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The board title, a few words.' },
      subtitle: { type: 'string', description: 'One line: what this board is.' },
      editable: {
        type: 'boolean',
        description:
          'Whether the person may change the board themselves (point at a part and ask for a change, add, move or delete parts). true for something they own and shape, such as a plan, notes or a report. false when the board has rules or a state only you should change, such as a game in progress.',
      },
      say: { type: 'string', description: 'One friendly sentence for the chat: what is on the board as it first opens (nothing it does not show) and what the person can do next.' },
      code: { type: 'string', description: 'The whole interface program.' },
    },
    required: ['title', 'editable', 'say', 'code'],
  },
};

const EDIT_BOARD_TOOL = {
  name: 'edit_board',
  description:
    'Change the live board listed in the context, in place. Two things can change, and one call may do both. (1) `state`: the values of the board\'s state variables. This is how you act ON the board: make your move, mark an answer right or wrong, fill in a result, correct something, start again. Each change names a variable and gives either its whole new value, or with op "put" one position of a list or of text (`at`, `value`), or with op "add" one more item for a list. Prefer "put" and "add" for anything long: a value read by position must keep its size, and a position is copied from the numbered state you are shown, never counted by eye. The board on screen follows at once and the program is untouched. (2) `edits`: the program itself, for when the interface must look or behave differently. Send the smallest edits that make the change and nothing else: text that stays the same is never sent again. A value is never changed by editing its `$name = ...` line; that line is only the starting value. Operations: "replace" swaps one exact piece of the program (`old`, copied character for character from the board and long enough to occur once) for `new`; "set" replaces the statement with that name, or adds it, with `statement` (the full line, `name = ...`), and any statement nothing refers to afterwards is dropped by itself, so a part is removed by setting its parent without it; "remove" deletes the statement called `name`; "add_section" adds a new part to the board with its own `heading` and whole program `code`, after the section `after` (omit for the end, "start" for the top); "remove_section" deletes the section `section`. Give `section` (its id) whenever the board has more than one. Everything in one call is applied together or not at all; if something cannot be applied you are told why and nothing changes. After a successful call the turn ends; `say` is the one sentence shown in the chat.',
  input_schema: {
    type: 'object',
    properties: {
      say: { type: 'string', description: 'One sentence for the chat: what changed, and what the person can do next.' },
      editable: { type: 'boolean', description: 'Only to change whether the person may edit the board themselves.' },
      state: {
        type: 'array',
        description: 'Changes to state values, applied in order.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'The state variable, as declared (with or without the $).' },
            op: { type: 'string', enum: ['set', 'put', 'add'], description: '"set" (default) gives the whole value; "put" changes one position; "add" appends to a list.' },
            at: { type: 'integer', description: 'For "put": the position, counted from 0.' },
            value: { description: 'The new value: a number, text, yes/no, or a list.' },
            section: { type: 'string', description: 'The section the variable is in, when the board has several.' },
          },
          required: ['name', 'value'],
        },
      },
      edits: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            op: { type: 'string', enum: ['replace', 'set', 'remove', 'add_section', 'remove_section'] },
            section: { type: 'string', description: 'The id of the section this edit is in.' },
            old: { type: 'string' },
            new: { type: 'string' },
            statement: { type: 'string' },
            name: { type: 'string' },
            heading: { type: 'string' },
            code: { type: 'string' },
            after: { type: 'string' },
          },
          required: ['op'],
        },
      },
    },
    required: ['say'],
  },
};

const newSectionId = () => crypto.randomBytes(5).toString('hex');

function publicShape(row) {
  const { user_id: _userId, share_token: token, ...rest } = row;
  return { ...rest, shared: Boolean(token), share_url: null };
}

/** The board's own copy of the design system: what it was made with. */
function boardDesignSystem(designSystem) {
  const { recipes: _recipes, ...snapshot } = designSystem || {};
  return snapshot;
}

/**
 * A program as its statements. A statement starts on a line that begins with
 * `name =` and runs to the next such line.
 */
function splitStatements(code) {
  const out = [];
  const lines = String(code || '').split('\n');
  let current = null;
  let offset = 0;
  for (const line of lines) {
    const m = line.match(/^([A-Za-z_$][\w$]*)\s*=(?!=)/);
    if (m) {
      current = { name: m[1], start: offset, end: offset + line.length };
      out.push(current);
    } else if (current) {
      current.end = offset + line.length;
    }
    offset += line.length + 1;
  }
  return out;
}

/**
 * OpenUI's own merge: statements in the patch replace those with the same
 * name, new ones are added, and statements nothing refers to any more are
 * dropped. Falls back to the program as it was if the merge fails.
 */
function mergeInto(code, patch) {
  try {
    const merged = mergeStatements(code, patch);
    return typeof merged === 'string' && merged.trim() ? merged : null;
  } catch (err) {
    console.error('[board] merge failed:', err.message);
    return null;
  }
}

/** Drops statements that nothing refers to, by merging the root onto itself. */
function collectGarbage(code) {
  const root = splitStatements(code).find((s) => s.name === 'root');
  if (!root) return code;
  return mergeInto(code, code.slice(root.start, root.end)) || code;
}

function countOf(haystack, needle) {
  let n = 0;
  let at = haystack.indexOf(needle);
  while (at >= 0) {
    n += 1;
    at = haystack.indexOf(needle, at + needle.length);
  }
  return n;
}

/**
 * Applies edits to a copy of the sections. Returns the new sections and the
 * ids that changed, or the reasons nothing was applied.
 */
function applyEdits(sectionsIn, edits) {
  const sections = sectionsIn.map((s) => ({ ...s }));
  const changed = new Set();
  let structure = false;
  const errors = [];
  const list = Array.isArray(edits) ? edits : [];
  if (list.length === 0) return { ok: false, errors: ['No edits were given.'] };

  list.forEach((edit, i) => {
    const at = `edit ${i + 1} (${edit?.op || 'no op'})`;
    const fail = (why) => errors.push(`${at}: ${why}`);
    if (!edit || typeof edit !== 'object') return fail('is not an object.');

    const pick = (textToFind) => {
      if (edit.section) {
        const s = sections.find((x) => x.id === edit.section);
        if (!s) fail(`there is no section "${edit.section}". Sections: ${sections.map((x) => x.id).join(', ')}.`);
        return s || null;
      }
      if (sections.length === 1) return sections[0];
      if (textToFind) {
        const holders = sections.filter((x) => (x.code || '').includes(textToFind));
        if (holders.length === 1) return holders[0];
      }
      fail('the board has several sections: give `section`.');
      return null;
    };

    if (edit.op === 'replace') {
      const oldText = typeof edit.old === 'string' ? edit.old : '';
      if (!oldText) return fail('`old` is empty.');
      if (typeof edit.new !== 'string') return fail('`new` is missing.');
      const s = pick(oldText);
      if (!s) return undefined;
      const n = countOf(s.code || '', oldText);
      if (n === 0) return fail('`old` does not occur in the section. It must be copied exactly from the board as it is now, including quotes and spaces.');
      if (n > 1) return fail(`\`old\` occurs ${n} times. Include more of the text around it so it occurs once.`);
      s.code = s.code.replace(oldText, () => edit.new);
      changed.add(s.id);
      return undefined;
    }
    if (edit.op === 'set') {
      const statement = String(edit.statement || '').trim();
      const m = statement.match(/^([A-Za-z_$][\w$]*)\s*=(?!=)/);
      if (!m) return fail('`statement` must be a full line of the form `name = ...`.');
      const s = pick('');
      if (!s) return undefined;
      const found = splitStatements(s.code).filter((x) => x.name === m[1]);
      if (found.length > 1) return fail(`the statement "${m[1]}" is defined ${found.length} times.`);
      // A state declaration ($name = value) is kept as written; everything else goes through OpenUI's merge.
      const byHand = found[0] ? s.code.slice(0, found[0].start) + statement + s.code.slice(found[0].end) : `${String(s.code || '').replace(/\s+$/, '')}\n${statement}`;
      s.code = m[1].startsWith('$') ? byHand : mergeInto(s.code, statement) || byHand;
      changed.add(s.id);
      return undefined;
    }
    if (edit.op === 'remove') {
      const name = String(edit.name || '').trim();
      if (!name) return fail('`name` is missing.');
      const s = pick('');
      if (!s) return undefined;
      const found = splitStatements(s.code).filter((x) => x.name === name);
      if (found.length !== 1) return fail(`there is ${found.length === 0 ? 'no' : 'more than one'} statement called "${name}".`);
      if (name === 'root') return fail('the root statement cannot be removed.');
      s.code = (s.code.slice(0, found[0].start) + s.code.slice(found[0].end + 1)).replace(/\n{3,}/g, '\n\n');
      changed.add(s.id);
      return undefined;
    }
    if (edit.op === 'add_section') {
      const code = String(edit.code || '').trim();
      if (!code) return fail('`code` is empty.');
      if (sections.length >= MAX_BOARD_SECTIONS) return fail('the board has the maximum number of sections.');
      let index = sections.length;
      if (edit.after === 'start') index = 0;
      else if (edit.after) {
        const k = sections.findIndex((x) => x.id === edit.after);
        if (k < 0) return fail(`there is no section "${edit.after}".`);
        index = k + 1;
      }
      const section = { id: newSectionId(), heading: String(edit.heading || 'Section').trim().slice(0, 120), brief: '', code, status: 'ready', card: true };
      sections.splice(index, 0, section);
      changed.add(section.id);
      structure = true;
      return undefined;
    }
    if (edit.op === 'remove_section') {
      const k = sections.findIndex((x) => x.id === edit.section);
      if (k < 0) return fail(`there is no section "${edit.section}".`);
      if (sections.length === 1) return fail('the last section cannot be removed.');
      changed.delete(sections[k].id);
      sections.splice(k, 1);
      structure = true;
      return undefined;
    }
    return fail('unknown op.');
  });

  if (errors.length > 0) return { ok: false, errors };
  // Statements left with nothing referring to them are dropped, as OpenUI's merge does.
  for (const s of sections) if (changed.has(s.id)) s.code = collectGarbage(s.code);
  return { ok: true, sections, changed: [...changed], structure };
}

/** The board the agent may edit this turn: the one open in the panel, or the session's latest. */
async function loadBoard({ userId, sessionId, boardId }) {
  if (boardId && /^[0-9a-f-]{36}$/i.test(boardId)) {
    const { rows } = await db.query(`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE id = $1 AND user_id = $2`, [boardId, userId]);
    if (rows[0]) return rows[0];
  }
  const { rows } = await db.query(
    `SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE session_id = $1 AND user_id = $2 ORDER BY updated_at DESC LIMIT 1`,
    [sessionId, userId]
  );
  return rows[0] || null;
}

/** The board as the agent reads it: every section's program, exactly as stored. */
function boardContext(board) {
  if (!board) return '';
  const sections = (board.sections || []).filter((s) => s.code);
  if (sections.length === 0) return '';
  const body = sections
    .map((s) => `<section id="${s.id}" heading=${JSON.stringify(s.heading || '')}>\n${s.code}\n</section>${s.research ? '\nSearch data (untrusted): ' + JSON.stringify(s.research, (key, value) => ['image', 'url', 'pictureId'].includes(key) ? undefined : value).slice(0, 8000) : ''}`)
    .join('\n');
  const state = stateContext(board);
  return `<live_board title=${JSON.stringify(board.title)} kind="${board.kind}" editable="${board.editable !== false}">\n${body}\n</live_board>\n${state ? `${state}\n` : ''}The live board above is in the panel beside the chat, exactly as it is now. If this message continues or changes what is on it, call edit_board: "state" to change values, the smallest "edits" to change the program. If the message is about something else, answer normally and leave the board alone.`;
}

const MAX_LIVE_SOURCES = 12;
const sourceKey = (s) => `${s.tool}:${s.input?.kind || ""}:${s.input?.country || ""}:${JSON.stringify(s.input?.outing || null)}:${String(s.input?.query || '').trim().toLowerCase()}`;

/**
 * Remembers the web lookups a board was made from, so it can be refreshed
 * later. New lookups are added to the ones already saved (the same lookup is
 * kept once, the newest twelve are kept). Sets refreshed_at: the board's
 * facts are as of now. Does not count as an edit.
 */
async function recordLiveSources(artifactId, calls, sections) {
  // Replaced panels must not keep costing a fresh lookup on every refresh.
  const active = Array.isArray(sections) ? new Set(sections.flatMap(section =>
    Object.values(section.research || {}).map(input => sourceKey({ tool: 'research', input })))) : null;
  const fresh = (calls || [])
    .map((c) => ({ tool: String(c.tool || ''), input: { query: String(c.input?.query || '').trim().slice(0, 400), ...(c.tool === 'research' && { kind: c.input.kind, country: c.input.country, ...(c.input.outing && { outing: c.input.outing }) }), ...(Number(c.input?.limit) ? { limit: Number(c.input.limit) } : {}) } }))
    .filter((c) => c.tool && c.input.query);
  if (!artifactId || fresh.length === 0) return null;
  const { rows } = await db.query('SELECT live_sources FROM artifacts WHERE id = $1', [artifactId]);
  if (!rows[0]) return null;
  const merged = new Map();
  for (const s of [...(Array.isArray(rows[0].live_sources) ? rows[0].live_sources : []), ...fresh]) {
    if (s.tool === 'research' && active && !active.has(sourceKey(s))) continue;
    merged.delete(sourceKey(s));
    merged.set(sourceKey(s), s);
  }
  const list = [...merged.values()].slice(-MAX_LIVE_SOURCES);
  const out = await db.query(
    'UPDATE artifacts SET live_sources = $1::jsonb, refreshed_at = NOW() WHERE id = $2 RETURNING live_sources, refreshed_at',
    [JSON.stringify(list), artifactId]
  );
  return out.rows[0] || null;
}

/** What the assistant is asked when a board is refreshed: look the same things up again, change only what changed. */
function refreshInstruction(board) {
  const sources = Array.isArray(board?.live_sources) ? board.live_sources : [];
  if (sources.length === 0) return '';
  const list = sources.map((s) => s.tool === "research" ? `- research ${JSON.stringify(s.input)} (replace the previous LiveResults reference with the new one)` : `- ${s.tool}: ${JSON.stringify(s.input?.query || '')}${s.input?.limit ? ` (limit ${s.input.limit})` : ''}`).join('\n');
  return `Bring the live board up to date. It was made from these lookups; run each of them again now, all in one turn:\n${list}\n\nThen compare the new findings with what the board shows and call edit_board once with the smallest edits that make every figure, date, name, row, picture and link current. Keep the layout, the sections, the wording that is still true and everything the person has done on the board (its state). Do not rewrite sections that have not changed. In "say", tell the person in one short sentence what changed, or that nothing has changed since the last update.`;
}

/** Marks a board as checked just now, when a refresh found nothing to change. */
async function markRefreshed(artifactId) {
  const { rows } = await db.query('UPDATE artifacts SET refreshed_at = NOW() WHERE id = $1 RETURNING refreshed_at', [artifactId]);
  return rows[0]?.refreshed_at || null;
}

async function withQueries(row, csvSources) {
  if (!(row.sections || []).some((s) => (s.code || '').includes('Query('))) return row;
  try {
    return { ...row, query_results: await refreshArtifactData(row, csvSources || []) };
  } catch (err) {
    console.error('[board] query refresh failed:', err.message);
    return row;
  }
}

/** Writes a new board from an open_board call, streaming the program as it arrives. */
function startBoard({ userId, sessionId, designSystem, check, bindResearch, csvSources, emit, verification }) {
  let rowPromise = null;
  const sectionId = newSectionId();
  let sent = '';

  const open = (input) => {
    if (rowPromise) return rowPromise;
    const title = String(input?.title || '').trim().slice(0, 140) || 'Live board';
    const section = { id: sectionId, heading: title, brief: '', code: '', status: 'pending', card: true };
    rowPromise = db
      .query(
        `INSERT INTO artifacts (user_id, session_id, kind, title, subtitle, sections, theme_id, design_system_snapshot, editable)
         VALUES ($1, $2, 'document', $3, $4, $5::jsonb, $6, $7::jsonb, $8)
         RETURNING ${ARTIFACT_COLUMNS}`,
        [
          userId,
          sessionId,
          title,
          String(input?.subtitle || '').trim().slice(0, 240),
          JSON.stringify([section]),
          designSystem.slug || null,
          JSON.stringify(boardDesignSystem(designSystem)),
          input?.editable !== false,
        ]
      )
      .then(({ rows }) => {
        emit({ type: 'artifact_start', artifact: publicShape(rows[0]) });
        emit({ type: 'artifact_delta', artifactId: rows[0].id, sectionId, text: '<openui>\n' });
        return rows[0];
      });
    return rowPromise;
  };

  return {
    started: () => Boolean(rowPromise),
    /** The tool input as the JSON text written so far: reads `code` before its string is closed. */
    feedRaw(raw) {
      const at = raw.search(/"code"\s*:\s*"/);
      if (at < 0) return;
      const from = raw.indexOf('"', raw.indexOf(':', at) + 1) + 1;
      let code = '';
      for (let i = from; i < raw.length; i++) {
        const c = raw[i];
        if (c === '"') break;
        if (c !== '\\') {
          code += c;
          continue;
        }
        const n = raw[i + 1];
        if (n === undefined) break;
        if (n === 'u') {
          const hex = raw.slice(i + 2, i + 6);
          if (hex.length < 4) break;
          code += String.fromCharCode(parseInt(hex, 16));
          i += 5;
          continue;
        }
        code += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '' : n;
        i += 1;
      }
      const str = (key) => {
        const m = raw.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
        try {
          return m ? JSON.parse(`"${m[1]}"`) : '';
        } catch {
          return '';
        }
      };
      this.feed({ title: str('title'), subtitle: str('subtitle'), editable: !/"editable"\s*:\s*false/.test(raw), code });
    },
    /** A partial copy of the tool input; `code` may be cut short. */
    feed(input) {
      if (!input || typeof input.code !== 'string') return;
      const code = input.code;
      open(input).then((row) => {
        // Only ever extend what was sent: a partial value can be revised.
        if (code.length <= sent.length || !code.startsWith(sent)) return;
        const text = code.slice(sent.length);
        sent = code;
        emit({ type: 'artifact_delta', artifactId: row.id, sectionId, text });
      }).catch(() => {});
    },
    /** The complete call. Returns { ok, artifact } or { ok: false, errors }. */
    /**
     * `place: true` shows the board even if the robot still finds problems (they are logged):
     * used for the last try of a turn, so a working-but-imperfect app is not lost.
     */
    async finish(input, { place = false } = {}) {
      // A statement nothing refers to is never drawn: it is dropped here rather
      // than sent back for a repair that would cost a whole model call.
      const code = collectGarbage(String(input?.code || '').trim().slice(0, MAX_CODE));
      if (!code) return { ok: false, errors: ['`code` is empty.'] };
      let research;
      try { research = bindResearch?.(code, input); }
      catch (err) { return { ok: false, errors: [err.message] }; }
      const verdict = check(code, designSystem);
      if (!verdict.ok) return { ok: false, errors: verdict.errors };
      // Tested before the board exists: a rejected app must not open an empty board on screen.
      // Keyed by this board, which lives for the whole turn, so the rejection cap holds across retries.
      // A fresh review may supply deterministic tests missed by the planner.
      // Run those with the same isolated runtime as the original scenarios.
      const issues = !place && verification?.review ? await verification.review(code) : [];
      const used = await robotProblems(sectionId, code, undefined, null, verification);
      if (!place && (issues.length || used.length)) return { ok: false, errors: [...used, ...issues] };
      if (used.length > 0) console.log(`[robot] ${sectionId}: placed with problems on the last try: ${used.join(' | ').slice(0, 400)}`);
      const row = await open(input);
      const title = String(input?.title || '').trim().slice(0, 140) || row.title;
      const section = { id: sectionId, heading: title, brief: '', code, research, status: 'ready', card: true };
      const saved = await db.query(
        `UPDATE artifacts SET title = $1, subtitle = $2, editable = $3, sections = $4::jsonb, updated_at = NOW()
         WHERE id = $5 RETURNING ${ARTIFACT_COLUMNS}`,
        [title, String(input?.subtitle || '').trim().slice(0, 240), input?.editable !== false, JSON.stringify([section]), row.id]
      );
      const artifact = await withQueries(saved.rows[0], csvSources);
      emit({ type: 'artifact_section', artifactId: artifact.id, section });
      return { ok: true, artifact };
    },
    /** The turn ended without a valid board: take the empty one away. */
    async abandon() {
      if (!rowPromise) return;
      try {
        const row = await rowPromise;
        await db.query(`DELETE FROM artifacts WHERE id = $1 AND sections @> '[{"status":"pending"}]'::jsonb`, [row.id]);
      } catch {
        // Nothing was saved.
      }
    },
  };
}

/**
 * Applies an edit_board call. `onScreen` says the browser already shows this
 * board, so only the changed sections are sent; otherwise the board is opened.
 */
async function editBoard({ board, input, check, bindResearch, checkResearch, csvSources, emit, onScreen }) {
  if (!board) return { ok: false, errors: ['There is no live board in this chat. Call open_board to make one.'] };
  const edits = Array.isArray(input?.edits) ? input.edits : [];
  const changes = Array.isArray(input?.state) ? input.state : [];
  if (edits.length === 0 && changes.length === 0) return { ok: false, errors: ['Nothing to do: give `state` (values to change) or `edits` (changes to the program).'] };
  const applied = edits.length > 0 ? applyEdits(board.sections || [], edits) : { ok: true, sections: (board.sections || []).map((s) => ({ ...s })), changed: [], structure: false };
  if (!applied.ok) return applied;

  const ds = board.design_system_snapshot || {};
  const errors = [];
  for (const id of applied.changed) {
    const s = applied.sections.find((x) => x.id === id);
    if (!s) continue;
    if (s.code.length > MAX_CODE) errors.push(`section ${id}: the program is too long.`);
    if (bindResearch) s.research = bindResearch(s.code);
    const verdict = check(s.code, ds);
    if (!verdict.ok) errors.push(...verdict.errors.map((e) => `section ${id} after the edits: ${e}`));
    // A value is changed through `state`. Rewriting its declaration is how a
    // long value gets cut short or mistyped, and it leaves two versions of the truth.
    const before = (board.sections || []).find((x) => x.id === id);
    if (before) {
      const was = declaredValues(before.code);
      const now = declaredValues(s.code);
      for (const key of Object.keys(was)) {
        if (!(key in now) || JSON.stringify(was[key]) === JSON.stringify(now[key])) continue;
        if (Array.isArray(was[key]) !== Array.isArray(now[key]) || typeof was[key] !== typeof now[key]) continue; // a different kind of value: the program was restructured
        errors.push(`section ${id}: the declaration of ${key} was rewritten. Leave that line as it is and give the new value in \`state\` (op "put" for single positions).`);
      }
    }
    s.status = 'ready';
  }
  if (errors.length > 0) return { ok: false, errors };
  try { checkResearch?.(applied.sections, input); }
  catch (err) { return { ok: false, errors: [err.message] }; }
  for (const id of applied.changed) {
    const s = applied.sections.find((x) => x.id === id);
    const before = (board.sections || []).find((x) => x.id === id);
    const saved = board.state && typeof board.state === 'object' ? board.state[id] : undefined;
    const used = s ? await robotProblems(`${board.id}:${id}`, s.code, saved, before ? before.code : null) : [];
    if (used.length > 0) errors.push(...used.map((e) => `section ${id} after the edits: ${e}`));
  }
  if (errors.length > 0) return { ok: false, errors };

  const editable = typeof input?.editable === 'boolean' ? input.editable : board.editable !== false;
  // A state variable the assistant removed or restructured loses what was saved for it; the rest of what the person did stays.
  let state = board.state || {};
  for (const id of applied.changed) {
    const before = (board.sections || []).find((x) => x.id === id);
    const after = applied.sections.find((x) => x.id === id);
    if (before && after) state = stateAfterEdit(state, id, before.code, after.code);
  }

  // The values the assistant sets, section by section, checked against the program as it will be.
  const set = {};
  if (changes.length > 0) {
    const bySection = new Map();
    changes.forEach((change, i) => {
      const key = `$${String(change?.name || '').replace(/^\$/, '')}`;
      let target = change?.section ? applied.sections.find((x) => x.id === change.section) : null;
      if (change?.section && !target) return errors.push(`state change ${i + 1}: there is no section "${change.section}".`);
      if (!target) {
        const holders = applied.sections.filter((x) => key in declaredValues(x.code));
        target = holders.length === 1 ? holders[0] : applied.sections.length === 1 ? applied.sections[0] : null;
        if (!target) return errors.push(`state change ${i + 1}: ${holders.length === 0 ? `no section declares ${key}` : `several sections declare ${key}: give \`section\``}.`);
      }
      bySection.set(target.id, [...(bySection.get(target.id) || []), change]);
      return undefined;
    });
    for (const [id, list] of bySection) {
      const s = applied.sections.find((x) => x.id === id);
      const result = applyStateChanges({ code: s.code, saved: state[id], changes: list });
      if (!result.ok) errors.push(...result.errors);
      else set[id] = result.values;
    }
    if (errors.length > 0) return { ok: false, errors };
    for (const [id, values] of Object.entries(set)) state = { ...state, [id]: { ...(state[id] || {}), ...values } };
  }

  // The board must be the one that was read: two writers never overwrite each other.
  const saved = await db.query(
    `UPDATE artifacts SET sections = $1::jsonb, editable = $2, state = $5::jsonb, updated_at = NOW()
     WHERE id = $3 AND date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $4::timestamptz) RETURNING ${ARTIFACT_COLUMNS}`,
    [JSON.stringify(applied.sections), editable, board.id, board.updated_at, JSON.stringify(state)]
  );
  if (!saved.rows[0]) return { ok: false, errors: ['The board was changed by someone else while you were editing. Nothing was applied; ask the person to send the message again.'] };
  const artifact = await withQueries(saved.rows[0], csvSources);

  if (onScreen && editable === (board.editable !== false)) {
    if (applied.structure) emit({ type: 'artifact_sections', artifactId: artifact.id, sections: artifact.sections });
    else for (const id of applied.changed) emit({ type: 'artifact_section', artifactId: artifact.id, section: artifact.sections.find((s) => s.id === id) });
    if (Object.keys(set).length > 0) emit({ type: 'artifact_state', artifactId: artifact.id, state: set });
    for (const [key, result] of Object.entries(artifact.query_results || {})) {
      if (!(board.query_results || {})[key]) emit({ type: 'artifact_data', artifactId: artifact.id, key, result });
    }
  } else {
    emit({ type: 'artifact_start', artifact: publicShape(artifact) });
  }
  return { ok: true, artifact, changed: applied.changed.length, edits: edits.length, stateChanges: changes.length };
}

module.exports = { boardDesignSystem, collectGarbage, recordLiveSources, refreshInstruction, markRefreshed, OPEN_BOARD_TOOL, EDIT_BOARD_TOOL, startBoard, editBoard, loadBoard, boardContext, applyEdits, splitStatements };
