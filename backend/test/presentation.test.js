const test = require('node:test');
const assert = require('node:assert/strict');
const { presentationHint } = require('../src/services/presentation');
const { planBlock } = require('../src/services/appPlanner');
const { validateOpenUi } = require('../src/services/openuiValidator');
const { libraryPrompt } = require('../src/generated/openui-spec.json');

test('advice follows the requested reading task without extra calls', () => {
  for (const [request, expected] of [
    ['Top 10 teams by points', /bars/],
    ['Compare the two proposals', /tradeoff/],
    ['Monthly revenue over time', /date order/],
    ['Show market share', /denominator/],
    ['Show the top 20 in a table', /DataGrid/],
    ['Explain refraction', /worked example/],
    ['Build a calculator', /changing result/],
    ['Create a quiz', /reverse/],
    ['Explain briefly', /compact/],
  ]) {
    const hint = presentationHint(request);
    assert.match(hint, expected);
    assert.ok(hint.length < 340);
  }
  assert.equal(presentationHint('Hello'), '');
  assert.match(presentationHint('compare phones', { liveResults: true }), /results panel/);
  assert.match(presentationHint('Change the filter', { continuing: true }), /selection/);
  assert.equal(presentationHint('Create a quiz', { planned: true }), '');
  assert.match(planBlock({ firstView: 'Net revenue beside the date range' }), /Net revenue/);
});

test('open-ended data questions use measured shape, never untrusted source strings', () => {
  const schema_json = {
    columns: [{ name: 'date', type: 'DATE' }, { name: 'amount', type: 'DOUBLE' }, { name: 'private', type: 'VARCHAR' }],
    profile: { date: { distinct: 8 }, private: { distinct: 5 } },
  };
  const ask = () => presentationHint('Summarize my CSV', { csvSources: [{ schema_json }] });
  assert.match(ask(), /date order/);
  schema_json.profile.date.distinct = 1;
  assert.match(ask(), /bars/);
  assert.doesNotMatch(ask(), /private/);
  schema_json.columns[1].name = 'customer_id';
  assert.doesNotMatch(ask(), /bars/);
});

test('model and validator agree on responsive layouts and chart inputs', () => {
  assert.match(libraryPrompt, /Columns\(panels:/);
  assert.match(libraryPrompt, /Details\(label:/);
  assert.match(libraryPrompt, /Chart\(kind: "bars"/);
  assert.doesNotMatch(libraryPrompt, /at least four body sections|at least six items/);
  const check = part => validateOpenUi('root = Stack([Box([' + part + '])])', {});
  for (const part of [
    'Columns([Txt("A"),Txt("B")], "wide-right")',
    'Columns([Txt("A"),Txt("B"),Txt("C")])',
    'Details("Method", [Txt("Procedure")])',
    'Chart("bars", [{label:"Profit",value:-2},{label:"Revenue",value:20}])',
    'Chart("donut", [{label:"A",value:6},{label:"B",value:4}])',
  ]) assert.deepEqual(check(part).errors, [], part);
  for (const part of [
    'Columns([Txt("A")])',
    'Columns([Txt("A"),Txt("B"),Txt("C")],"wide-left")',
    'Details(" ", [Txt("Data")])', 'Details("Notes", [])',
    'Chart("bars", [{label:"",value:4}])',
    'Chart("line", [{label:"May",value:6}])',
    'Chart("donut", [{label:"A",value:-1},{label:"B",value:7}])',
  ]) assert.equal(check(part).ok, false, part);
});
