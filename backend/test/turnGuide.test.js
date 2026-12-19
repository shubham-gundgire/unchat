const test = require('node:test');
const assert = require('node:assert/strict');
const { turnGuide } = require('../src/services/turnGuide');
const { requestedStarter } = require('../src/seeds/starterApps');
const { wantsPlan } = require('../src/services/appPlanner');
const { forecastIntent } = require('../src/services/forecast');

test('named app requests accept natural phrasing while preserving custom requirements', () => {
  for (const [message, id] of [
    ['Can you build me a chess game against the AI?', 'chess'],
    ['Let’s play tic-tac-toe with you!', 'tic-tac-toe'],
    ['I want to play a game of Sudoku.', 'sudoku'],
    ['Please open a drum machine', 'groovebox'],
    ['Launch the Pomodoro timer app', 'focus-timer'],
    ['Make a bill splitter', 'split-bills'],
    ['Could you open the graphing calc, please?', 'graphing-calc'],
    ['Build a weather app', 'lilac-weather'],
  ]) assert.equal(requestedStarter(message)?.id, id, message);
  for (const message of ['Play chess against a friend', 'How do I play chess?', 'Make a timer for 45 seconds',
    'Build Sudoku with a hint penalty', 'Build chess with a clock', 'What is the weather?', 'Create flashcards from my report'])
    assert.equal(requestedStarter(message), undefined, message);
});

test('a report and a single question get different instructions over the same files', () => {
  const csvSources = [{}, {}, {}];
  const dash = turnGuide('Make an interactive dashboard with a category filter', {csvSources});
  assert.match(dash.hint, /create_artifact.*dashboard/);
  assert.match(dash.hint, /join keys/);
  assert.ok(dash.kits.includes('forms'));
  assert.match(turnGuide('Sales for November in chat', {csvSources}).hint, /query-bound/);
  assert.match(turnGuide('Summarize both reports', {docSources:[{},{}]}).hint, /source ranges/);
  assert.doesNotMatch(turnGuide('Tell me a joke').hint, /create_artifact/);
  for (const userMessage of ['Build an interactive dashboard', 'Summarize both reports', 'Ask me a few questions in chat'])
    assert.equal(wantsPlan({kitIds:['apps'],userMessage}), false);
});

test('math, app, URL and preference collection load the appropriate capabilities', () => {
  assert.ok(turnGuide('Solve 7x = 14 and graph both sides').kits.includes('math'));
  assert.ok(turnGuide('Build a two player game', {app:true}).kits.includes('apps'));
  assert.match(turnGuide('Analyze https://example.org').hint,/fetch_url/);
  const form = turnGuide('Ask me about my trip to Paris', {research:true});
  assert.deepEqual(form.kits, ['forms']);
  assert.doesNotMatch(form.hint, /research_plan/);
});

test('a mixed outing cannot terminate after just the weather lookup', () => {
  const message = 'Weather in Mumbai and nearby restaurants with reviews';
  assert.equal(forecastIntent(message).simple, false);
  const guide = turnGuide(message, {research:true});
  assert.ok(guide.kits.includes('research'));
  assert.match(guide.hint, /research_plan/);
  assert.doesNotMatch(turnGuide(message, {research:false}).hint, /research_plan/);
});

test('a dashboard filter includes all raw rows without double counting SQL rollups', () => {
  const { normalizeDashboardFilters } = require('../src/services/dashboardFilters');
  const { validateOpenUi } = require('../src/services/openuiValidator');
  const code = [
    'root = Stack([Choice("kind", ["All","A","B"]), Txt(@Sum(shown.value))])',
    '$kind = "All"',
    'q = Query("query_csv_sql", {sql: "SELECT category, value FROM data"}, {rows: []})',
    'shown = @Filter(q.rows, "category", "==", $kind)',
  ].join('\n');
  const run = rows => normalizeDashboardFilters(code, { 'SELECT category, value FROM data': {rows} });
  assert.equal(run([]), code);
  assert.equal(run([{category:'All'}, {category:'A'}]), code);
  const fixed = run([{category:'A'}, {category:'B'}]);
  assert.match(fixed, /shown = \$kind == "All" \? q.rows : @Filter/);
  assert.deepEqual(validateOpenUi(fixed, {}).errors, []);
  for (const invalid of ['"SELECT " + $kind', '"SELECT \'{kind}\'"']) {
    const verdict = validateOpenUi(code.replace('"SELECT category, value FROM data"', invalid), {});
    assert.match(verdict.errors.join(' '), /SQL is static/);
  }
});
