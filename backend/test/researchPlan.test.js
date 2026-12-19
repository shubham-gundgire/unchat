const test = require('node:test');
const assert = require('node:assert/strict');
const { createResearch, researchTurn } = require('../src/services/research');
const { boardMemory, comparePrevious, followUpQuery } = require('../src/services/researchPlan');
const { recordLiveSources } = require('../src/services/boards');
const { validateOpenUi } = require('../src/services/openuiValidator');
const db = require('../src/db');

function fixture(outputs) {
  const calls = [];
  const service = createResearch({
    env:{MONID_API_KEY:'test'}, request:async (url,req) => {
      const body = JSON.parse(req.body);
      if (url.endsWith('/inspect')) return Response.json({...body,method:'GET',
        price:{type:'PER_CALL',amount:{currency:'USD',value:0.00015}}});
      calls.push(body);
      return Response.json({status:'COMPLETED',providerResponse:{httpStatus:200},output:outputs.shift()});
    },
  });
  return {service,calls};
}
const listing = {title:'Selected work',link:'https://example.org/work',author:'Author',rating:4.337};
test('read-only catalog adapters constrain paths, flatten groups and preserve real links', async () => {
  const {service,calls} = fixture(['apps','games','books','movies'].map(()=>({organic_results:[{items:[listing]}]})));
  for (const kind of ['apps','games','books','movies']) {
    const result = await service.lookup({kind,query:'term',country:'IN',endpoint:'/pay'},'u');
    assert.deepEqual(calls.at(-1),{provider:'litescrape',endpoint:'/google-play/'+kind,input:{queryParams:{q:'term',gl:'in'}}});
    assert.equal(result.items[0].rating,4.34);
    assert.equal(result.items[0].source,'Author');
    assert.equal(result.items[0].url,listing.link);
  }
  await assert.rejects(service.lookup({kind:'pay',query:'x'},'u'));
  assert.equal(calls.length,4);
});

test('iOS and academic lookups have distinct schemas, and unusable links are discarded', async () => {
  const {service,calls} = fixture([
    {organic_results:[{...listing,developer:{name:'Studio'},logos:[{link:'https://example.org/icon'}]}]},
    {articles:[{...listing,publication_info:'Journal',snippet:'Abstract'}, {...listing,link:'data:text/html,test'}]},
  ]);
  const ios = await service.lookup({kind:'ios',country:'GB',query:'chess'},'u');
  assert.deepEqual(calls[0].input.queryParams,{term:'chess',country:'gb'});
  assert.equal(ios.items[0].source,'Studio');
  assert.equal(ios.items[0].image,'https://example.org/icon');
  const scholar = await service.lookup({kind:'papers',query:'attention',country:'US'},'u');
  assert.deepEqual(calls[1].input.queryParams,{q:'attention'});
  assert.equal(scholar.items.length,1);
  assert.equal(scholar.items[0].source,'Journal');
  assert.equal(scholar.items[0].detail,'Abstract');
});

test('an empty catalog retries once without losing the subject or stored query', async () => {
  const {service,calls} = fixture([{}, {articles:[listing]}]);
  const query = 'Research papers on zero shot learning';
  const result = await service.lookup({kind:'papers',query},'u');
  assert.deepEqual(calls.map(c=>c.input.queryParams.q),[query,'zero shot learning']);
  assert.equal(result.query,query);
  assert.equal(result.items.length,1);
  const empty = fixture([{}]);
  await empty.service.lookup({kind:'games',query:'chess'},'u');
  assert.equal(empty.calls.length,1);
});

test('plan runs concurrently, preserves intent order and forces every successful panel into the repaired board', async () => {
  const wait = Promise.withResolvers();
  const started = [];
  const turn = researchTurn(null,'u',{async lookup(args) {
    started.push(args.kind);
    if (args.kind==='books') await wait.promise;
    if (args.kind==='videos') throw new Error('Unavailable');
    return {...args,items:Array(6).fill(listing),via:'Monid'};
  }});
  const job = turn.plan(['books','videos','movies','books'].map(kind=>({kind,query:'Dune'})));
  assert.deepEqual(started,['books','videos','movies']);
  wait.resolve();
  const {results,gaps} = await job;
  assert.deepEqual(results.map(p=>p.kind),['books','movies']);
  assert.deepEqual(gaps,[{task:2,reason:'Unavailable'}]);
  assert.equal(results[0].items.length,4);
  assert.throws(()=>turn.bindNew(results[0].display),/Missing planned/);
  const code = turn.fallback();
  assert.ok(validateOpenUi(code,{}).ok);
  const bound = turn.bindNew(code);
  assert.deepEqual(Object.keys(bound),results.map(p=>p.ref));
  assert.equal(bound[results[0].ref].items.length,6);
  await assert.rejects(turn.plan(Array(5).fill({kind:'web',query:'test'})));
});

