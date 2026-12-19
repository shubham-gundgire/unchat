/**
 * The state of a live board: what the person has done on it.
 *
 * A board's program declares state variables ($score, $amount, $moves) and
 * the browser changes them as the person works. Two things need that state on
 * the server:
 *
 *   1. The board must be as the person left it when it is opened again.
 *   2. The assistant must see it. Someone who has entered three chess moves
 *      and then types "is that right?" has told the assistant nothing unless
 *      the moves travel with the message.
 *
 * State is kept per section, as plain values: {sectionId: {"$name": value}}.
 * Saving it never touches updated_at, because that column is what board edits
 * use to detect a second writer; a person dragging a slider must not make the
 * assistant's edit fail.
 */
const db = require('../db');

const MAX_KEYS = 80;
// A text value (a note, a continuation token) and a list or record (search results, a board):
// cut or refused past these sizes, and one section's state never holds more than MAX_SECTION.
const MAX_STRING = 32000;
const MAX_DATA = 64000;
const MAX_SECTION = 256000;
const MAX_CONTEXT = 6000;
const KEY_RE = /^\$[A-Za-z_]\w{0,63}$/;
const SECTION_RE = /^[0-9a-f]{6,32}$/i;

/** One section's state as sent by a browser, reduced to named plain values. */
function cleanSectionState(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  let room = MAX_SECTION;
  for (const [key, held] of Object.entries(raw)) {
    if (!KEY_RE.test(key)) continue;
    // The renderer wraps a control's value as {value, componentType}.
    const v = held && typeof held === 'object' && !Array.isArray(held) && 'value' in held ? held.value : held;
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'string') {
      if (v.length > room) continue;
      out[key] = v.slice(0, MAX_STRING);
      room -= out[key].length;
    } else if (v && typeof v === 'object') {
      // A list or a record (a board, a hand, a set of answers): kept when it is plain data of a sane size.
      let json;
      try {
        json = JSON.stringify(v);
      } catch {
        continue;
      }
      if (!json || json.length > MAX_DATA || json.length > room) continue;
      out[key] = JSON.parse(json);
      room -= json.length;
    } else continue;
    if (++n >= MAX_KEYS) break;
  }
  return out;
}

/** A whole board's state as sent by a browser: {sectionId: {...}}. */
function cleanBoardState(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [sectionId, state] of Object.entries(raw).slice(0, 32)) {
    if (SECTION_RE.test(sectionId)) out[sectionId] = cleanSectionState(state);
  }
  return out;
}

/**
 * Saves the state of the sections given, leaving other sections' state as it
 * is. Only sections the board really has are kept. Returns the merged state,
 * or null when the board is not this person's.
 */
async function saveBoardState({ artifactId, userId, state }) {
  const incoming = cleanBoardState(state);
  if (Object.keys(incoming).length === 0) return null;
  const { rows } = await db.query(
    `UPDATE artifacts a
        SET state = (
          SELECT COALESCE(jsonb_object_agg(k, v), '{}'::jsonb)
            FROM jsonb_each(COALESCE(a.state, '{}'::jsonb) || $3::jsonb) AS e(k, v)
           WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(a.sections) AS s WHERE s->>'id' = e.k)
        )
      WHERE a.id = $1 AND a.user_id = $2
      RETURNING a.state`,
    [artifactId, userId, JSON.stringify(incoming)]
  );
  return rows[0] ? rows[0].state : null;
}

/** The state declarations of a program: {"$name": "the text after ="}. */
function declarations(code) {
  const out = {};
  for (const m of String(code || '').matchAll(/^(\$[A-Za-z_]\w*)[ \t]*=(?!=)[ \t]*(.+)$/gm)) out[m[1]] = m[2].trim();
  return out;
}

/** The statements that define the control with this name, as one string. */
function controlLines(code, name) {
  const quoted = JSON.stringify(name);
  return String(code || '')
    .split('\n')
    .filter((line) => line.includes(quoted))
    .map((line) => line.trim())
    .join('\n');
}

/**
 * After the assistant edits a section: a state variable whose declaration it
 * changed or removed takes the assistant's value, so what was saved for it is
 * dropped. Everything else the person did is kept.
 */
