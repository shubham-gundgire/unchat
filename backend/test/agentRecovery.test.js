// Exercise the tool loop with in-memory records and scripted model replies.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.ANTHROPIC_API_KEY = 'test';
process.env.MONID_API_KEY = 'test';
const Anthropic = require('@anthropic-ai/sdk');
const db = require('../src/db');
const { research } = require('../src/services/research');
const { runChatAgent } = require('../src/services/agent');
const { DEFAULT_DESIGN_SYSTEM } = require('../src/seeds');

for (const repair of [true, false]) test(
  repair ? 'agent fixes a rejected price with a single draft edit' : 'agent recovers offers from an invalid draft without a second search',
  async t => {
  const row = {id:'test',sections:[],editable:false};
  t.mock.method(db,'query',async (sql,args) => {
    if (sql.includes('FROM sources') || sql.includes('FROM artifacts WHERE session_id')) return {rows:[]};
    if (sql.includes('UPDATE artifacts SET title')) row.sections = JSON.parse(args[3]);
    if (sql.includes('SET live_sources')) row.live_sources = JSON.parse(args[0]);
    return {rows:[{...row}]};
  });
  const args = {kind:'shopping',query:'silver headphones',country:'in'};
  const lookup = t.mock.method(research,'lookup',async () => ({
    ...args, via:'Monid', items:[
      {id:'one',title:'Silver Headphones',price:'₹200',amount:200,source:'Market'},
      // Real listing, but the colour is unknown. The repair path must not
      // treat it as evidence for the cheaper price of the silver version.
      ...(repair ? [{id:'two',title:'Headphones',price:'₹99',amount:99,source:'Store'}] : []),
    ]
  }));
  const api = new Anthropic({apiKey:'test'});
  let index = 0;
  t.mock.method(Object.getPrototypeOf(api.messages),'stream',request => {
    const step = index++;
    const content = request.messages.at(-1).content;
    const tool = (name,input) => ({stop_reason:'tool_use',content:[{type:'tool_use',id:'call'+step,name,input}]});
    let reply;
    if (step === 0) reply = tool('research',args);
    else if (step === 1) {
      const payload = JSON.parse(content[0].content.split('\n')[0]);
      assert.match(request.messages[0].content, /full-width results panel/);
      assert.equal(payload.review.lowestListed.price,'₹200');
      assert.equal(payload.review.unconfirmed,repair ? 1 : 0);
      reply = tool('open_board',{title:'Headphones',say:'Only ₹99',code:'root = Stack([Txt("Only ₹99"), '+payload.display+'])'});
    } else {
      assert.match(content[0].content,/No attached listing/);
      reply = repair ? tool('edit_board', { say:'Listed at ₹200', edits:[{op:'replace',old:'Only ₹99',new:'Listed at ₹200'}] }) :
        {stop_reason:'end_turn',content:[{type:'text',text:'I could not finish the layout.'}]};
    }
    return {on() {},finalMessage:async () => reply};
  });
  const result = await runChatAgent({userId:'test',sessionId:'test',designSystem:DEFAULT_DESIGN_SYSTEM,history:[],
    userMessage:'Compare prices for silver headphones in India',modelId:'claude-sonnet'});
  assert.equal(index,3);
  assert.equal(lookup.mock.callCount(),1);
  assert.equal(result.repaired,true);
  assert.equal(Object.values(row.sections[0].research)[0].items[0].price,'₹200');
  assert.equal(row.live_sources.length,1);
  assert.doesNotMatch(result.summary,/₹99/);
  assert.doesNotMatch(row.sections[0].code,/₹99/);
  if (repair) assert.match(result.toolCalls.at(-1).label,/1 change$/);
});

