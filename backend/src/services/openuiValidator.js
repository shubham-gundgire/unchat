/**
 * Server-side validation of generated OpenUI programs.
 *
 * The renderer is permissive: a component with a missing required argument is
 * dropped silently, an unknown asset key renders nothing, and a wrong enum
 * falls back to a default. None of that raises an error in the browser, so the
 * user just sees a worse widget. This module catches those cases before the
 * answer is stored, and returns errors precise enough for one cheap repair
 * turn.
 *
 * It parses with the same schema the renderer uses
 * (`generated/openui-spec.json`, produced from the component library), then
 * adds checks the parser does not do: enum values, entity and asset keys
 * against the active design system, and array-shape rules.
 */
process.env.OPENUI_TELEMETRY_DISABLED = process.env.OPENUI_TELEMETRY_DISABLED || '1';

const { createParser } = require('@openuidev/lang-core');
const spec = require('../generated/openui-spec.json');
const { checkChess } = require('./chessCheck');

const parser = createParser(spec.schema, spec.root);
const defs = spec.schema.$defs || {};

// Props that name an entity, and props that name an asset, across the library.
const ENTITY_PROPS = new Set(['entity', 'home', 'away', 'club']);
const ASSET_PROPS = new Set([
  'logoKey',
  'bgImage',
  'compLogo',
  'homeLogo',
  'awayLogo',
  'teamLogo',
  'photo',
  'photoUrl',
  'src',
  'imageUrl',
]);
// Canvas primitives: props that hold a class string.
const CLASS_PROPS = new Set(['cls', 'fillCls', 'trackCls', 'tabCls', 'activeCls', 'idleCls', 'barCls']);
const LUCIDE = new Set(spec.lucideIcons || []);
const PALETTE =
  /^(bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|accent|caret|placeholder)-(white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})$/;