function stateAfterEdit(state, sectionId, before, after) {
  const saved = state && state[sectionId];
  if (!saved) return state || {};
  const was = declarations(before);
  const now = declarations(after);
  const kept = {};
  for (const [key, value] of Object.entries(saved)) {
    const declaredBefore = key in was;
    if (declaredBefore && (!(key in now) || now[key] !== was[key])) continue;
    // A control the assistant rewrote (a new chess position, a new set of
    // choices) starts again: what the person did belonged to the old one.
    const control = key.slice(1).replace(/_fen$/, '');
    if (controlLines(before, control) !== controlLines(after, control)) continue;
    kept[key] = value;
  }
  return { ...state, [sectionId]: kept };
}

/** The starting values a program declares, for the variables written as plain data: {"$name": value}. */
/**
 * A literal as OpenUI Lang writes it, read as data: record keys may be bare
 * words ({id: "a", done: false}). Returns undefined for anything that is not
 * plain data (a reference, a function, an expression).
 */
function readLiteral(raw) {
  const text = String(raw);
  let out = '';
  let i = 0;
  let last = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      last = '"';
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /\w/.test(text[j])) j += 1;
      const word = text.slice(i, j);
      let k = j;
      while (k < text.length && /\s/.test(text[k])) k += 1;
      // A bare word right after { or , and before : is a key.
      if (text[k] === ':' && (last === '{' || last === ',')) out += JSON.stringify(word);
      else out += word;
      last = 'w';
      i = j;
      continue;
    }
    if (!/\s/.test(ch)) last = ch;
    out += ch;
    i += 1;
  }
  try {
    return JSON.parse(out);
  } catch {
    return undefined;
  }
}