const price = (id,amount,colour='silver') => ({id,title:'Sony WH1000XM5 '+colour,price:'₹'+amount,amount,source:'Shop'});
const previous = {kind:'shopping',query:'Sony WH-1000XM5 silver',country:'in',searchId:'abc',items:[price('first',500),price('pinned',900)]};
const board = {sections:[{id:'one',research:{r_test:previous}}],state:{one:{$shortlist_abc:'pinned'}}};
test('shopping follow-up uses the shortlist baseline and preserves the public product and country',async () => {
  const turn = researchTurn(board,'u',{lookup:async args=>{
    assert.deepEqual(args,{kind:'shopping',query:'Sony WH-1000XM5 black',country:'in'});
    return {...args,items:[price('new',700,'black')],via:'Monid'};
  }});
  const {payload} = await turn.refine({ref:'r_test',colour:'black'});
  assert.equal(payload.difference.baseline.price,'₹900');
  assert.equal(payload.difference.cheaper,1);
  assert.equal(payload.difference.comparedWith,'shortlist');
  assert.doesNotMatch(boardMemory(board),/shortlist_abc/);
  assert.equal(previous.query,'Sony WH-1000XM5 silver');
  await assert.rejects(turn.refine({ref:'another-board'}));
  assert.throws(()=>followUpQuery('Shoes',{colour:'not a colour'}));
  assert.equal(followUpQuery('Nike Pegasus 41 UK 8 black',{size:'UK 9.5',colour:'grey'}),'Nike Pegasus 41 UK 9.5 grey');
  assert.equal(followUpQuery('Phone 8GB RAM 128 GB',{capacity:'256GB'}),'Phone 8GB RAM 256GB');
  assert.equal(comparePrevious(previous,[],{...previous,items:[{...price('x',1),price:'$1'}]}).cheaper,null);
});

test('photo refinements require the original, and private data never enters provider input',async () => {
  const imageBoard = {sections:[{research:{r_photo:{...previous,pictureId:'private-file'}}}]};
  const service = {lookup:async args=>{
    assert.equal(args.picture,undefined);
    return {...args,via:'Monid',items:[{...price('new',450),image:'https://example.org/img'}]};
  }};
  await assert.rejects(researchTurn(imageBoard,'u',service).refine({ref:'r_photo'}),/unavailable/);
  const turn = researchTurn(imageBoard,'u',service,{pictures:[{id:'private-file'}],
    compare:async (_,items)=>items.map(i=>({...i,visual:{match:'similar'}}))});
  const {payload} = await turn.refine({ref:'r_photo'});
  assert.ok(!JSON.stringify(payload).includes('private-file'));
  assert.equal(payload.review.priced,1);
  assert.doesNotMatch(boardMemory(imageBoard),/private-file/);
});

test('a replacement stops future refreshes from rerunning superseded searches',async t=>{
  const old = {tool:'research',input:{kind:'shopping',query:'shoes',country:'in'}};
  const next = {...old,input:{...old.input,query:'shoes UK 8'}};
  t.mock.method(db,'query',async (sql,values)=>({rows:[{live_sources:sql.startsWith('SELECT')?[old]:JSON.parse(values[0])}]}));
  const saved = await recordLiveSources('b',[next],[{research:{ref:next.input}}]);
  assert.deepEqual(saved.live_sources,[next]);
});

test('an over-specific movie series query retries by franchise with the same market', async () => {
  const { service, calls } = fixture([{}, { organic_results:[{items:[listing]}] }]);
  const query = 'The Hobbit movies An Unexpected Journey Desolation of Smaug Battle of the Five Armies';
  const result = await service.lookup({kind:'movies',query,country:'IN'},'u');
  assert.equal(result.query,query);
  assert.equal(result.items.length,1);
  assert.deepEqual(calls[1].input.queryParams,{q:'The Hobbit',gl:'in'});
});

test('fast catalog previews arrive before other planned searches finish, without exposing raw results', async () => {
  const gate = Promise.withResolvers();
  const events = [];
  const turn = researchTurn(null,'u',{async lookup(args) {
    if (args.kind==='books') await gate.promise;
    return {...args,via:'Monid',items:Array(10).fill({...listing, privateField:'hidden'})};
  }},{emit:e=>events.push(e)});
  const pending = turn.plan([{kind:'books',query:'Dune'},{kind:'movies',query:'Dune'}]);
  await new Promise(setImmediate);
  assert.equal(events.length,1);
  assert.equal(events[0].type,'research_preview');
  assert.equal(events[0].preview.items.length,3);
  assert.ok(!JSON.stringify(events[0]).includes('hidden'));
  gate.resolve();
  await pending;
  assert.equal(events.length,2);
});

test('an outage cannot replace a priced shortlist with unrelated store pages',async () => {
  const old = 'LiveResults("r_test")';
  const turn = researchTurn(board,'u',{lookup:async args=>({
    ...args, via:'Monid',items:[],priceUnavailable:true,pages:[{url:listing.link,title:'Store'}],
  })});
  const {payload} = await turn.refine({ref:'r_test',colour:'black'});
  assert.equal(payload.difference.cheaper,null);
  assert.equal(payload.keep,old);
  assert.throws(()=>turn.checkEdit([{code:payload.display}]),/Keep LiveResults/);
  assert.doesNotThrow(()=>turn.checkEdit([{code:'root = Stack(['+old+', '+payload.display+'])'}]));
});

test('a failed refinement also protects the saved comparison from a destructive edit', async () => {
  const turn = researchTurn(board,'u',{lookup:async()=>{throw new Error('Unavailable')}});
  await assert.rejects(turn.refine({ref:'r_test',colour:'black'}),/Unavailable/);
  assert.throws(()=>turn.checkEdit([{code:'root = Txt("No results")'}]),/Keep LiveResults/);
});