const LITERAL_COLOUR = /\[(?:[a-z-]+:)?(?:#|rgba?\(|hsla?\(|oklch\(|color-mix\()/i;
const DEFAULT_TEXT_SIZE = /^text-(xs|sm|base|lg|xl|[2-9]xl)$/;
const LITERAL_TEXT_SIZE = /^text-\[\d+(\.\d+)?(px|rem|em)\]$/;
const DEFAULT_WEIGHT = /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/;
const DEFAULT_FAMILY = /^font-(sans|serif|mono)$/;

/**
 * Checks one class string of a canvas primitive. The palette, the type scale,
 * the fonts and the weights must be the design system's tokens; layout
 * classes are free. Returns sentences the model can act on.
 */
function checkClasses(value, index) {
  const problems = [];
  const seen = new Set();
  const say = (msg) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      problems.push(msg);
    }
  };
  for (const full of String(value).split(/\s+/).filter(Boolean)) {
    // hover:bg-x, md:text-h3 -> the utility itself; bg-base-black/10 -> without the opacity
    const cls = full.split(':').pop().replace(/^-/, '');
    const bare = cls.includes('[') ? cls : cls.replace(/\/\d+$/, '');
    if (/^(fixed|sticky)$/.test(bare)) {
      say(`"${full}" is not allowed; position inside the card with relative and absolute.`);
      continue;
    }
    if (LITERAL_COLOUR.test(full)) {
      say(`"${full}" is a literal colour. Use a colour token class (for example bg-${index.sampleColour}).`);
      continue;
    }
    if (/url\(/i.test(full)) {
      const m = /url\(['"]?asset:([a-z0-9-]+)['"]?\)/i.exec(full);
      if (!m) say(`"${full}" loads an image that is not a design-system asset. Use bg-[url('asset:<key>')].`);
      else if (!index.assets.has(m[1])) say(`"${full}": "${m[1]}" is not an asset key of this design system.`);
      continue;
    }
    if (bare.includes('[')) {
      if (LITERAL_TEXT_SIZE.test(bare)) say(`"${full}" is a literal type size. Use a type size token (${index.sizeHint}).`);
      continue;
    }
    if (PALETTE.test(bare)) {
      const token = bare.slice(bare.indexOf('-') + 1);
      if (!index.colours.has(token)) say(`"${full}" is not a colour of this design system. Use a colour token class.`);
      continue;
    }
    if (DEFAULT_TEXT_SIZE.test(bare) && !index.sizes.has(bare.slice(5))) {
      say(`"${full}" is not a type size of this design system. Use one of: ${index.sizeHint}.`);
      continue;
    }
    if (DEFAULT_WEIGHT.test(bare) && !index.weights.has(bare.slice(5)) && !index.fonts.has(bare.slice(5))) {
      say(`"${full}" is not a weight of this design system. Use one of: ${[...index.weights].map((w) => `font-${w}`).join(', ')}.`);
      continue;
    }
    if (DEFAULT_FAMILY.test(bare) && !index.fonts.has(bare.slice(5))) {
      say(`"${full}" is not a font of this design system. Use one of: ${[...index.fonts].map((f) => `font-${f}`).join(', ')}.`);
    }
  }
  return problems;
}

// Components where `home` / `away` are entity keys (FixtureCard uses homeTeam/awayTeam names instead).
const MAX_ERRORS = 12;

function norm(v) {
  return String(v)
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Builds the lookup tables the renderer uses, so both agree on what resolves. */
function indexDesignSystem(ds) {
  const tokens = (ds && ds.tokens) || {};
  const assets = new Set([
    ...Object.keys(tokens.backgroundImages || {}),
    ...Object.keys(tokens.icons || {}),
  ]);
  const colours = new Set(Object.keys(tokens.colors || {}));
  const sizes = new Set(Object.keys(tokens.fontSize || {}));
  const weights = new Set(Object.keys(tokens.fontWeight || {}));
  const fonts = new Set(Object.keys(tokens.fonts || {}));
  const icons = new Set(Object.keys(tokens.icons || {}));
  const entities = new Map();
  for (const [key, entry] of Object.entries((ds && ds.teamColors) || {})) {
    if (!entry) continue;
    entities.set(norm(key), key);
    if (entry.name) entities.set(norm(entry.name), key);
    if (entry.short) entities.set(norm(entry.short), key);
    for (const alias of entry.aliases || []) entities.set(norm(alias), key);
  }
  const competitions = new Map();
  for (const [key, entry] of Object.entries((ds && ds.competitions) || {})) {
    if (!entry) continue;
    competitions.set(norm(key), key);
    if (entry.name) competitions.set(norm(entry.name), key);
    if (entry.short) competitions.set(norm(entry.short), key);
    for (const alias of entry.aliases || []) competitions.set(norm(alias), key);
  }
  const sizeNames = [...sizes];
  return {
    assets,
    entities,
    competitions,
    colours,
    sizes,
    weights,
    fonts,
    icons,
    sampleColour: colours.has('base-black') ? 'base-black' : [...colours][0] || 'token',
    sizeHint: sizeNames.length ? sizeNames.slice(0, 8).map((n) => `text-${n}`).join(', ') + (sizeNames.length > 8 ? ' ...' : '') : 'the listed type sizes',
  };
}

/**
 * Shell components take rows as plain objects ({home, away, entity,
 * competition, url ...}). The same key rules apply inside those rows.
 */
function checkRow(row, index, errors, at) {
  for (const [prop, value] of Object.entries(row)) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const v = value.trim();
    if (
      ENTITY_PROPS.has(prop) &&
      index.entities.size > 0 &&
      !index.entities.has(norm(v)) &&
      /^[a-z0-9]+([-_][a-z0-9]+)+$/.test(v)
    ) {
      errors.push(
        `${at}: ${prop}="${v}" looks like an entity key but is not in the design system's entity list. Use a listed key, or write the plain display name.`
      );
    }
    if (prop === 'competition' && index.competitions.size > 0 && !index.competitions.has(norm(v))) {
      errors.push(
        `${at}: competition="${v}" is not a listed competition. Use one of: ${[...new Set(index.competitions.values())].join(', ')}, or leave it out.`
      );
    }
    if ((prop === 'url' || prop === 'profileUrl' || prop === 'flag') && !/^https?:\/\//i.test(v)) {
      errors.push(`${at}: ${prop}="${v}" is not an http(s) link. Copy a real link from the data, or leave it out.`);
    }
  }
}

function isElement(v) {
  return v && typeof v === 'object' && v.type === 'element' && typeof v.typeName === 'string';
}

function enumOf(schemaProp) {
  if (!schemaProp) return null;
  if (Array.isArray(schemaProp.enum)) return schemaProp.enum;
  for (const key of ['anyOf', 'oneOf']) {
    if (Array.isArray(schemaProp[key])) {
      const values = [];
      for (const option of schemaProp[key]) {
        if (Array.isArray(option.enum)) values.push(...option.enum);
        else if (option.const !== undefined) values.push(option.const);
        else if (option.type !== 'null') return null;
      }
      return values.length ? values : null;
    }
  }
  return null;
}

function checkElement(node, index, errors, where) {
  const name = node.typeName;
  const props = node.props || {};
  const schema = defs[name];
  const at = node.statementId ? `${node.statementId} (${name})` : `${name} inside ${where}`;
  if (name === 'Records') {
    if (typeof props.name === 'string' && !/^[a-zA-Z_]\w{0,62}$/.test(props.name))
      errors.push(at + ': use a simple list name without a dollar sign.');
    const fields = props.fields;
    if (Array.isArray(fields) && (fields.length < 1 || fields.length > 6 ||
        new Set(fields.map(f => f?.key)).size !== fields.length ||
        fields.some(f => !/^[A-Za-z][A-Za-z0-9_]*$/.test(f?.key || '') ||
          ['id','constructor','prototype'].includes(f.key) || !String(f.label || '').trim() ||
          (f.kind === 'select' && !f.options?.length))))
      errors.push(at + ': use 1–6 labelled fields with unique simple keys. Reserve id for automatic identifiers. Give select fields options.');
  }
  if (name === 'Columns' && Array.isArray(props.panels)) {
    const count = props.panels.length;
    if (count < 2 || count > 3 || (count === 3 && ['wide-left','wide-right'].includes(props.layout)))
      errors.push(at + ': use two panels for an asymmetric layout or two to three equal panels. Stack additional content below.');
  }
  if (name === 'Details' && ((typeof props.label === 'string' && !props.label.trim()) ||
      (Array.isArray(props.children) && !props.children.length)))
    errors.push(at + ': give optional detail a descriptive label and content, or remove it.');
  if (name === 'Chart' && Array.isArray(props.data)) {
    // Query results and calculated props are unknown until render time.
    const rows = props.data;
    if (rows.some(row => typeof row?.label === 'string' && !row.label.trim()))
      errors.push(at + ': label every chart value so it can be identified.');
    if (props.kind === 'donut' && rows.every(row => typeof row?.value === 'number') &&
        (rows.length < 2 || rows.length > 6 || rows.some(row => row.value < 0) || !rows.some(row => row.value > 0)))
      errors.push(at + ': a donut needs 2–6 nonnegative parts with a positive total. Use bars for signed or numerous categories.');
    if (['line','area'].includes(props.kind) && rows.length === 1)
      errors.push(at + ': one point cannot show a trend. Show the labelled value or include more periods.');
  }
  if (name === 'StoryDeck' || name === 'RangeLens') {
    if (typeof props.name === 'string' && !/^[a-zA-Z_]\w{0,62}$/.test(props.name))
      errors.push(at + ': use a short control name like "stage", with no dollar sign.');
  }
  if (name === 'StoryDeck' || name === 'ImageReveal') {
    const source = value => {
      if (typeof value !== 'string') return;
      if (value.startsWith('asset:') && index.assets.has(value.slice(6))) return;
      try {
        const url = new URL(value);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.pathname.includes('/api/media/picture/')) return;
      } catch { /* invalid URL */ }
      errors.push(at + ': choose a public HTTPS image from the data or an existing asset:<key>. Omit unavailable chapter images.');
    };
    if (name === 'ImageReveal') {
      source(props.left);
      source(props.right);
      if (typeof props.left === 'string' && props.left === props.right) errors.push(at + ': compare two different images.');
    } else if (Array.isArray(props.chapters)) {
      if (props.chapters.length < 2 || props.chapters.length > 12) errors.push(at + ': supply 2 to 12 chapters.');
      for (const part of props.chapters) {
        if (!part?.title || !part?.detail) errors.push(at + ': each chapter needs a title and detail.');
        source(part?.image);
      }
    }
  }
  if (name === 'RangeLens' && Array.isArray(props.values) && props.values.every(v => typeof v === 'number')) {
    if (new Set(props.values).size < 2 || props.values.length > 10000)
      errors.push(at + ': use 2 to 10000 numbers with at least two different values for a histogram.');
  }

  if (schema && schema.properties) {
    for (const [prop, value] of Object.entries(props)) {
      if (value === null || value === undefined) continue;
      const allowed = enumOf(schema.properties[prop]);
      if (allowed && typeof value === 'string' && !allowed.includes(value)) {
        errors.push(
          `${at}: ${prop}="${value}" is not allowed. Use one of: ${allowed.map((v) => `"${v}"`).join(', ')}.`
        );
      }
    }
  }

  const hasEntities = index.entities.size > 0;
  for (const [prop, value] of Object.entries(props)) {
    if (typeof value !== 'string' || !value.trim()) continue;
    // A free name ("Barcelona", "Plan A") is fine: it renders with a lettered
    // fallback. A slug that matches nothing is a guessed key, and that is the
    // mistake worth a repair (it is how a real crest silently goes missing).
    if (
      ENTITY_PROPS.has(prop) &&
      hasEntities &&
      !index.entities.has(norm(value)) &&
      /^[a-z0-9]+([-_][a-z0-9]+)+$/.test(value.trim())
    ) {
      errors.push(
        `${at}: ${prop}="${value}" looks like an entity key but is not in the design system's entity list. Use a listed key, or write the plain display name.`
      );
    }
    if (CLASS_PROPS.has(prop)) {
      for (const problem of checkClasses(value, index)) errors.push(`${at}: ${problem}`);
      continue;
    }
    if (name === 'Img' && prop === 'src') {
      const v = value.trim();
      const crest = /^crest(?:-on-color)?:(.+)$/.exec(v);
      if (crest) {
        if (!index.entities.has(norm(crest[1]))) {
          errors.push(`${at}: src="${v}" names an entity that is not in the design system's entity list.`);
        }
      } else if (v.startsWith('asset:')) {
        if (!index.assets.has(v.slice(6))) {
          errors.push(`${at}: src="${v}" is not an asset key of this design system. Use a listed asset, a crest:<entity key>, or an https URL from the data.`);
        }
      } else if (!/^https?:\/\//i.test(v)) {
        errors.push(`${at}: src="${v}" must be "asset:<key>", "crest:<entity key>" or an https URL from the data.`);
      }
      continue;
    }
    if (name === 'Icon' && prop === 'name') {
      const v = value.trim();
      if (!index.icons.has(v) && LUCIDE.size > 0 && !LUCIDE.has(v.toLowerCase())) {
        errors.push(`${at}: "${v}" is not an icon. Use a design-system icon key or a Lucide icon name in kebab-case.`);
      }
      continue;
    }
    if (ASSET_PROPS.has(prop)) {
      const ok =
        index.assets.has(value.trim()) ||
        /^https?:\/\//i.test(value.trim()) ||
        index.entities.has(norm(value));
      if (!ok) {
        errors.push(
          `${at}: ${prop}="${value}" is not a verified asset key. Use a key from the asset list, or pass null.`
        );
      }
    }
  }

  // Shape rules the type system cannot express.
  if (name === 'DataTableCard' && Array.isArray(props.columns) && Array.isArray(props.rows)) {
    const bad = props.rows.findIndex((r) => !Array.isArray(r) || r.length !== props.columns.length);
    if (bad >= 0) {
      errors.push(
        `${at}: row ${bad + 1} has ${Array.isArray(props.rows[bad]) ? props.rows[bad].length : 0} cells but there are ${props.columns.length} columns. Every row needs exactly ${props.columns.length} cells.`
      );
    }
    for (const key of ['highlightColIndex', 'formColIndex']) {
      if (typeof props[key] === 'number' && (props[key] < 0 || props[key] >= props.columns.length)) {
        errors.push(`${at}: ${key}=${props[key]} is outside the ${props.columns.length} columns (0-based).`);
      }
    }
  }
  if (/ChartCard$/.test(name) && Array.isArray(props.labels) && Array.isArray(props.values)) {
    if (props.labels.length !== props.values.length) {
      errors.push(
        `${at}: labels has ${props.labels.length} items but values has ${props.values.length}. They must match.`
      );
    }
  }
  if (name === 'Tabs' && Array.isArray(props.items)) {
    if (props.items.some((t) => !isElement(t) || t.typeName !== 'Tab')) {
      errors.push(`${at}: every item must be a Tab(label, children).`);
    }
    if (props.items.length < 2) {
      errors.push(`${at}: Tabs needs at least two Tab items; with one view, drop the Tabs.`);
    }
  }
  if (name === 'Segments' && Array.isArray(props.labels) && Array.isArray(props.panels)) {
    if (props.labels.length !== props.panels.length) {
      errors.push(`${at}: ${props.labels.length} labels but ${props.panels.length} panels. Give one panel per label.`);
    }
    if (props.labels.length < 2) errors.push(`${at}: Segments needs at least two views; with one, drop the Segments.`);
  }
  if (name === 'Ticker' && typeof props.target === 'string' && Number.isNaN(Date.parse(props.target))) {
    errors.push(`${at}: target="${props.target}" is not an ISO 8601 date-time.`);
  }
  if (name === 'ChessBoard' && (typeof props.fen === 'string' || typeof props.solution === 'string')) {
    for (const problem of checkChess(typeof props.fen === 'string' ? props.fen : '', typeof props.solution === 'string' ? props.solution : '')) {
      errors.push(`${at}: ${problem}`);
    }
  }
  if (name === 'Tab' && where !== 'Tabs') {
    errors.push(`${at}: Tab is only valid as an item of Tabs.`);
  }
  if (name === 'Countdown' && typeof props.target === 'string' && Number.isNaN(Date.parse(props.target))) {
    errors.push(`${at}: target="${props.target}" is not an ISO 8601 date-time.`);
  }
  if (name === 'Card' && props.tone === 'entity' && !props.entity) {
    errors.push(`${at}: tone="entity" needs the entity argument.`);
  }

  checkRow(
    Object.fromEntries(Object.entries(props).filter(([k]) => k === 'competition' || k === 'profileUrl' || k === 'flag')),
    index,
    errors,
    at
  );

  for (const value of Object.values(props)) walk(value, index, errors, name);
}

function walk(value, index, errors, where) {
  if (errors.length > MAX_ERRORS * 2) return;
  if (Array.isArray(value)) {
    for (const item of value) walk(item, index, errors, where);
  } else if (isElement(value)) {
    checkElement(value, index, errors, where);
  } else if (value && typeof value === 'object') {
    checkRow(value, index, errors, `a row of ${where}`);
    for (const item of Object.values(value)) walk(item, index, errors, where);
  }
}

/**
 * Validates an OpenUI program against the component library and a design system.
 * Returns `{ ok, errors }` where each error is a sentence the model can act on.
 */
function validateOpenUi(code, designSystem) {
  const errors = [];
  const text = String(code || '').trim();
  if (!text) return { ok: false, errors: ['The <openui> block is empty.'] };

  let result;
  try {
    result = parser.parse(text);
  } catch (err) {
    return { ok: false, errors: [`The program could not be parsed: ${err.message}`] };
  }

  const meta = result.meta || {};
  if (!result.root) {
    errors.push(`No root found. The first statement must be: root = ${spec.root}([...]).`);
  }
  if (meta.incomplete) {
    errors.push('The program is cut off mid-statement. Finish every statement and close every bracket.');
  }
  // A canvas answer should be one card. When the model leaves several pieces
  // under the root, the renderer wraps them in the design system's root card
  // (roles.canvasRoot), so this is not an error worth a second model call.
  for (const e of meta.errors || []) {
    const at = e.statementId ? `${e.statementId} (${e.component || '?'})` : e.component || 'program';
    // The parser appends the full catalogue to unknown-component messages; keep the useful half.
    const message = String(e.message || e.code).split(' Available components:')[0];
    errors.push(`${at}: ${message}`);
  }
  // An app's own capabilities (services/appTools.js) run only from a press, as a Mutation. A Query
  // would call a paid tool every time the screen is drawn; an unknown tool fails silently.
  {
    const { APP_TOOL_NAMES: SERVER_TOOLS, BROWSER_TOOL_NAMES } = require('./appTools');
    const APP_TOOL_NAMES = [...SERVER_TOOLS, ...BROWSER_TOOL_NAMES];
    for (const q of result.queryStatements || []) {
      const tool = literal(q.toolAST);
      if (tool === 'query_csv_sql') {
        const sql = literal(q.argsAST)?.sql;
        if (typeof sql !== 'string' || !sql.trim() || /['"]\$?\{\w+\}['"]/.test(sql)) {
          errors.push(`${q.statementId}: SQL is static. Use one literal SELECT grouped by the filter column, then @Filter(${q.statementId}.rows, "column", "==", $selection) in the interface. Do not concatenate variables or embed placeholders. Update every dependent reference.`);
        }
      }
      if (APP_TOOL_NAMES.includes(tool)) {
        errors.push(`${q.statementId}: Query("${tool}") would run every time the screen is drawn. Declare it as Mutation("${tool}", {...}) and run it from a press with @Run(${q.statementId}).`);
      }
    }
    for (const m of result.mutationStatements || []) {
      const tool = literal(m.toolAST);
      if (!APP_TOOL_NAMES.includes(tool)) {
        errors.push(`${m.statementId}: there is no tool "${tool}" an app can call. The tools are: ${APP_TOOL_NAMES.join(', ')}.`);
      } else if (!new RegExp(String.raw`@Run\(\s*${m.statementId}\s*\)`).test(text)) {
        errors.push(`${m.statementId}: the Mutation is declared but nothing runs it. Put @Run(${m.statementId}) in the Action of the press that should call it.`);
      }
    }
  }
  // @Sum, @Avg, @Min and @Max take one list of numbers. Given a list of records and a field name,
  // they ignore the field and give 0: a total that never moves, which no error would show.
  for (const m of text.matchAll(/@(Sum|Avg|Min|Max)\(((?:[^()"]|\([^()]*(?:\([^()]*\)[^()]*)*\))*?),\s*"(\w+)"\s*\)/g)) {
    const list = m[2].trim();
    errors.push(`@${m[1]}(${list.slice(0, 50)}, "${m[3]}") takes one list of numbers and ignores "${m[3]}", so it is always 0. Pick the field from every record with a dot: @${m[1]}(${list.slice(0, 50)}.${m[3]})${/^@/.test(list) ? ' (a filtered list too: @Sum(@Filter($items, "cat", "==", "food").amount))' : ''}.`);
  }
  // A control that does nothing whichever way it goes: a button the person
  // presses and nothing happens, like "Your turn" with Action([]) on both sides.
  {
    const empty = String.raw`Action\(\s*\[\s*\]\s*\)`;
    const bothEmpty = new RegExp(String.raw`\?\s*${empty}\s*:\s*${empty}`);
    const lastEmpty = new RegExp(String.raw`,\s*${empty}\s*\)+\s*$`);
    for (const line of String(code || '').replace(/"(?:[^"\\]|\\.)*"/g, '""').split('\n')) {
      const name = (line.match(/^([A-Za-z_]\w*)\s*=/) || [])[1];
      if (!name || !/\bBox\(/.test(line)) continue;
      // An empty branch beside a real one is a control that is idle in some states, which is fine.
      if (bothEmpty.test(line) || (lastEmpty.test(line) && !/@Each\(/.test(line))) {
        errors.push(`${name}: this button does nothing in any state (its tap is an empty Action on every branch). Give it the action it promises, such as a prompt that asks you to move, or remove the tap.`);
      }
    }
  }
  // Three ways an app looks finished and does nothing when pressed.
  {
    const bare = String(code || '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
    if (/@Reset\(\s*\)/.test(bare)) {
      errors.push('@Reset() with no names puts nothing back, so the button does nothing. Name every state variable to return to its starting value: @Reset($a, $b, ...).');
    }
    // Only a Box takes a tap; one given to a Txt or an Icon is dropped silently.
    for (const m of bare.matchAll(/\b(Txt|Icon)\(/g)) {
      let depth = 1;
      let i = m.index + m[0].length;
      for (; i < bare.length && depth > 0; i += 1) {
        if (bare[i] === '(') depth += 1;
        else if (bare[i] === ')') depth -= 1;
      }
      const inner = bare.slice(m.index + m[0].length, i - 1);
      if (/\bAction\(|\b(prompt|url)\s*:/.test(inner)) {
        errors.push(`${m[1]} cannot be tapped: its tap is dropped and nothing happens when it is pressed. Put the ${m[1]} inside a Box and give that Box the tap.`);
        break;
      }
    }
    // Action takes one list of steps. Anything written after the list (most often a
    // {prompt, say} meant to go to the assistant) is ignored without a sound.
    for (const m of bare.matchAll(/\bAction\(/g)) {
      let depth = 1;
      let i = m.index + m[0].length;
      let topComma = -1;
      for (; i < bare.length && depth > 0; i += 1) {
        const ch = bare[i];
        if (ch === '(' || ch === '[' || ch === '{') depth += 1;
        else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
        else if (ch === ',' && depth === 1 && topComma < 0) topComma = i;
      }
      if (topComma < 0) continue;
      const extra = bare.slice(topComma + 1, i - 1);
      errors.push(
        /\bprompt\s*:/.test(extra)
          ? 'Action([...], {prompt, say}) never sends the request: Action takes only its list of steps and the rest is ignored. To change state and send in one press, give the Box the tap {first: Action([...]), prompt: "...", say: "..."}.'
          : 'Action takes one list of steps; what follows the list is ignored. Put every step inside the list.'
      );
      break;
    }
    // Pick-then-send with nothing in between: cells put a value into a list at once,
    // a separate press sends it, and no other state says a pick is already waiting.
    // The person can then fill several cells before sending, and the turn breaks.
    {
      const prompts = (bare.match(/\bprompt\s*:/g) || []).length;
      const firsts = (bare.match(/\bfirst\s*:/g) || []).length;
      if (prompts > firsts) {
        for (const line of bare.split('\n')) {
          if (!/@Each\(/.test(line) || /\bfirst\s*:/.test(line)) continue;
          const put = line.match(/@Set\(\s*(\$\w+)\s*,\s*@Put\(\s*\1\b/);
          if (!put) continue;
          const others = new Set((line.match(/\$\w+/g) || []).filter((v) => v !== put[1]));
          if (others.size === 0) {
            errors.push(
              `A tap puts a value into ${put[1]} at once and a separate press sends it, but nothing stops a second tap from adding another value before that press. Make each tap send at once with the tap {first: Action([...]), prompt: "...", say: "..."}, or keep the pending pick in its own state and refuse a second pick until it is sent.`
            );
            break;
          }
        }
      }
    }
    // A timer that stops one tick early: the steps of an Action run in order, so a
    // step after the one that lowers a counter already sees the lowered value.
    for (const line of bare.split('\n')) {
      if (!/\bEvery\(/.test(line)) continue;
      const dec = line.match(/@Set\(\s*(\$\w+)\s*,[^@]*?\1\s*-\s*1\b/);
      if (!dec) continue;
      const rest = line.slice(dec.index + dec[0].length);
      const v = dec[1].replace('$', '\\$');
      if (new RegExp(`${v}\\s*(>|==)\\s*1\\b`).test(rest)) {
        errors.push(`${dec[1]}: the steps of an Action run in order, so the steps after the one that lowers ${dec[1]} already see the new value. Comparing it with 1 there ends the timer one tick early (it stops showing 0:01). Compare with 0: the end is ${dec[1]} == 0, and it keeps running while ${dec[1]} > 0.`);
      }
    }
    if (/@Calc\(\s*"[^"\n]*\b(random|rand|randint)\s*\(/i.test(String(code || ''))) {
      errors.push('@Calc has no random function, so this shows "Error". Chance is @Random(min, max) as the value of a @Set inside an Action: @Set($die, @Random(1, 6)).');
    }
  }
  // A state variable starts from a value written out in full. One declared from a
  // function call or another variable starts empty in the browser, which shows
  // as a blank board or a zero where a number was meant.
  for (const m of String(code || '').matchAll(/^(\$[A-Za-z_]\w*)[ \t]*=(?!=)[ \t]*(.+)$/gm)) {
    const value = m[2].replace(/"(?:[^"\\]|\\.)*"/g, '""');
    if (/[@$]|\b[A-Z][A-Za-z]*\(/.test(value)) {
      errors.push(`${m[1]}: a state variable is declared with its starting value written out (a number, text or a list of those), not computed. Write the value itself, e.g. ${m[1]} = "..." or ${m[1]} = [...], and compute from it where it is used.`);
    }
  }
  for (const name of meta.unresolved || []) {
    errors.push(`"${name}" is referenced but never defined. Define it or remove the reference.`);
  }
  for (const name of meta.orphaned || []) {
    errors.push(`"${name}" is defined but not reachable from root, so it will not render. Reference it or delete it.`);
  }

  if (result.root) {
    const index = indexDesignSystem(designSystem);
    checkElement(result.root, index, errors, 'root');
  }

  // A {name} placeholder in a prompt or say line is filled when the tap happens,
  // from the control of that name or else the state variable $name. A name that
  // is neither would reach the assistant as "(empty)".
  const known = new Set(Object.keys(result.stateDeclarations || {}).map((k) => k.replace(/^\$/, '')));
  for (const m of String(code).matchAll(/\b(?:Input|TextArea|Slider|Select|Choice|Toggle|Rating|StoryDeck|RangeLens)\(\s*"([^"]+)"/g)) known.add(m[1]);
  for (const m of String(code).matchAll(/\b(?:prompt|say):\s*"((?:[^"\\]|\\.)*)"/g)) {
    for (const p of m[1].matchAll(/\{([a-zA-Z0-9_-]+)\}/g)) {
      if (!known.has(p[1])) {
        errors.push(
          'A prompt or say line uses {' + p[1] + '}, but no control or state variable is called ' + p[1] + ', so it would be sent as "(empty)". Name an existing control or $variable, or write the words out.'
        );
      }
    }
  }

  const unique = [...new Set(errors)].slice(0, MAX_ERRORS);
  return { ok: unique.length === 0, errors: unique };
}

/** A literal value out of the parser's syntax tree, or undefined when it is not a literal. */
function literal(ast) {
  if (!ast || typeof ast !== 'object') return undefined;
  if (ast.k === 'Str' || ast.k === 'Num' || ast.k === 'Bool') return ast.v;
  if (ast.k === 'Null') return null;
  if (ast.k === 'Arr') {
    const out = (ast.els || []).map(literal);
    return out.includes(undefined) ? undefined : out;
  }
  if (ast.k === 'Obj') {
    const out = {};
    for (const [key, value] of ast.entries || []) {
      const v = literal(value);
      if (v === undefined) return undefined;
      out[key] = v;
    }
    return out;
  }
  return undefined;
}

/**
 * The data queries a program declares: `name = Query("tool", {args}, {defaults})`.
 * Works on unfinished text too (while the answer streams); only statements
 * that are already complete are returned.
 */
function extractQueries(code) {
  const text = String(code || '').trim();
  if (!text || !text.includes('Query(')) return [];
  let result;
  try {
    result = parser.parse(text);
  } catch {
    return [];
  }
  return (result.queryStatements || [])
    .filter((q) => q.complete)
    .map((q) => ({ id: q.statementId, tool: literal(q.toolAST), args: literal(q.argsAST) }));
}

module.exports = { validateOpenUi, extractQueries, librarySpec: spec };