function declaredValues(code) {
  const out = {};
  for (const [key, raw] of Object.entries(declarations(code))) {
    const value = readLiteral(raw);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

const kindOf = (v) => (Array.isArray(v) ? 'list' : v === null || v === undefined ? 'nothing' : typeof v === 'object' ? 'record' : typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'yes/no' : 'other');
const sizeOf = (v) => (typeof v === 'string' ? Array.from(v).length : Array.isArray(v) ? v.length : 0);
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether the program reads this variable one position at a time (a board, a row of cells). */
function readByPosition(code, key) {
  return new RegExp(`@(?:At|Put)\\(\\s*${escapeRe(key)}\\s*,`).test(String(code || ''));
}

/**
 * The size a positional variable must keep: the program draws exactly that
 * many cells from it (`@Range(64)` over a 64-character board). Null when the
 * program does not fix it.
 */
function fixedSize(code, key, declared) {
  if (!readByPosition(code, key)) return null;
  const n = sizeOf(declared);
  if (n === 0) return null;
  return new RegExp(`@Range\\(\\s*${n}\\s*[,)]`).test(String(code || '')) ? n : null;
}

/**
 * The assistant changing state values: its move, a result, a correction.
 * `changes` are applied in order to the values as they are now (what is
 * saved, else what the program declares). Nothing is applied unless all are
 * valid. Returns {ok, values} with the variables that changed, or {ok:false, errors}.
 *
 *   {name, value}                 the whole value
 *   {name, op: "put", at, value}  one position of a list or of text
 *   {name, op: "add", value}      one more item at the end of a list
 */
function applyStateChanges({ code, saved, changes }) {
  const declared = declaredValues(code);
  const names = Object.keys(declared);
  const values = {};
  const errors = [];
  const current = (key) => (key in values ? values[key] : saved && key in saved ? saved[key] : declared[key]);
  (Array.isArray(changes) ? changes : []).forEach((change, i) => {
    const op = change && change.op ? String(change.op) : 'set';
    const at = `state change ${i + 1} (${op})`;
    const fail = (why) => errors.push(`${at}: ${why}`);
    if (!change || typeof change !== 'object') return fail('is not an object.');
    const key = `$${String(change.name || '').replace(/^\$/, '')}`;
    if (!(key in declared)) return fail(`there is no state variable ${key} declared as plain data. Declared: ${names.join(', ') || 'none'}.`);
    const now = current(key);
    const want = kindOf(declared[key]);
    if (op === 'set') {
      if (kindOf(change.value) !== want) return fail(`${key} is ${want}; the value given is ${kindOf(change.value)}.`);
      values[key] = change.value;
      return undefined;
    }
    if (op === 'put') {
      const index = Number(change.at);
      const size = sizeOf(now);
      if (typeof now !== 'string' && !Array.isArray(now)) return fail(`${key} is ${kindOf(now)}, which has no positions.`);
      if (!Number.isInteger(index) || index < 0 || index >= size) return fail(`\`at\` must be a position from 0 to ${size - 1}.`);
      if (typeof now === 'string') {
        const ch = typeof change.value === 'string' ? Array.from(change.value) : [];
        if (ch.length !== 1) return fail(`${key} is text with one character per position: \`value\` must be exactly one character.`);
        const chars = Array.from(now);
        chars[index] = ch[0];
        values[key] = chars.join('');
      } else {
        const copy = [...now];
        copy[index] = change.value;
        values[key] = copy;
      }
      return undefined;
    }
    if (op === 'add') {
      if (!Array.isArray(now)) return fail(`${key} is ${kindOf(now)}, not a list.`);
      values[key] = [...now, change.value];
      return undefined;
    }
    return fail('unknown op. Use "set", "put" or "add".');
  });
  for (const [key, value] of Object.entries(values)) {
    const must = fixedSize(code, key, declared[key]);
    if (must !== null && sizeOf(value) !== must) {
      errors.push(`${key} must keep exactly ${must} positions (the board draws ${must} cells from it); the value given has ${sizeOf(value)}. Change single positions with op "put" instead of writing the whole value.`);
    }
    let json = '';
    try {
      json = JSON.stringify(value);
    } catch {
      json = '';
    }
    if (!json || json.length > (typeof value === 'string' ? MAX_STRING + 2 : MAX_DATA)) errors.push(`${key}: the value is too large.`);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, values };
}

/** One value as the assistant reads it; a positional one is written position by position. */
function valueText(code, key, value) {
  if (readByPosition(code, key) && (typeof value === 'string' || Array.isArray(value))) {
    const items = typeof value === 'string' ? Array.from(value) : value;
    if (items.length > 0 && items.length <= 400) {
      const cells = items.map((x, i) => `${i}:${typeof x === 'string' ? (x === '' ? '""' : x === ' ' ? '" "' : x) : JSON.stringify(x)}`).join(' ');
      return `${typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value)}\n  ${items.length} positions, as position:value → ${cells}`;
    }
  }
  if (typeof value === 'string') return JSON.stringify(value.length > 600 ? `${value.slice(0, 600)}…` : value);
  if (value && typeof value === 'object') return JSON.stringify(value).slice(0, 2400);
  return String(value);
}

/**
 * The state as the assistant reads it, beside the board's program: every
 * state variable with the value it has right now (what the person and the
 * assistant have done, else what the program declares).
 */
function stateContext(board) {
  const state = board && board.state && typeof board.state === 'object' ? board.state : {};
  const blocks = [];
  let room = MAX_CONTEXT;
  for (const s of (board && board.sections) || []) {
    const held = state[s.id] || {};
    const now = { ...declaredValues(s.code), ...held };
    const lines = [];
    for (const [key, value] of Object.entries(now)) {
      const line = `${key} = ${valueText(s.code, key, value)}`;
      if (line.length > room) break;
      room -= line.length;
      lines.push(line);
    }
    if (lines.length > 0) blocks.push(`<state section="${s.id}">\n${lines.join('\n')}\n</state>`);
  }
  if (blocks.length === 0) return '';
  return `${blocks.join('\n')}\nThe state above is the value of every state variable right now: what the person has entered and done on the board, and what you set before. It travels with every message, so it is their answer, their move, their settings. To change a value yourself (your move, a result, a correction, a fresh start) send it in \`state\` of edit_board; the program is not edited for that.`;
}

module.exports = {
  readLiteral, cleanBoardState, cleanSectionState, saveBoardState, stateAfterEdit, stateContext, declarations, declaredValues, applyStateChanges };
