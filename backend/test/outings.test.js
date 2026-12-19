const test = require('node:test');
const assert = require('node:assert/strict');
const { outingInputs, outingSearch, publicPlan } = require('../src/services/outings');
const { normalize, researchTurn } = require('../src/services/research');
const { cleanBoardState, stateAfterEdit } = require('../src/services/boardState');

const args = { kind: 'outing', query: 'Koramangala', country: 'IN', outing: {
  stops: ['cinemas', 'cafés'], days: 2, listings: 'movie times', videos: 'trailers',
} };
const venue = id => ({ id, title: 'Venue ' + id, lat: 13, lng: 77, url: 'https://example.org/' + id });
test('rejects invalid outings before contacting providers', async () => {
  for (const bad of [{days: 8}, {days: 0}, {days: 1.5}, {stops: []}, {stops: [' ']},
    {stops: ['a','b','c','d']}, {listings: 'https://example.org'}, {videos: 'person@example.org'}]) {
    assert.throws(() => outingInputs({ ...args, outing: { ...args.outing, ...bad } }));
  }
  assert.throws(() => outingInputs({ ...args, country: 'IND' }));
  await assert.rejects(outingSearch({}, args, ''), /Sign in/);
  assert.deepEqual(outingInputs({ ...args, outing: {stops: ['café',' café '], checkout: true} }).outing,
    { stops: ['café'], days: 1 });
});

test('starts related searches together, keeps visit order and returns partial results', async () => {
  const calls = [], previews = [];
  const waiting = Promise.withResolvers();
  const pending = outingSearch({ async search(input, user) {
    calls.push([input.kind, input.query, input.country, user]);
    if (input.kind === 'videos') throw new Error('Unavailable');
    if (input.kind === 'web') return { via: 'Web', items: [venue('page')] };
    if (input.query.startsWith('cinemas')) await waiting.promise;
    const id = input.query.startsWith('cinemas') ? 'a' : 'b';
    return { via: 'Maps', items: [{...venue(id), hours: {monday:'9–5', other: 'ignore'}}, venue('same'),
      { ...venue('bad'), lat: 91 }, { ...venue('zero'), lat: 0, lng: 0 }] };
  } }, args, 'alice', data => previews.push(data));
  assert.deepEqual(calls, [
    ['places', 'cinemas in Koramangala', 'in', 'alice'], ['places', 'cafés in Koramangala', 'in', 'alice'],
    ['web', 'movie times Koramangala', 'in', 'alice'], ['videos', 'trailers', 'in', 'alice'],
  ]);
  waiting.resolve();
  const result = await pending;
  assert.match(previews[0].query, /^cafés/);
  assert.deepEqual(result.items.map(p => p.id), ['a','same','b']);
  assert.deepEqual(result.items[0].hours, {monday:'9–5'});
  assert.deepEqual(result.unavailable, ['Videos']);
  assert.equal(result.pages.length, 1);
  assert.equal(result.via, 'Maps + Web');
  await assert.rejects(outingSearch({search: async () => ({items: []})}, args, 'alice'), /No usable/);
});

test('binds full venue records to the board and limits model data', async () => {
  const items = normalize([{title:'Café', place_id:'CAFE', gps_coordinates:{latitude:13,longitude:77},
    operating_hours:{friday:'10 to 6'}, thumbnail:'https://example.org/a.jpg'}], 'places');
  const service = {lookup: (input, user, preview) => outingSearch({search: async () => ({items, via:'Maps'})}, input, user, preview)};
  const turn = researchTurn(null, 'alice', service);
  const input = { ...args, outing:{stops:['café']} };
  const {payload} = await turn.lookup(input);
  assert.equal(payload.items[0].image, undefined);
  assert.equal(payload.items[0].address, '');
  const bound = turn.bindNew(payload.display)[payload.ref];
  assert.deepEqual(bound.items[0].hours, {friday:'10 to 6'});
  assert.equal(bound.items[0].image, 'https://example.org/a.jpg');
  assert.equal(bound.searchId, (await turn.lookup(input)).payload.searchId);
});

test('only known stops and valid arrival times survive sharing and refresh', () => {
  const snapshot = { ...args, items: [venue('a'),venue('b')] };
  const raw = JSON.stringify([[{id:'a',time:'09:20',extra:'private'},{id:'unknown'}],[{id:'a'},{id:'b',time:'25:30'}]]);
  const state = cleanBoardState({abcdef: { $route_123: {value: raw}, $other:'private' }});
  const saved = stateAfterEdit(state, 'abcdef', 'root = LiveResults("old")', 'root = LiveResults("new")');
  assert.equal(saved.abcdef.$route_123, raw);
  assert.deepEqual(JSON.parse(publicPlan(snapshot, saved.abcdef.$route_123)), [[{id:'a', time:'09:20'}],[{id:'b'}]]);
  for (const invalid of [null,'null','[]','invalid','[[],1]','[[1,2,3,4,5,6],[]]'])
    assert.equal(publicPlan(snapshot, invalid), undefined);
});
