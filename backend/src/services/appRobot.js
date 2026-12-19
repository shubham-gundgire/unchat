/**
 * The robot tester: runs a generated app on the server and uses it before
 * anyone sees it.
 *
 * The app is evaluated by OpenUI's own framework-free runtime with the same
 * components and functions the browser draws with (generated/robot-library.mjs,
 * written by `npm run gen:openui`). The robot then presses what a person could
 * press, in several random orders from the starting state: taps, keys, drop
 * areas, Enter in a field, every control set to a plausible value, and the
 * clock ticking. App tools (ai, videos, ...) answer with sample data.
 *
 * It reports what a person would hit:
 *   - a press that throws, or an error the runtime reports while it is used;
 *   - a screen that shows NaN, undefined, Infinity or [object Object];
 *   - a state value that becomes NaN;
 *   - a control that never changes anything, pressed from several states.
 *
 * It knows nothing about any kind of app. Problems come back as sentences the
 * model can act on, each with the presses that led to it.
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { appChecks, runCheck } = require('./appChecks');

const ROBOT_STEPS = Number(process.env.ROBOT_STEPS) || 30;
const ROBOT_WALKS = Number(process.env.ROBOT_WALKS) || 3;
const ROBOT_BUDGET_MS = Number(process.env.ROBOT_BUDGET_MS) || 4000;

let loading = null;
function loadRobotLibrary() {
  if (!loading) {
    const file = path.join(__dirname, '..', 'generated', 'robot-library.mjs');
    loading = import(pathToFileURL(file).href).catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

/** Deterministic chance, so a failing walk can be repeated. */
function prng(seed) {
  let s = (seed * 2654435761) % 4294967296 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Sample answers for the app tools: the shapes the real ones return.
// ---------------------------------------------------------------------------

const SAMPLE_VIDEO = { title: 'Sample video', channel: 'Sample channel', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' };
const SAMPLE_PLACE = { name: 'Sample place', type: 'Restaurant', address: '1 Sample Street', rating: 4.5, ratingCount: 120, price: '$$', photo: '', lat: 35.68, lng: 139.76, mapsUrl: 'https://maps.google.com', placeId: 'ChIJsampleplace000001' };

function sampleTools(calls) {
  const record = (name) => (args) => {
    calls.push(name);
    if (name === 'ai') {
      const fields = Array.isArray(args?.fields) ? args.fields : [];
      if (args?.format === 'records' && fields.length) {
        const items = [1, 2, 3].map((n) => Object.fromEntries(fields.map((f) => [f, `Sample ${f} ${n}`])));
        return Promise.resolve({ text: 'Sample result', items });
      }
      if (args?.format === 'list') return Promise.resolve({ text: 'One\nTwo\nThree', items: ['One', 'Two', 'Three'] });
      return Promise.resolve({ text: 'A sample answer from the app tool.' });
    }
    if (name === 'web_search') return Promise.resolve({ text: 'Sample findings.', sources: [{ title: 'Sample', url: 'https://example.com' }] });
    if (name === 'videos') return Promise.resolve({ items: [SAMPLE_VIDEO, { ...SAMPLE_VIDEO, title: 'Second video' }] });
    if (name === 'places') return Promise.resolve({ items: [SAMPLE_PLACE] });
    if (name === 'locate') return Promise.resolve({ lat: 35.68, lng: 139.76, accuracy: 50 });
    if (name === 'place_reviews') return Promise.resolve({ placeId: SAMPLE_PLACE.placeId, sort: 'best', name: SAMPLE_PLACE.name, address: SAMPLE_PLACE.address, type: 'Restaurant', rating: 4.5, ratingCount: 120, topics: [{ name: 'ambience', count: 12 }], reviews: [{ id: 'r1', rating: 5, text: 'Lovely food.', when: 'a week ago', date: '2026-12-10', author: 'Sample guest', avatar: '', guide: true, authorReviews: 10, likes: 1, food: 5, service: 4, atmosphere: 5, photos: [], reply: '' }] });
    if (name === 'get_forecast') {
      const days = Math.min(16, Math.max(1, Number(args?.days) || 1));
      return Promise.resolve({ place:'Sample city', checkedAt:'2026-12-01T12:00:00Z', days,
        data:Array.from({length:days},(_,i)=>({ date:'2026-12-'+String(i+1).padStart(2,'0'), condition:'clear', low:12+i, high:22+i, rain:0 })) });
    }
    if (name === 'weather') {
      const days = Math.min(16, Math.max(1, Number(args?.days) || 7));
      return Promise.resolve({ place: 'Sample city', days: Array.from({ length: days }, (_, i) => ({ date: '2026-12-' + String(i + 1).padStart(2, '0'), day: ['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon'][i % 7], low: 12 + i, high: 22 + i, condition: 'clear', icon: 'sun', rain: 10, mm: 0, wind: 8, sunrise: '07:00', sunset: '18:00' })) });
    }
    if (name === 'products') return Promise.resolve({ items: [1, 2, 3].map((n) => ({ id: 'p' + n, title: 'Sample product ' + n, price: '$' + (10 * n) + '.00', amount: 10 * n, currency: 'USD', rating: 4.5, image: '', url: 'https://www.amazon.com/dp/B00000000' + n, source: 'amazon.com', asin: 'B00000000' + n })) });
    if (name === 'product') return Promise.resolve({ asin: 'B000000001', url: 'https://www.amazon.com/dp/B000000001', source: 'amazon.com', title: 'Sample product', price: '$10.00', amount: 10, currency: 'USD', rating: 4.5, reviewCount: 120, availability: 'In Stock', description: 'A sample description.', image: '', bullets: ['One point'], details: [{ k: 'Brand', v: 'Sample' }], related: [{ asin: 'B000000002', title: 'Another product', price: '$12.00', url: 'https://www.amazon.com/dp/B000000002' }], reviews: [{ title: 'Great', text: 'Works well.', rating: 5, date: '2026-12-01', verified: true, author: '', country: 'United States' }] });
    if (name === 'query_csv_sql') return Promise.resolve({ rows: [] });
    return Promise.reject(new Error(`unknown tool ${name}`));
  };
  // A plain map of the tools an app may call: an object with a callTool method would be taken for an MCP client.
  return Object.fromEntries(['ai', 'web_search', 'videos', 'places', 'place_reviews', 'locate', 'get_forecast', 'weather', 'products', 'product', 'query_csv_sql'].map((name) => [name, record(name)]));
}

// ---------------------------------------------------------------------------
// Reading the evaluated tree
// ---------------------------------------------------------------------------

const isPlan = (v) => v && typeof v === 'object' && Array.isArray(v.steps);
const isElement = (n) => n && typeof n === 'object' && n.type === 'element';
const truthy = (v) => !(v === undefined || v === null || v === false || v === 0 || v === '' || v === '0' || v === 'false');
// A closed Popup is not on screen: nothing inside it can be read or pressed.
const closedPopup = (n) => n.typeName === 'Popup' && !truthy(n.props?.open);

/** The words a person sees inside an element: how a press is named in a report. */
function labelOf(node, limit = 40) {
  const words = [];
  (function walk(n) {
    if (words.join(' ').length > limit || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isElement(n)) return;
    if (n.typeName === 'Txt' && n.props?.content !== undefined && n.props?.content !== null) words.push(String(n.props.content));
    if (n.typeName === 'Icon' && n.props?.name) words.push(`(${n.props.name} icon)`);
    for (const v of Object.values(n.props || {})) if (v && typeof v === 'object') walk(v);
  })(node);
  const text = words.join(' ').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text || node.typeName;
}

/** The Txt elements on screen by id, with what each says. */
function txtById(root) {
  const out = new Map();
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isElement(n) || closedPopup(n)) return;
    if (n.typeName === 'Txt' && n.componentId && !String(n.componentId).includes('.')) out.set(n.componentId, String(n.props?.content ?? ''));
    for (const v of Object.values(n.props || {})) if (v && typeof v === 'object') walk(v);
  })(root);
  return out;
}