for (const failure of ['premature write','dropped stream']) test(
  'parallel research preserves both outcomes after a '+failure, async t => {
    const row = { id:'test', sections:[], editable:false };
    t.mock.method(db,'query',async (sql,args)=>{
      if (sql.includes('FROM sources') || sql.includes('FROM artifacts WHERE session_id')) return {rows:[]};
      if (sql.includes('UPDATE artifacts SET title')) row.sections = JSON.parse(args[3]);
      if (sql.includes('SET live_sources')) row.live_sources = JSON.parse(args[0]);
      return {rows:[{...row}]};
    });
    const lookup = t.mock.method(research,'lookup',async input=>({
      ...input,via:'Monid',items:[{id:input.kind,title:'Dune',url:'https://example.org/'+input.kind}],
    }));
    const api = new Anthropic({apiKey:'test'});
    let calls = 0;
    const tool = (name,input)=>({type:'tool_use',name,id:'call'+name,input});
    t.mock.method(Object.getPrototypeOf(api.messages),'stream',request=>({
      on() {},
      finalMessage:async ()=>{
        if (calls++===0) {
          const tasks = ['books','movies'].map(kind=>({kind,query:'Dune'}));
          const content = [tool('research_plan',{tasks})];
          if (failure==='premature write') content.push(tool('open_board',{code:'root = Txt("Premature")'}));
          return {stop_reason:'tool_use',content};
        }
        if (failure==='dropped stream') throw new Error('Interrupted model call');
        const [search, skipped] = request.messages.at(-1).content;
        assert.equal(skipped.is_error,true);
        assert.match(skipped.content,/deferred/);
        const {results} = JSON.parse(search.content.split('\n')[0]);
        const code = 'root = Stack([' + results.map(r=>r.display).join(', ') + '])';
        return {stop_reason:'tool_use',content:[tool('open_board',{title:'Dune',say:'Two sources',code})]};
      },
    }));
    const out = await runChatAgent({userId:'u',sessionId:'s',designSystem:DEFAULT_DESIGN_SYSTEM,
      history:[],userMessage:'Find Dune books and movies',modelId:'claude-sonnet'});
    assert.equal(lookup.mock.callCount(),2);
    assert.equal(calls,2);
    assert.equal(out.repaired,failure==='dropped stream');
    assert.equal(row.live_sources.length,2);
    assert.deepEqual(Object.values(out.artifact.sections[0].research).map(r=>r.kind),['books','movies']);
  });

test('agent searches locally, then runs just the chosen lookup and saves only that source', async t => {
  const row = { id: 'test', sections: [], editable: false };
  t.mock.method(db, 'query', async (sql, args) => {
    if (sql.includes('FROM sources') || sql.includes('FROM artifacts WHERE session_id')) return { rows: [] };
    if (sql.includes('UPDATE artifacts SET title')) row.sections = JSON.parse(args[3]);
    if (sql.includes('SET live_sources')) row.live_sources = JSON.parse(args[0]);
    return { rows: [{ ...row }] };
  });
  const lookup = t.mock.method(research, 'lookup', async input => ({
    ...input, via: 'Monid', items: [{ id: 'paper1', title: 'Attention', url: 'https://example.org/paper' }],
  }));
  const api = new Anthropic({ apiKey: 'test' });
  let step = 0;
  let prefix;
  t.mock.method(Object.getPrototypeOf(api.messages), 'stream', request => {
    const serialized = JSON.stringify([request.tools, request.system]);
    if (!step) prefix = serialized;
    assert.equal(serialized, prefix);
    assert.doesNotMatch(serialized, /open-meteo|eventbrite|google\/jobs/);
    assert.match(serialized, /Presenting evidence/);
    assert.match(serialized, /Columns\(panels:/);
    assert.ok(request.tools.some(tool => tool.name === 'search_tools'));
    const tool = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'call'+step, name, input }] });
    const content = request.messages.at(-1).content;
    let reply;
    if (step === 0) {
      reply = tool('search_tools', { query: 'scholarly articles' });
    } else if (step === 1) {
      assert.equal(lookup.mock.callCount(), 0);
      const { matches } = JSON.parse(content[0].content);
      assert.equal(matches[0].kind, 'papers');
      reply = tool('research', { kind: matches[0].kind, query: 'attention' });
    } else {
      const { display } = JSON.parse(content[0].content.split('\n')[0]);
      reply = tool('open_board', { title: 'Reading', say: 'One paper', code: 'root = Stack([' + display + '])' });
    }
    step++;
    return { on() {}, finalMessage: async () => reply };
  });
  const out = await runChatAgent({ userId: 'u', sessionId: 's', designSystem: DEFAULT_DESIGN_SYSTEM,
    history: [], userMessage: 'Find publications about attention', modelId: 'claude-sonnet' });
  assert.equal(step, 3);
  assert.equal(lookup.mock.callCount(), 1);
  assert.equal(out.toolCalls[0].tool, 'search_tools');
  assert.equal(row.live_sources.length, 1);
  assert.equal(row.live_sources[0].input.kind, 'papers');
});

