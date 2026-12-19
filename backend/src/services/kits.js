/**
 * Component kits: how the agent has many components without paying for them
 * on every request.
 *
 * The component library ships kits (form controls, map, diagram, maths,
 * video, data grid ...). Their signatures are generated into
 * generated/openui-spec.json next to the core prompt. The standing prompt
 * never contains them. For each request:
 *
 *   1. selectKits() picks the kits the request is likely to need, from the
 *      words of the request and from the kits already used in this chat. It
 *      is a local match: no model call, no network, well under a millisecond.
 *   2. kitsBlock() writes an index of every kit (one line each) plus the full
 *      signatures of the picked ones. It goes after the cached prompt blocks,
 *      so the cache is untouched.
 *   3. If the pick missed, the model calls the load_kits tool and gets the
 *      signatures back. That costs one round trip and only happens on a miss.
 *
 * Adding a kit is a frontend change only (openui-kits.tsx) followed by
 * `npm run gen:openui`.
 */
const spec = require('../generated/openui-spec.json');

const KITS = Array.isArray(spec.kits) ? spec.kits : [];
const BY_ID = new Map(KITS.map((k) => [k.id, k]));
const COMPONENT_KIT = new Map();
for (const k of KITS) for (const c of k.components) COMPONENT_KIT.set(c.name, k.id);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MATCHERS = KITS.map((k) => ({
  id: k.id,
  res: (k.keywords || []).map((w) => new RegExp(`(^|[^a-z0-9])${escapeRe(w.toLowerCase())}(s|es|ing|ed)?($|[^a-z0-9])`, 'i')),
  // What a word list cannot cover (a number with a unit, an equation), written by the kit as patterns.
  patterns: (k.patterns || []).flatMap((p) => {
    try {
      return [new RegExp(p, 'i')];
    } catch {
      return [];
    }
  }),
}));

/**
 * @param {string} userMessage   the request
 * @param {Array}  history       earlier turns ({role, content, openui_code})
 * @param {number} max           most kits to load
 * @param {string} boardCode     the program of the live board open in this chat, if any
 * @returns {string[]} kit ids, best first, at most `max`
 */
function selectKits(userMessage, history = [], max = 4, boardCode = '') {
  const text = String(userMessage || '').toLowerCase();
  const score = new Map();
  for (const m of MATCHERS) {
    const hits = m.res.filter((re) => re.test(text)).length + m.patterns.filter((re) => re.test(text)).length;
    if (hits > 0) score.set(m.id, hits);
  }
  // A kit the conversation already uses stays loaded: "make the map bigger"
  // names no place, but the answer still needs the Map signature.
  for (const m of history.slice(-6)) {
    if (m.role !== 'assistant' || !m.openui_code) continue;
    for (const [name, id] of COMPONENT_KIT) {
      if (new RegExp(`\\b${name}\\(`).test(m.openui_code)) score.set(id, (score.get(id) || 0) + 2);
    }
  }
  // The same holds for the live board: a move on it, or a question typed into it, names no kit,
  // but the edit that answers it is written with the components the board is made of.
  if (boardCode) {
    for (const [name, id] of COMPONENT_KIT) {
      if (boardCode.includes(`${name}(`)) score.set(id, (score.get(id) || 0) + 3);
    }
  }
  return withRequired([...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id));
}

/** The kits with the ones each of them needs (a kit's `requires`), each once, in order. */
function withRequired(ids) {
  const out = [];
  const add = (id) => {
    if (out.includes(id) || !BY_ID.has(id)) return;
    out.push(id);
    for (const need of BY_ID.get(id).requires || []) add(need);
  };
  for (const id of ids) add(id);
  return out;
}

function kitSpec(id) {
  const k = BY_ID.get(id);
  if (!k) return null;
  return [
    `### Kit "${k.id}": ${k.title}`,
    ...k.components.map((c) => `${c.signature} — ${c.description}`),
    ...(k.notes || []).map((n) => `- ${n}`),
  ].join('\n');
}

function kitsBlock(selected) {
  if (KITS.length === 0) return '';
  const lines = [
    '## Component kits',
    'Beyond the shells and the canvas primitives there are kits of ready-made components. They are styled by the design system automatically (you pass no colours) and sit inside a canvas card like any other element. Use one whenever it does the job better than boxes and text: a place gets a Map, a process a Diagram, a formula a Formula, a shape a Figure, a function a Plot, a choice a Choice.',
    ...KITS.map((k) => `- ${k.id}: ${k.when} [${k.components.map((c) => c.name).join(', ')}]`),
  ];
  // Always in the library's order, so the same kits give the same text and the prompt cache is hit.
  const loaded = KITS.filter((k) => selected.includes(k.id)).map((k) => k.id);
  if (loaded.length > 0) {
    lines.push('', 'Loaded for this request (use these signatures exactly):', ...loaded.map(kitSpec).filter(Boolean));
  }
  const rest = KITS.filter((k) => !selected.includes(k.id));
  if (rest.length > 0) {
    lines.push(
      '',
      `Not loaded: ${rest.map((k) => k.id).join(', ')}. To use a component from one of these, first call the load_kits tool with its id; never guess a signature.`
    );
  }
  return lines.join('\n');
}

const LOAD_KITS_TOOL = {
  name: 'load_kits',
  description:
    'Get the exact signatures of the components in one or more kits that are listed under "Component kits" but not loaded for this request.',
  input_schema: {
    type: 'object',
    properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Kit ids, e.g. ["map"]' } },
    required: ['ids'],
  },
};

function loadKits(ids) {
  const found = withRequired(Array.isArray(ids) ? ids : []).map(kitSpec).filter(Boolean);
  return found.length > 0 ? found.join('\n\n') : `No such kit. Kits: ${KITS.map((k) => k.id).join(', ')}.`;
}

module.exports = { KITS, selectKits, kitsBlock, LOAD_KITS_TOOL, loadKits, withRequired };