/** Every text the screen shows. */
function shownTexts(root) {
  const out = [];
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isElement(n) || closedPopup(n)) return;
    for (const [k, v] of Object.entries(n.props || {})) {
      if (typeof v === 'string' && /^(content|title|label|value|text|placeholder|caption)$/.test(k)) out.push(v);
      else if (typeof v === 'number' && k === 'content') out.push(String(v));
      else if (v && typeof v === 'object') walk(v);
    }
  })(root);
  return out;
}

const plain = (v) => (v && typeof v === 'object' && 'value' in v && Object.keys(v).length <= 2 ? v.value : v);

/** What a person could do on this screen. */
function targetsOf(root) {
  let targets = [];
  const dragValues = [];
  // While a Popup is open it covers the app: only what is inside it (and the
  // keyboard and clocks, which still run) can be used.
  let modal = null;
  const add = (t) => (modal || targets).push(t);
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isElement(n) || closedPopup(n)) return;
    const p = n.props || {};
    const name = typeof p.name === 'string' ? p.name : '';
    if (n.typeName === 'Popup' && !modal) {
      modal = [];
      if (isPlan(p.close)) modal.push({ kind: 'tap', plan: p.close, label: 'closing the popup' });
      for (const v of Object.values(p)) if (v && typeof v === 'object') walk(v);
      const inside = modal;
      modal = null;
      targets.popup = (targets.popup || []).concat(inside);
      return;
    }
    switch (n.typeName) {
      case 'Box': {
        const tap = p.tap;
        if (isPlan(tap)) add({ kind: 'tap', plan: tap, label: labelOf(n) });
        else if (tap && typeof tap === 'object' && typeof tap.prompt === 'string') add({ kind: 'send', plan: isPlan(tap.first) ? tap.first : null, label: labelOf(n) });
        break;
      }
      case 'Every':
        if (isPlan(p.action) && p.on !== false && p.on !== 0 && p.on !== 'false') add({ kind: 'tick', plan: p.action, label: `the ${p.seconds || 1}s clock` });
        break;
      case 'Keys':
        if (p.keys && typeof p.keys === 'object' && p.on !== false)
          for (const [key, plan] of Object.entries(p.keys)) if (isPlan(plan)) add({ kind: 'key', plan, label: `the ${key} key` });
        break;
      case 'DropArea':
        if (isPlan(p.action)) add({ kind: 'drop', plan: p.action, label: `dropping on "${labelOf(n, 30)}"` });
        break;
      case 'Drag':
        dragValues.push({ value: p.value, as: String(p.as || 'dragged').replace(/^\$/, '') });
        break;
      case 'Input':
        if (name && p.type !== 'password') add({ kind: 'type', name, input: p.type || 'text', enter: isPlan(p.enter) ? p.enter : null, label: `the "${p.placeholder || p.label || name}" field` });
        break;
      case 'TextArea':
      case 'Editor':
        if (name) add({ kind: 'type', name, input: 'text', label: `the "${p.placeholder || p.label || name}" field` });
        break;
      case 'StoryDeck': {
        if (name && Array.isArray(p.chapters) && p.chapters.length > 1)
          add({ kind: 'set', name, values: p.chapters.slice(0,12).map((_, i) => i), label: 'the chapter selector' });
        break;
      }
      case 'RangeLens': {
        const values = Array.isArray(p.values) ? p.values.filter(Number.isFinite).slice(0,10000) : [];
        if (name && values.length > 1 && Math.min(...values) !== Math.max(...values))
          add({ kind: 'set', name, values, label: 'the histogram cutoff' });
        break;
      }
      case 'Slider':
        if (name) add({ kind: 'set', name, values: [Number(p.min ?? 0), Number(p.max ?? 100), (Number(p.min ?? 0) + Number(p.max ?? 100)) / 2], label: `the "${p.label || name}" slider` });
        break;
      case 'Choice':
      case 'Select':
        if (name && Array.isArray(p.options) && p.options.length)
          add({ kind: 'set', name, values: p.options.map((o) => (p.multi ? [plain(o)] : plain(o))), label: `the "${p.label || name}" choice` });
        break;
      case 'Toggle':
        if (name) add({ kind: 'set', name, values: [true, false], label: `the "${p.label || name}" switch` });
        break;
      case 'Rating':
        if (name) add({ kind: 'set', name, values: [1, 3, Number(p.max) || 5], label: `the "${p.label || name}" rating` });
        break;
      default:
        break;
    }
    for (const v of Object.values(p)) if (v && typeof v === 'object') walk(v);
  })(root);
  if (targets.popup) targets = targets.popup.concat(targets.filter((t) => t.kind === 'tick' || t.kind === 'key'));
  return { targets, dragValues };
}

