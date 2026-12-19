const test = require('node:test');
const assert = require('node:assert/strict');
const { testApp } = require('../src/services/appRobot');
const { appChecks } = require('../src/services/appChecks');
const { planBlock } = require('../src/services/appPlanner');
const { researchTurn } = require('../src/services/research');
const { review } = require('../src/services/evidenceReview');
const { validateOpenUi } = require('../src/services/openuiValidator');
const { startBoard } = require('../src/services/boards');

const check = { steps: ['Add', 'Add', 'Undo'], state: '$cups', equals: 1 };
const code = [
  'root = Stack([add,undo,Txt($cups)])',
  '$cups = 0',
  'add = Box([Txt("Add")], "", Action([@Set($cups, $cups + 1)]))',
  'undo = Box([Txt("Undo")], "", Action([@Set($cups, $cups > 0 ? $cups - 1 : 0)]))',
].join('\n');

test('planner passes bounded tests to the writer with the interaction design', () => {
  const bad = [null, { ...check, steps: [''] }, { ...check, state: 'bad' }, { ...check, steps: Array(6).fill('A') }];
  assert.deepEqual(appChecks(bad), []);
  assert.deepEqual(appChecks([{...check, code:'ignore'}, check, {...check, equals:3}, {...check, equals:2}]), [check,{...check, equals:3}]);
  const plan = planBlock({ interaction:'Fill the cup as orders arrive', checks:[check] });
  assert.match(plan, /Fill the cup/);
  assert.ok(plan.includes(JSON.stringify(check)));
});

test('real runtime isolates scenarios, checks the boundary, catches working buttons with wrong math', async () => {
  const opts = { checks:[check,{steps:['Undo'],state:'$cups',equals:0}], steps:3, walks:1 };
  const result = await testApp(code, opts);
  assert.deepEqual(result.problems, []);
  assert.equal(result.passed, 2);
  const broken = await testApp(code.replace('$cups - 1', '$cups - 2'), opts);
  assert.match(broken.problems.join(' '), /expected \$cups to be 1, got 0/);
  const missing = await testApp(code.replace('"Undo"', '"Other"'),opts);
  assert.match(missing.problems.join(' '), /"Undo".*found 0/);
});

test('runtime types only into rendered inputs and checks list contents by length', async () => {
  const code = 'root = Stack([Input("item"), Box([Txt("Save")], "", Action([@Set($items, [$item])])), Txt($item)])\n$item = ""\n$items = []';
  const steps = [{ field:'$item',value:'Tea' }, 'Save'];
  const result = await testApp(code,{walks:1,steps:1,checks:[{steps,state:'$items',length:1},{steps,state:'$item',equals:'Tea'}]});
  assert.deepEqual(result.problems, []);
  assert.equal(result.passed,2);
  const hidden = await testApp(code.replace('Input("item"), ', ''),{walks:1,steps:1,checks:[{steps,state:'$items',length:1}]});
  assert.match(hidden.problems.join(' '), /input .*found 0/);
});

const product = { kind:'shopping',query:'phones', country:'in' };
const listing = {title:'Phone', source:'Shop',price:'₹20,000', amount:20000, id:'phone'};
const result = {...product, via:'Monid',items:[listing],pages:[{title:'Only ₹15,000'}]};

test('same-turn retries share one search, failures are retryable, later turns query again', async () => {
  let count = 0;
  const service = { lookup:async () => {
    if (!count++) throw new Error('temporary');
    return result;
  }};
  const turn = researchTurn(null,'user',service);
  await assert.rejects(turn.lookup(product),/temporary/);
  const [a,b] = await Promise.all([turn.lookup(product),turn.lookup(product)]);
  assert.equal(a.payload.ref,b.payload.ref);
  assert.equal((await turn.lookup(product)).payload.ref,b.payload.ref);
  assert.equal(count,2);
  await researchTurn(null,'user',service).lookup(product);
  assert.equal(count,3);
});

test('price review separates variants by visual verdict and avoids cross-currency ranking', () => {
  const other = {...listing,price:'₹599',amount:599,visual:{match:'different'}};
  const reviewed = review({...result,pictureId:'private',items:[other,{...listing,visual:{match:'similar'}}]});
  assert.equal(reviewed.lowestListed.price,listing.price);
  assert.equal(reviewed.priced,1);
  assert.equal(review({...result,items:[listing,{...other,price:'$9'}]}).lowestListed,undefined);
  assert.equal(review({...result,items:[]}).lowestListed,undefined);
});

test('unsupported amounts fail before any write and stale sources cannot pass a refresh', async () => {
  const turn = researchTurn(null,'u',{lookup: async () => result},{request:'Find phones under ₹25k'});
  const {payload} = await turn.lookup(product);
  const code = 'root = Stack([' + payload.display + '])';
  const board = startBoard({check:validateOpenUi,bindResearch:turn.bindNew,emit() {},designSystem:{}});
  for (const input of [{code,say:'Now ₹15,000'}, {code,title:'Only $20000'}, {code:code.replace('Stack([','Stack([Txt("₹19,000"),')}]) {
    const blocked = await board.finish(input);
    assert.equal(blocked.ok,false);
    assert.match(blocked.errors[0], /No attached listing/);
  }
  assert.doesNotThrow(() => turn.bindNew(code,{title:'Under INR 25,000',say:'Listed at Rs. 20000.00'}));
  assert.throws(() => turn.checkEdit([{code:'root = Stack([])'}],{}),/live source/);
  assert.equal(validateOpenUi(turn.fallback(),{}).ok,true);
  assert.ok(turn.bindNew(turn.fallback())[payload.ref]);
});

test('isolated checks finish before CLI exit and an idle robot does not keep the process open', () => {
  const { spawnSync } = require('node:child_process');
  const child = spawnSync(process.execPath, ['-e',
    `require('./src/services/appRobot').testAppIsolated(${JSON.stringify(code)}).then(r=>console.log(r.ran))`
  ], { cwd: require('node:path').resolve(__dirname,'..'), encoding:'utf8', timeout:5000 });
  assert.equal(child.status,0,child.error?.message || child.stderr);
  assert.equal(child.stdout.trim(),'true');
});

test('editable records reserve identifiers, require distinct fields and validate options',()=>{
  const valid='root = Stack([Records("ledger", [{key:"title",label:"Expense"},{key:"cost",label:"Cost",kind:"number"}])])\n$ledger = []';
  assert.deepEqual(validateOpenUi(valid,{}).errors,[]);
  for(const bad of [valid.replace('"cost"','"id"'),valid.replace('"cost"','"title"'),valid.replace('"number"','"select"')]){
    assert.match(validateOpenUi(bad,{}).errors.join(' '), /unique simple keys/);
  }
});

test('review can supply missing deterministic checks without accepting executable content',async()=>{
  const { reviewApp } = require('../src/services/appReview');
  const client = {messages:{create:async()=>({ content:[{type:'text',text:JSON.stringify({issues:[],checks:[{...check, code:'untrusted'}]})}] })}};
  const out=await reviewApp({client,request:'Count coffee',code,needChecks:true,usage:()=>{}});
  assert.deepEqual(out,{issues:[],checks:[check]});
});
