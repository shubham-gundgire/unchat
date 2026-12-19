const test = require('node:test');
const assert = require('node:assert/strict');
const { validateOpenUi } = require('../src/services/openuiValidator');
const { selectKits, loadKits } = require('../src/services/kits');
const { testApp, isApp } = require('../src/services/appRobot');
const deck = 'StoryDeck("stage", [{title:"Plan",detail:"Choose a route"}, {title:"Go",detail:"See the map"}], "Step")';
const range = 'RangeLens("limit", [10,20,20,50], "Duration", "min")';
const reveal = 'ImageReveal("https://example.org/a", "https://example.org/b", "Early", "Late")';
const wrap = component => 'root = Stack([' + component + '])';

test('agent selects and validates all three interactive visuals', () => {
  for (const term of ['interactive step-by-step walkthrough', 'histogram', 'before and after']) {
    assert.ok(selectKits(term).includes('visuals'));
  }
  const signatures = loadKits(['visuals']);
  for (const item of [deck, range, reveal]) {
    assert.ok(signatures.includes(item.split('(')[0]+'('));
    assert.deepEqual(validateOpenUi(wrap(item),{}).errors, []);
  }
});

test('rejects private images, invalid control names, empty chapters and unusable ranges', () => {
  for (const invalid of [
    reveal.replace('https://example.org/a','file:///example'),
    reveal.replace('example.org/a','example.org/api/media/picture/secret'),
    reveal.replace('example.org/a','example.org/b'),
    deck.replace('"stage"','"$stage"'),
    'StoryDeck("stage", [{title:"Hello",detail:"Test"}])',
    range.replace('10,20,20,50','2,2,2'),
  ]) assert.equal(validateOpenUi(wrap(invalid),{}).ok,false,invalid);
});

test('the robot exercises chapter selection and the histogram as numeric controls',async () => {
  const code = wrap([deck,range,'Txt("Page " + $stage)','Txt("Duration " + $limit)'].join(', ')) + '\n$stage = 0\n$limit = 50';
  assert.equal(isApp(code),true);
  const checks = [
    {steps:[{field:'$stage',value:1}],state:'$stage',equals:1},
    {steps:[{field:'$limit',value:20}],state:'$limit',equals:20},
  ];
  const result = await testApp(code,{checks,steps:5,walks:1});
  assert.deepEqual(result.problems,[]);
  assert.equal(result.controls,2);
  assert.equal(result.passed,2);
});
