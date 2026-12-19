const test = require('node:test');
const assert = require('node:assert/strict');
const { createResearch, researchTurn, normalize } = require('../src/services/research');
const { validateOpenUi } = require('../src/services/openuiValidator');
const { refreshInstruction, startBoard, editBoard, boardContext } = require('../src/services/boards');
const { selectKits } = require('../src/services/kits');
const { wantsPlan, planBlock } = require('../src/services/appPlanner');
const db = require('../src/db');

const env = { MONID_API_KEY: 'test', MONID_DAILY_LIMIT: '2' };
const shoe = { title: 'Trainer', price: '₹2,499', extracted_price: 2499, source: 'Seller', link: 'https://example.org/1' };
const completed = { status: 'COMPLETED', providerResponse: { httpStatus: 200 }, output: { shopping_results: [shoe, shoe] } };
const args = { kind: 'shopping', query: 'Trainers UK 9', country: 'IN' };
function fake({ run = completed, amount = 0.00015, matches = [], fields = { q: {} } } = {}) {
  const calls = [];
  const service = createResearch({
    env, pause: async () => {},
    request: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer test');
      assert.ok(url.startsWith('https://api.monid.ai/v1/'));
      const path = url.slice('https://api.monid.ai/v1/'.length);
      const body = init.body && JSON.parse(init.body);
      calls.push({ path, body });
      const data = {
        discover: { results: matches },
        inspect: { ...body, inputSchema: { properties: fields }, price: { amount: { value: amount, currency: 'USD' }, type: 'PER_CALL' }, method: 'GET' },
        run, 'runs/abc': completed,
      }[path];
      return Response.json(data, { status: data.status === 'RUNNING' ? 202 : 200 });
    },
  });
  return { ...service, calls };
}

test('no key advertises only configured native searches', () => {
  assert.deepEqual(createResearch({ env: {} }).tools, []);
  const native = createResearch({ env: { GEMINI_API_KEY: 'test' } });
  assert.deepEqual(native.tools[0].input_schema.properties.kind.enum, ['web']);
});

test('discovery ignores unapproved operations, input is rebuilt and async output is deduplicated', async () => {
  const f = fake({ matches: [{ provider: 'litescrape', endpoint: '/pay' }, { provider: 'litescrape', endpoint: '/google/shopping' }],
    fields: { queryParams: {} }, run: { status: 'RUNNING', runId: 'abc' } });
  const out = await f.search({ ...args, kind: 'auto', endpoint: '/buy', url: 'file:///secret' }, 'u');
  assert.deepEqual(f.calls.map(c => c.path), ['discover', 'inspect', 'run', 'runs/abc']);
  assert.deepEqual(f.calls[2].body, { provider: 'litescrape', endpoint: '/google/shopping', input: { queryParams: { q: args.query, gl: 'in', num: 12 } } });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].amount, 2499);
  assert.equal(out.kind, 'shopping');
});

test('rejects unsafe or expensive requests before execution', async () => {
  const f = fake({ amount: 4 });
  for (const kind of ['checkout', 'constructor', '__proto__', '']) await assert.rejects(f.search({ ...args, kind }, 'u'));
  await assert.rejects(f.search(args, null));
  assert.equal(f.calls.length, 0);
  await assert.rejects(f.search(args, 'u'), /budget/);
  assert.deepEqual(f.calls.map(c => c.path), ['inspect']);
});

test('parallel duplicate requests share a run, manual refresh gets fresh data, daily limit is isolated by user', async () => {
  const f = fake();
  await Promise.all([f.search(args, 'u'), f.search(args, 'u')]);
  assert.equal(f.calls.length, 2);
  await f.search(args, 'u');
  await assert.rejects(f.search(args, 'u'), /limit/);
  await f.search(args, 'other');
  assert.equal(f.calls.filter(c => c.path === 'run').length, 3);
});

test('failed providers are not presented as successful empty searches', async () => {
  for (const run of [{ status: 'FAILED' }, { ...completed, providerResponse: { httpStatus: 429 } }])
    await assert.rejects(fake({ run }).search(args, 'u'), /usable/);
});