test('new app fixes a missing user requirement before saving and retests the patch', async t => {
  const row = {id:'app',sections:[],editable:false};
  let saves = 0;
  t.mock.method(db, 'query', async (sql, args) => {
    if (sql.includes('FROM sources') || sql.includes('FROM artifacts WHERE session_id')) return {rows:[]};
    if (sql.includes('UPDATE artifacts SET title')) { saves++; row.sections = JSON.parse(args[3]); }
    return {rows:[{...row}]};
  });
  const api = new Anthropic({apiKey:'test'});
  const proto = Object.getPrototypeOf(api.messages);
  const check = {steps:['Add'],state:'$cups',equals:1};
  const mocked = output => ({content:[{type:'text',text:JSON.stringify(output)}],usage:{input_tokens:3,output_tokens:1}});
  const create = t.mock.method(proto, 'create', async request => {
    if (request.system.includes('Review this OpenUI app')) {
      assert.match(request.messages[0].content,/Show the price/);
      return mocked({issues:[{statement:'cost',problem:'Missing price',fix:'Show price per cup.'}]});
    }
    return mocked({purpose:'Order coffee',kits:['apps'],acceptance:['Show the price'],checks:[check]});
  });
  const code = [
    'root = Stack([add, cost])',
    '$cups = 0',
    'add = Box([Txt("Add")], "p-3", Action([@Set($cups, $cups + 1)]))',
    'cost = Txt($cups)',
  ].join('\n');
  let turns = 0;
  t.mock.method(proto, 'stream', request => {
    assert.equal(request.output_config.effort,'high');
    // A planned new app is written without long thinking first (APP_THINKING default since 2026-12-18).
    assert.equal(request.thinking?.type,'between_tools');
    assert.equal(saves,0);
    if (turns) assert.match(request.messages.at(-1).content[0].content, /Missing price/);
    const call = turns++ ? {name:'edit_board',input:{edits:[{op:'replace',old:'Txt($cups)',new:'Txt("Price " + ($cups * 10))'}]}}
      : {name:'open_board',input:{title:'Cups',code,say:'Counter'}};
    return {on(){},finalMessage:async()=>({stop_reason:'tool_use',content:[{type:'tool_use',id:'call'+turns,...call}]})};
  });
  const result=await runChatAgent({userId:'u',sessionId:'s',designSystem:DEFAULT_DESIGN_SYSTEM,history:[],
    modelId:'claude-sonnet',userMessage:'Build an app for counting coffees with a price of 10 each'});
  assert.equal(turns,2);
  assert.equal(saves,1);
  assert.equal(create.mock.callCount(),2);
  assert.equal(result.repaired,true);
  assert.match(row.sections[0].code,/Price/);
  assert.equal(result.toolCalls.filter(c=>c.tool==='verify_app' && c.status==='ok').length,2);
});

test('a batch with file reads waits for evidence before publishing the board', async t => {
  const row = {id:'board',sections:[],editable:false};
  let inserted = 0;
  t.mock.method(db, 'query', async (sql, args) => {
    if (sql.includes('FROM sources') || sql.includes('FROM artifacts WHERE session_id')) return {rows:[]};
    if (sql.includes('INSERT INTO artifacts')) inserted++;
    if (sql.includes('UPDATE artifacts SET title')) row.sections = JSON.parse(args[3]);
    return {rows:[{...row}]};
  });
  const api = new Anthropic({apiKey:'test'});
  let calls = 0;
  const tool = (name,input,id) => ({type:'tool_use',name,id,input});
  t.mock.method(Object.getPrototypeOf(api.messages), 'stream', request => ({
    on() {},
    finalMessage:async () => {
      if (++calls === 1) return {stop_reason:'tool_use',content:[
        tool('list_session_sources',{},'files'),
        tool('open_board',{title:'Pending',code:'root = Txt("Unverified")'},'early'),
      ]};
      assert.equal(inserted, 0);
      const results = request.messages.at(-1).content;
      assert.deepEqual(results.map(r=>[r.tool_use_id,r.is_error]), [['files',false],['early',true]]);
      return {stop_reason:'tool_use',content:[
        tool('open_board',{title:'Files',code:'root = Txt("No files attached")',say:'No files attached'},'ready'),
      ]};
    },
  }));
  const answer = await runChatAgent({userId:'a',sessionId:'b',designSystem:DEFAULT_DESIGN_SYSTEM,
    history:[],userMessage:'List my attachments',modelId:'claude-sonnet'});
  assert.equal(calls, 2);
  assert.equal(inserted, 1);
  assert.match(answer.artifact.sections[0].code,/No files attached/);
});