const SAMPLE_TEXT = { text: ['Buy milk', 'Read chapter 3', 'x', 'Photosynthesis turns light, water and carbon dioxide into glucose and oxygen. It happens in the chloroplasts of plant cells.'], number: [3, 12, 0], email: ['a@b.co'], date: ['2026-12-24'], search: ['test'], tel: ['5550100'] };
const BAD_TEXT = /\bNaN\b|\bundefined\b|\[object Object\]|-?\bInfinity\b/;

// ---------------------------------------------------------------------------
// The test
// ---------------------------------------------------------------------------

/**
 * @param {string} code   the program
 * @param {object} opts   { state: saved state to start one walk from, steps, walks, budgetMs }
 * @returns {Promise<{ran: boolean, problems: string[], presses: number, controls: number, ms: number}>}
 */
async function testApp(code, opts = {}) {
  const started = Date.now();
  const steps = opts.steps || ROBOT_STEPS;
  const walks = opts.walks || ROBOT_WALKS;
  const budget = opts.budgetMs || ROBOT_BUDGET_MS;
  let lib;
  try {
    lib = await loadRobotLibrary();
  } catch (err) {
    console.error('[robot] library not loaded:', err.message);
    return { ran: false, problems: [], presses: 0, controls: 0, ms: Date.now() - started };
  }
  const problems = new Map(); // one report per kind of fault
  const report = (key, text) => {
    if (!problems.has(key)) problems.set(key, text);
  };
  // Per control: how often it was pressed, from how many different states, and whether it ever changed anything.
  const usage = new Map();
  let presses = 0;
  let controls = 0;

  const checks = appChecks(opts.checks);
  let passed = 0;
  for (let w = -checks.length; w < walks && Date.now() - started < budget; w += 1) {
    const rand = prng(w + 1);
    const calls = [];
    let errors = [];
    const seed = w === walks - 1 && opts.state && Object.keys(opts.state).length ? opts.state : undefined;
    const rt = lib.createRendererRuntime({
      library: lib.library,
      initialState: () => seed,
      toolProvider: () => sampleTools(calls),
      callbacks: () => ({ onError: (e) => (errors = Array.isArray(e) ? e : []), onStateUpdate: () => {} }),
    });
    const trail = [];
    const where = () => (trail.length ? ` (after ${trail.slice(-4).map((t) => `"${t}"`).join(', ')})` : ' (on the first view)');
    let view;
    let tree;
    const draw = () => {
      const r = rt.render(code, false);
      rt.commit();
      view = r.view;
      tree = r.tree;
    };
    const snapshot = () => {
      try {
        return JSON.stringify(view.store.getSnapshot ? view.store.getSnapshot() : {});
      } catch {
        return '';
      }
    };
    const inspect = () => {
      for (const e of errors) {
        if (e.source === 'parser') continue;
        report(`err:${e.statementId}:${e.code}`, `${e.statementId || e.component || 'The app'}: ${String(e.message).slice(0, 220)}${where()}.`);
      }
      for (const t of shownTexts(tree.root)) {
        const m = t.match(BAD_TEXT);
        if (m) report(`text:${m[0]}`, `The screen shows "${t.slice(0, 80)}"${where()}: "${m[0]}" means a value is missing or not a number there. Guard it with a condition or a default.`);
        // A short counter ("Question 11 of 10", "11 / 10"), not arithmetic on a display.
        const past = t.length <= 40 && !/[+*×÷=()^]|\d\/\d/.test(t) ? t.match(/\b(\d+)\s+(?:of|\/)\s+(\d+)\b/) : null;
        if (past && Number(past[1]) > Number(past[2]) && Number(past[2]) > 0)
          report("past", `The screen shows "${t.slice(0, 80)}"${where()}: the count has run past its end. Stop at the last item and show the finish instead.`);
        if (/(^|\s)-\d+:\d{2}\b/.test(t)) report('negclock', `The screen shows "${t.slice(0, 80)}"${where()}: the clock has gone below zero. Stop it at 0 and show that time is up.`);
      }
      // A line that said something on the first view and now says nothing, while still drawn:
      // usually a list read past its last item.
      for (const [id, now] of txtById(tree.root)) {
        const was = firstTexts.get(id);
        if (now.trim() === '' && was && was.trim().length > 3) report(`blank:${id}`, `${id} said "${was.slice(0, 60)}" on the first view and is blank${where()}. Something it reads ran out (often a position past the end of a list): show the finish, or hide it with a condition.`);
      }
      let st = {};
      try {
        st = view.store.getSnapshot ? view.store.getSnapshot() : {};
      } catch {
        /* no state */
      }
      for (const [k, v] of Object.entries(st || {})) {
        if (typeof v === 'number' && !Number.isFinite(v)) report(`nan:${k}`, `${k} becomes ${v}${where()}. Guard the arithmetic that sets it.`);
      }
    };

    let firstTexts = new Map();
    try {
      draw();
      rt.mount();
      draw();
      firstTexts = txtById(tree.root);
      inspect();
    } catch (err) {
      report('render', `The app fails to draw: ${String(err.message).slice(0, 200)}.`);
      rt.unmount?.();
      break;
    }

    if (w < 0) {
      const check = checks[w + checks.length];
      try {
        const issue = await runCheck(check, () => {
          draw();
          const { targets } = targetsOf(tree.root);
          controls = Math.max(controls, targets.length);
          return { view, targets };
        });
        if (issue) report('check:' + w, issue);
        else passed++;
      } catch (err) {
        report('check:' + w, 'Planned interaction failed: ' + String(err.message).slice(0, 180));
      } finally {
        rt.unmount?.();
      }
      continue;
    }
    for (let i = 0; i < steps && Date.now() - started < budget; i += 1) {
      const { targets, dragValues } = targetsOf(tree.root);
      controls = Math.max(controls, targets.length);
      if (targets.length === 0) break;
      // Taps and moves are what people do most; settings and the clock less often.
      const weighted = targets.flatMap((t) => (t.kind === 'tick' ? [t] : t.kind === 'set' || t.kind === 'type' ? [t, t] : [t, t, t]));
      const t = weighted[Math.floor(rand() * weighted.length)];
      // A control that is one of several alike (a grid's cells, a row of options) may rightly do
      // nothing in some states (picking what is already picked, a cell that is taken).
      const varsOf = (pl) => (pl ? pl.steps.map((st) => st.target || st.statementId || st.type).join(',') : '');
      const alike = targets.filter((o) => o.kind === t.kind && varsOf(o.plan) === varsOf(t.plan)).length >= 3;
      const before = snapshot();
      try {
        if (t.kind === 'type') {
          const pool = SAMPLE_TEXT[t.input] || SAMPLE_TEXT.text;
          view.setFieldValue(undefined, 'control', `$${t.name}`, pool[Math.floor(rand() * pool.length)]);
          if (t.enter) {
            draw();
            await view.triggerAction('', undefined, t.enter);
          }
        } else if (t.kind === 'set') {
          view.setFieldValue(undefined, 'control', `$${t.name}`, t.values[Math.floor(rand() * t.values.length)]);
        } else if (t.kind === 'drop') {
          if (dragValues.length === 0) continue;
          const d = dragValues[Math.floor(rand() * dragValues.length)];
          view.setFieldValue(undefined, 'control', `$${d.as}`, d.value);
          draw();
          await view.triggerAction('', undefined, t.plan);
        } else if (t.plan) {
          await view.triggerAction('', undefined, t.plan);
        }
        draw();
      } catch (err) {
        report(`throw:${t.label}`, `Pressing ${t.kind === 'tap' || t.kind === 'send' ? `"${t.label}"` : t.label} fails${where()}: ${String(err.message).slice(0, 200)}.`);
      }
      presses += 1;
      trail.push(t.kind === 'type' ? `typing in ${t.label}${t.enter ? ' and pressing Enter' : ''}` : t.label);
      const after = snapshot();
      if (t.kind === 'tap' || t.kind === 'key' || t.kind === 'drop' || (t.kind === 'type' && t.enter)) {
        const plan = t.kind === 'type' ? t.enter : t.plan;
        // An Action that runs a tool may change only what the tool's result shows; an empty one is a control that is off right now.
        const meaningful = plan && plan.steps.length > 0 && !plan.steps.some((s) => s.type === 'run' || s.type === 'continue_conversation');
        if (meaningful) {
          const key = `${t.kind}:${t.label}:${JSON.stringify(plan).slice(0, 400)}`;
          const u = usage.get(key) || { label: t.label, kind: t.kind, presses: 0, states: new Set(), changed: false, alike: false, selfSet: false };
          u.alike = u.alike || alike;
          // @Set($x, $x): a press that pretends to work. Off is Action([]), drawn as off.
          u.selfSet = plan.steps.every((st) => st.type === 'set' && st.valueAST?.k === 'StateRef' && st.valueAST.n === st.target);
          u.presses += 1;
          u.states.add(before);
          if (after !== before) u.changed = true;
          usage.set(key, u);
        }
      }
      inspect();
    }
    rt.unmount?.();
  }

  for (const u of usage.values()) {
    const what = u.kind === 'tap' ? `"${u.label}"` : u.label;
    if (u.selfSet) {
      report(`self:${u.label}`, `${what} sets a value to itself, so pressing it does nothing while it looks pressable. When it cannot be used, give it Action([]) and draw it as off (muted, no shadow).`);
    } else if (!u.changed && !u.alike && u.presses >= 6 && u.states.size >= 4) {
      report(`dead:${u.label}`, `${what} was pressed ${u.presses} times from ${u.states.size} different states and never changed anything. Make it do what it shows, or show it as off when it cannot be used.`);
    }
  }
  return { ran: true, problems: [...problems.values()].slice(0, 6), presses, controls, passed, planned: checks.length, ms: Date.now() - started };
}