test('keeps distinct offers, drops unsafe sources, and never invents a price', () => {
  const rows = normalize([shoe, { ...shoe, source: 'Alternative' }, { title: 'Unknown', link: 'javascript:alert(1)', rating: 10 }], 'shopping');
  assert.equal(rows.length, 3);
  assert.equal(rows[2].price, '');
  assert.equal(rows[2].rating, undefined);
  assert.equal(rows[2].url, undefined);
  assert.match(normalize([{ title: 'Music', product_id: 'com.example' }], 'apps')[0].url, /play.google.com/);
});

test('planner and refresh retain the research intent and market', () => {
  const userMessage = 'Find me these shoes at the lowest price';
  // A search is read, not used: its results go to the board without an app plan.
  assert.equal(wantsPlan({ kitIds: selectKits(userMessage), userMessage }), false);
  assert.ok(wantsPlan({ kitIds: selectKits('make me a budget tracker'), userMessage: 'make me a budget tracker' }));
  assert.match(planBlock({ research: ['verify size'] }), /verify size/);
  const instruction = refreshInstruction({ live_sources: [{ tool: 'research', input: args }] });
  assert.match(instruction, /"country":"IN"/);
  assert.match(instruction, /shopping/);
});

test('validated board binds original records on create and replaces them on edit without model transcription', async t => {
  const turn = researchTurn(null, 'u', fake());
  const { payload } = await turn.lookup(args);
  const code = 'root = Stack([' + payload.display + '])';
  assert.throws(() => turn.bindNew('root = Stack([])'), /live source/);
  assert.throws(() => turn.bind('LiveResults("unknown")'));
  assert.throws(() => turn.bind('LiveResults($fake)'));
  assert.equal(validateOpenUi(code, {}).ok, true);
  const row = { id: 'b', design_system_snapshot: {}, editable: false };
  t.mock.method(db, 'query', async (sql, values) => {
    if (sql.includes('UPDATE artifacts SET title')) row.sections = JSON.parse(values[3]);
    if (sql.includes('UPDATE artifacts SET sections')) row.sections = JSON.parse(values[0]);
    return { rows: [{ ...row }] };
  });
  const opts = { userId: 'u', sessionId: 's', designSystem: {}, check: validateOpenUi, emit() {}, bindResearch: turn.bind };
  const { artifact } = await startBoard(opts).finish({ code, title: 'Offers', editable: false });
  assert.equal(artifact.sections[0].research[payload.ref].items[0].price, shoe.price);
  assert.match(boardContext(artifact), /Trainer/);
  const next = researchTurn(artifact, 'u', fake());
  const replacement = await next.lookup(args);
  const edit = { op: 'replace', section: artifact.sections[0].id, old: payload.ref, new: replacement.payload.ref };
  const result = await editBoard({ ...opts, board: artifact, bindResearch: next.bind, input: { edits: [edit] } });
  assert.ok(result.ok, result.errors?.join());
  assert.deepEqual(Object.keys(result.artifact.sections[0].research), [replacement.payload.ref]);
});

const { presentResults } = require('../src/services/webTools');
test('Monid map and player fields survive conversion for existing generated boards', async () => {
  const videos = fake({ run: { ...completed, output: { video_results: [{
    video_id: 'Ab123456789', channel: { name: 'Studio' }, title: 'A film', thumbnail: 'https://example.org/t.jpg', published_date: 'Yesterday',
  }] } } });
  const v = await videos.search({ kind: 'videos', query: 'film' }, 'u');
  assert.equal(v.via, 'Monid · Litescrape');
  assert.deepEqual(presentResults(v).payload.videos[0], {
    title: 'A film', channel: 'Studio', thumbnail: 'https://example.org/t.jpg', url: 'https://www.youtube.com/watch?v=Ab123456789', published: 'Yesterday',
  });
  const places = fake({ run: { ...completed, output: { local_results: [{
    title: 'Café', place_id: 'Ch123', gps_coordinates: { latitude: 12.97, longitude: 77.64 },
    address: 'Bengaluru', thumbnail: 'https://example.org/p.jpg', reviews: 47, rating: 4.6,
  }] } } });
  const p = await places.search({ kind: 'places', query: 'café' }, 'u');
  assert.equal(places.calls[1].body.input.type, 'search');
  const place = presentResults(p).payload.places[0];
  assert.equal(place.lat, 12.97);
  assert.equal(place.lng, 77.64);
  assert.equal(place.ratingCount, 47);
  assert.equal(place.photo, 'https://example.org/p.jpg');
  assert.match(place.mapsUrl, /Ch123/);
});

