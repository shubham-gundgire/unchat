const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { loadStarters } = require('../src/seeds/starterApps');
const { starterPreview, createStarterCopy } = require('../src/services/appLibrary');
const { getJwtSecret, requireAuth } = require('../src/middleware/auth');
const { testApp } = require('../src/services/appRobot');

test('signing fails closed and unauthenticated requests cannot select an account', async t => {
  const original = process.env.JWT_SECRET;
  t.after(() => {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });
  delete process.env.JWT_SECRET;
  assert.throws(getJwtSecret, /JWT_SECRET/);
  process.env.JWT_SECRET = ' '.repeat(32);
  assert.throws(getJwtSecret, /JWT_SECRET/);
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  await requireAuth({ headers: { 'x-dev-user': 'person@example.org' } }, res, () => assert.fail('unexpected login'));
  assert.equal(res.code, 401);
});

test('the seed directory contains only the 15 registered programs and each opens a private copy', async () => {
  const dir = join(__dirname, '../src/seeds/starterApps');
  const files = readdirSync(dir).filter(name => !name.startsWith('.') && name !== 'index.js');
  const starters = loadStarters();
  assert.equal(starters.length, 15);
  assert.deepEqual(files.sort(), starters.map(s => (s.id === 'tic-tac-toe' ? 'tictactoe' : s.id) + '.openui').sort());
  for (const starter of starters) {
    const preview = starterPreview(starter).preview;
    assert.equal(preview.sections[0].code, starter.code);
    const writes = [];
    const client = { query: async (sql, params) => {
      writes.push({ sql, params });
      return { rows: [{ id: writes.length }] };
    }};
    const copy = await createStarterCopy(client, 'owner', starter);
    assert.deepEqual(copy, { sessionId: 1, artifactId: 2 });
    assert.equal(writes.length, 3);
    assert.equal(writes[0].params[0], 'owner');
    assert.deepEqual(writes[1].params.slice(0, 3), ['owner', 1, starter.name]);
    assert.equal(JSON.parse(writes[1].params[3])[0].code, starter.code);
    assert.equal(writes[2].params[0], 1);
  }
});

test('starter controls run without cached provider responses', async () => {
  for (const starter of loadStarters()) {
    const result = await testApp(starter.code, { walks: 1, steps: 5 });
    assert.ok(result.ran && result.presses > 0, starter.name);
    assert.deepEqual(result.problems, [], starter.name);
  }
});
