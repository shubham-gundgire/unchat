const test = require('node:test');
const assert = require('node:assert/strict');
const { relevantOffers, shoppingSearch } = require('../src/services/shopping');
const { review, checkClaims } = require('../src/services/evidenceReview');
const { researchTurn } = require('../src/services/research');
const { editBoard } = require('../src/services/boards');
const { validateOpenUi } = require('../src/services/openuiValidator');

const args = {kind:'shopping', country:'IN', query:'Nike Pegasus 41 black UK 8'};
const offer = (title, amount) => ({id:title, title, source:'Shop', price:'₹' + amount, amount});
const correct = offer('Nike Pegasus 41 Black UK Size 8', 7000);
const missing = offer('Nike Pegasus 41 Black', 2000);
const wrong = offer('Nike Pegasus 41 Black UK 8.5', 3000);
const snapshot = {...args, searchId:'shoes', via:'Monid', items:[correct, missing]};

test('catalogue and marketplace filter conflicts before preview, then prioritize candidates across feeds',async () => {
  const previews = [];
  const result = await shoppingSearch({
    search: async ({kind}) => ({...args,items:kind==='web' ? [] : [wrong,correct]}),
    amazon: async () => ({...args,items:[missing,offer('Nike Pegasus 40 Black UK 8',1000)]}),
  },args,'user',p=>previews.push(p));
  assert.deepEqual(result.items,[correct,missing]);
  assert.deepEqual(previews.flatMap(p=>p.items).map(i=>i.amount).sort(),[2000,7000]);
  assert.equal(review(result).lowestListed.price,correct.price);
  assert.equal(review(result).unconfirmed,1);
});

test('unknown size systems and multiple sizes remain leads without a lowest-price claim', () => {
  for (const title of ['Nike Pegasus 41 black US 8','Nike Pegasus 41 black UK 8 UK 9','Nike Pegasus 41 black UK 8-10','Nike Pegasus 41 UK 8']) {
    const candidate = offer(title,4000);
    assert.deepEqual(relevantOffers(args.query,[candidate]),[candidate]);
    assert.equal(review({...args,items:[candidate]}).lowestListed,undefined);
  }
  assert.equal(review({...args,items:[offer('Nike Pegasus 41 Black 8 UK',6500)]}).priced,1);
  const small = offer('Nike Pegasus 41 Black UK 8.5', 2000);
  assert.deepEqual(relevantOffers(args.query+'.5',[correct, small]), [small]);
});

test('phone generation, trim, colour, capacity and condition are separate constraints', () => {
  const galaxy = offer('Samsung Galaxy S24+ 256GB', 70000);
  assert.deepEqual(relevantOffers('Samsung Galaxy S24 Plus', [galaxy,offer('Samsung Galaxy S24',49000)]),[galaxy]);
  const query = 'iPhone 15 Pro 256 GB grey';
  const right = offer('Apple iPhone 15 Pro Gray 256GB', 60000);
  const renewed = offer('Renewed iPhone 15 Pro Gray 256GB', 38000);
  const options = [renewed, right, ...['15 Pro Max 256GB Grey','14 Pro 256 GB grey','15 Pro 128GB grey',
    '15 Pro 256GB gold','15 Pro 256GB grey screen protector'].map(t=>offer('iPhone '+t,1000))];
  assert.deepEqual(relevantOffers(query,options),[right]);
  assert.deepEqual(relevantOffers('Renewed '+query,[renewed]),[renewed]);
});

test('price guard rejects unsupported variants, instalments, ranges, conflicting amounts and unrelated panels', () => {
  const list = [correct,missing,wrong,{...correct,price:'₹500/month',amount:500},
    {...correct,price:'₹4000 – ₹8000',amount:4000},{...correct,price:'₹5500',amount:50}];
  const shopping = {...args,items:list};
  const bound = {shopping,outing:{kind:'outing',items:[offer('Meal',900)]}};
  assert.equal(review(shopping).priced,1);
  for (const amount of [2000,3000,500,4000,8000,5500,900]) {
    assert.throws(()=>checkClaims(bound,'From ₹'+amount),/No attached listing/);
  }
  assert.doesNotThrow(()=>checkClaims(bound,'Listed at INR 7,000'));
  const ca = {...correct,price:'CA$99',amount:99};
  assert.throws(()=>checkClaims({shopping:{...args,items:[ca]}},'USD 99'));
  assert.doesNotThrow(()=>checkClaims({shopping:{...args,items:[ca]}},'CAD 99'));
});

test('cached lookups reuse casing and spacing variations without merging sizes, markets or photos',async () => {
  let calls = 0;
  const turn = researchTurn(null,'u',{lookup:async input=>{calls++;return {...snapshot,...input};}},
    {pictures:[{id:'photo1'},{id:'photo2'}]});
  const [a,b] = await Promise.all([turn.lookup(args),turn.lookup({...args,country:'in',query:'  nike  Pegasus 41 BLACK uk 8 '})]);
  assert.equal(a.payload.ref,b.payload.ref);
  for (const changes of [{country:'us'},{query:args.query+'.5'},{picture:1},{picture:2}]) {
    const result = await turn.lookup({...args,...changes});
    assert.notEqual(result.payload.ref,a.payload.ref);
  }
  assert.equal(calls,5);
});

test('photo refresh without the original image never silently becomes a text-only price recommendation',async () => {
  const board = {sections:[{research:{old:{...snapshot,pictureId:'private-image'}}}]};
  const turn = researchTurn(board,'u',{lookup:async()=>snapshot});
  const { payload } = await turn.lookup(args);
  assert.equal(payload.review.lowestListed,undefined);
  assert.ok(!JSON.stringify(payload).includes('private-image'));
  assert.throws(()=>turn.bindNew(payload.display,{say:'Buy for ₹7000'}),/No attached listing/);
});

test('edits and state changes recheck prices against saved listings without another provider call',async () => {
  const code = 'root = Stack([Txt("Budget ₹9000"),LiveResults("saved")])';
  const board = {sections:[{id:'one',code,research:{saved:snapshot}}]};
  const turn = researchTurn(board,'u',{});
  assert.doesNotThrow(()=>turn.checkEdit(board.sections,{say:'Listed at ₹7000'}));
  assert.throws(()=>turn.checkEdit(board.sections,{state:[{value:'From ₹2000'}]}), /No attached listing/);
  assert.throws(()=>turn.checkEdit(board.sections,{say:'Only ₹9000'}), /No attached listing/);
  const outcome = await editBoard({board,bindResearch:turn.bind,checkResearch:turn.checkEdit,check:validateOpenUi,
    input:{edits:[{op:'replace',section:'one',old:'Budget ₹9000',new:'Now ₹2000'}]}});
  assert.equal(outcome.ok,false);
  assert.match(outcome.errors[0], /No attached listing/);
});
