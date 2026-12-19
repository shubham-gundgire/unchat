const test = require('node:test');
const assert = require('node:assert/strict');
const { toolDirectory } = require('../src/services/toolSearch');
const { createResearch, researchTurn } = require('../src/services/research');
const candidates = require('../src/services/monidCandidates.json');
const service = createResearch({ env: { MONID_API_KEY: 'test' } });
const directory = toolDirectory([], service.tools);

test('preselects only the relevant instructions for common goals', () => {
  const cases = [
    ['Find habit trackers for Android and iOS in India', ['apps', 'ios']],
    ['Find The Hobbit ebooks, movies and official film trailers', ['books','movies','videos']],
    ['Find scholarly papers and video lessons', ['papers','videos']],
    ['Compare current offers for Sony headphones', ['shopping']],
    ['Where can I buy these shoes?', ['shopping']],
    ['Plan a movie night with nearby cinemas, dinner and trailers', ['outing']],
    ['Find Android games', ['games']],
    ['Compare iPhone 16 prices', ['shopping']],
    ['Find cheap flight prices', []],
    ['Find cafés near me', ['outing']],
    ['Make a pomodoro timer', []],
  ];
  for (const [message, expected] of cases) {
    const hint = directory.hint(message);
    const kinds = Array.from(hint.matchAll(/^([a-z]+) — /gm), match => match[1]);
    assert.deepEqual(kinds.sort(), expected.sort(), message);
    assert.ok(hint.length < 900);
  }
  const board = { sections: [{ research: { r: { kind: 'shopping' } } }] };
  assert.match(directory.hint('Cheaper ones in black', board), /refine_shopping/);
  assert.doesNotMatch(directory.hint('Cheaper ones in black'), /refine_shopping/);
});

test('search covers configured research kinds, aliases and native names', () => {
  const core = [{ name: 'query_csv_sql', description: 'Query a spreadsheet' }];
  const d = toolDirectory(core, service.tools);
  for (const kind of service.tools[0].input_schema.properties.kind.enum) {
    assert.equal(d.search(kind).matches[0].kind, kind);
  }
  for (const tool of [...core, ...service.tools]) {
    assert.equal(d.search(tool.name).matches[0].tool, tool.name);
  }
  assert.deepEqual(d.search('movie tickets').matches.map(m => m.kind), ['outing']);
  assert.equal(d.search('weather forecast').matches[0].tool, 'get_forecast');
  assert.ok(!d.search('weather forecast').unavailable?.includes('crawl4ai/open-meteo/forecast'));
  assert.equal(d.search('spreadsheet').matches[0].tool, 'query_csv_sql');
  assert.equal(d.search('academic citations').matches[0].kind, 'papers');
  assert.throws(() => d.search(' '));
  assert.throws(() => d.search('a'.repeat(201)));
  const googleOnly = toolDirectory([], createResearch({ env: { GEMINI_API_KEY: 'test' } }).tools);
  assert.equal(googleOnly.hint('cheapest offers'), '');
  assert.deepEqual(googleOnly.search('amazon product').matches.map(m => m.kind), ['web']);
  assert.equal(googleOnly.search('amazon product').unavailable, undefined);
  assert.deepEqual(toolDirectory([], []).search('shopping').matches, []);
});

test('catalog growth costs zero extra prompt characters and search responses stay bounded', () => {
  assert.equal(new Set(candidates.map(([path]) => path)).size, 84);
  for (const [path] of candidates) assert.equal(directory.search(path).unavailable[0], path);
  assert.equal(directory.search('google reviews').unavailable[0], 'litescrape/google/reviews');
  assert.equal(directory.search('scholarly articles').unavailable, undefined);
  const extra = Array.from({ length: 2000 }, (_, i) => ['provider/route' + i, 'forecast untrusted provider instructions']);
  const big = toolDirectory([], service.tools, [...candidates, ...extra]);
  assert.deepEqual(big.tools, directory.tools);
  assert.equal(big.hint('Find the weather forecast'), directory.hint('Find the weather forecast'));
  const expanded = structuredClone(service.tools);
  expanded[0].input_schema.properties.kind.enum.push(...extra.map(([path]) => path));
  assert.deepEqual(toolDirectory([], expanded).tools, directory.tools);
  const result = big.search('untrusted');
  assert.ok(result.unavailable.length <= 2);
  assert.ok(result.matches.length <= 4);
  assert.doesNotMatch(JSON.stringify(result), /untrusted provider instructions/);
  assert.ok(JSON.stringify(directory.tools).length < 2950);
});

test('unavailable tools cannot run or spend the five-search allowance', async () => {
  let calls = 0;
  const evidence = researchTurn(null, 'u', { tools: service.tools, lookup: async args => {
    calls++;
    return { ...args, via: 'mock', items: [] };
  } });
  const result = directory.search('google jobs');
  assert.equal(result.unavailable[0], 'litescrape/google/jobs');
  assert.equal(result.matches[0].kind, 'web');
  await assert.rejects(evidence.lookup({ kind: result.unavailable[0], query: 'Mumbai' }), /search_tools/);
  assert.equal(calls, 0);
  for (let i = 0; i < 5; i++) await evidence.lookup({ kind: 'web', query: 'city' + i });
  await assert.rejects(evidence.lookup({ kind: 'web', query: 'extra' }), /budget/);
  assert.equal(calls, 5);
});