test('nested app listings and search shortcuts are distinct from merchant links', async () => {
  const apps = fake({ run: { ...completed, output: { organic_results: [{ items: [{ title: 'Player', author: 'Studio', product_id: 'com.example' }] }] } } });
  const out = await apps.search({ kind: 'apps', query: 'player' }, 'u');
  assert.equal(out.items[0].source, 'Studio');
  const item = normalize([{ title: 'Trainers', source: 'Shoe shop' }], 'shopping')[0];
  assert.match(item.searchUrl, /Shoe%20shop/);
  assert.equal(item.url, undefined);
});

test('an outage routes a known market to a price-checked, one-page shopping search', async () => {
  const requests = [];
  const f = createResearch({ env, request: async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    const backup = body.provider === 'dataforseo';
    if (url.endsWith('/inspect')) return Response.json({
      ...body, method: backup ? 'POST' : 'GET', metrics: { status: backup ? 'healthy' : 'outage' },
      price: { type: 'PER_CALL', amount: { currency: 'USD', value: 0.002 } },
    });
    return Response.json({ ...completed, output: [{ items: [{
      type: 'google_shopping_serp', title: 'Shoes', price: 2599, currency: 'INR', seller: 'Merchant',
      product_rating: { value: 4.2 }, shopping_url: 'https://google.co.in/search?q=shoes',
    }] }] });
  } });
  const result = await f.search(args, 'u');
  assert.deepEqual(requests[2], { provider: 'dataforseo', endpoint: '/google-shopping/products', input: {
    body: { keyword: args.query, location_name: 'India', language_code: 'en', depth: 12 },
  } });
  assert.equal(result.items[0].price, '₹2,599');
  assert.equal(result.items[0].rating, 4.2);
});

test('per-result or unverified pricing cannot start a paid run', async () => {
  const f = createResearch({ env, request: async (url, init) => {
    assert.ok(url.endsWith('/inspect'));
    return Response.json({ ...JSON.parse(init.body), price: { type: 'PER_RESULT', amount: 0.001, currency: 'USD' } });
  } });
  await assert.rejects(f.search(args, 'u'), /budget/);
});

test('shopping continuation advances the provider once, avoids repeating store lookups and validates offsets', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...shoe, title: 'Trainer ' + i }));
  const service = fake({ fields: { queryParams: {} }, run: { ...completed, output: { shopping_results: rows } } });
  for (const nextBatch of [{}, {start:0}, {start:13}, {start:1008}, {start: '12'}, {amazonPage:1}, {amazonPage:2.5}])
    await assert.rejects(service.lookup({ ...args, nextBatch }, 'user'), /Invalid shopping page/);
  assert.equal(service.calls.length, 0);
  const result = await service.lookup({ ...args, nextBatch: {start:12, amazonPage:2} }, 'user');
  assert.deepEqual(service.calls.map(c => c.path), ['inspect','run']);
  assert.deepEqual(service.calls[1].body.input.queryParams, { q:args.query, gl:'in', num:12, start:12 });
  assert.deepEqual(result.nextBatch, { start:24, amazonPage:2 });
  const tail = fake({ fields: { queryParams: {} } });
  const partial = await tail.lookup({ ...args, nextBatch:result.nextBatch }, 'user');
  assert.deepEqual(partial.nextBatch, { amazonPage:2 });
  const final = await tail.lookup({ ...args, nextBatch:partial.nextBatch }, 'user');
  assert.deepEqual(tail.calls.at(-1).body.input.queryParams, { k:args.query, amazon_domain:'amazon.in', page:2 });
  assert.equal(final.nextBatch, null);
});

test('combined listings remain pageable without inflating model context', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...shoe, title: 'Trainer ' + i }));
  const organic_results = Array.from({ length: 15 }, (_, i) => ({ ...shoe, title:'Amazon trainer '+i, asin:String(1000000000+i) }));
  const service = fake({ fields: { queryParams: {} }, run: { ...completed, output: { shopping_results: rows, organic_results } } });
  const turn = researchTurn(null, 'user', service);
  const { payload } = await turn.lookup(args);
  const snapshot = turn.bind(payload.display)[payload.ref];
  assert.equal(snapshot.items.length, 27);
  assert.deepEqual(snapshot.nextBatch, {start:12, amazonPage:2});
  assert.equal(payload.count, 27);
  assert.equal(payload.items.length, 12);
  assert.ok(!('nextBatch' in payload));
});