/** Whether a program is an app the robot should use: it holds state and something changes it. */
function isApp(code) {
  const text = String(code || '');
  return /^\$\w+\s*=/m.test(text) && /Action\(|@Set\(|Mutation\(|\b(?:StoryDeck|RangeLens)\s*\(/.test(text);
}

// ---------------------------------------------------------------------------
// Isolation: the robot runs in its own thread with a hard time limit.
//
// A program can make the runtime loop forever on one press (a value that keeps
// changing what it depends on). In the server's own thread that would freeze
// every request, so the robot runs in a worker; one that does not answer in
// time is stopped and replaced, and the app is reported as never settling,
// which is what the person's browser would do with it too.
// ---------------------------------------------------------------------------

const ROBOT_HARD_TIMEOUT_MS = Number(process.env.ROBOT_HARD_TIMEOUT_MS) || 20000;
const NEVER_SETTLES =
  'The app never finished responding: after a press it kept recomputing without end, which would freeze the page. Look for a value that changes state it also reads, or a control or Every that sets state on every draw, and make each press change state once.';

let worker = null;
let nextJob = 1;
const pending = new Map();
let queue = Promise.resolve();

function getWorker() {
  if (worker) return worker;
  const { Worker } = require('worker_threads');
  worker = new Worker(path.join(__dirname, 'appRobotWorker.js'));
  worker.on('message', ({ id, result, error }) => {
    const job = pending.get(id);
    if (!job) return;
    pending.delete(id);
    if (error) job.reject(new Error(error));
    else job.resolve(result);
  });
  const fail = (err) => {
    for (const job of pending.values()) job.reject(err);
    pending.clear();
    worker = null;
  };
  worker.on('error', fail);
  worker.on('exit', () => fail(new Error('robot worker stopped')));
  // Registering the message listener refs the port. Unref it afterwards so
  // an idle robot cannot hold a CLI open. Active jobs have a timeout handle.
  worker.unref();
  return worker;
}

function runOnce(code, opts) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = nextJob++;
    const w = getWorker();
    const timer = setTimeout(() => {
      pending.delete(id);
      console.error(`[robot] stopped after ${ROBOT_HARD_TIMEOUT_MS} ms: the app never settled (${code.length} chars)`);
      if (worker === w) worker = null;
      w.terminate().catch(() => {});
      resolve({ ran: true, problems: [NEVER_SETTLES], presses: 0, controls: 0, ms: Date.now() - started, timedOut: true });
    }, ROBOT_HARD_TIMEOUT_MS);
    pending.set(id, {
      resolve: (r) => {
        clearTimeout(timer);
        resolve(r);
      },
      reject: (err) => {
        clearTimeout(timer);
        console.error('[robot] worker failed:', err.message);
        resolve({ ran: false, problems: [], presses: 0, controls: 0, ms: Date.now() - started });
      },
    });
    w.postMessage({ id, code, opts });
  });
}

/** testApp in the worker thread, one app at a time, never blocking the server. */
function testAppIsolated(code, opts = {}) {
  const run = queue.then(() => runOnce(code, opts));
  queue = run.catch(() => {});
  return run;
}

module.exports = { testApp, testAppIsolated, isApp, loadRobotLibrary };
