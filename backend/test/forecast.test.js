const test = require('node:test');
const assert = require('node:assert/strict');
process.env.MONID_API_KEY = 'test';
const { forecastIntent, normalizeForecast, forecastAnswer } = require('../src/services/forecast');
const { createResearch, research } = require('../src/services/research');
const { runChatAgent } = require('../src/services/agent');
const { validateOpenUi } = require('../src/services/openuiValidator');
const now = new Date('2026-12-17T22:00:00Z');
const rows = Array.from({length:8},(_,i)=>({
  place:'Pune, India',timezone:'Asia/Kolkata',date:'2026-12-'+(18+i),
  temp_max:29+i,temp_min:14+i,precipitation_chance:i*10,weather:'partly cloudy',wind_max:10,
}));
test('weather follow-up uses the previous city, preserving each date and zero rain',async t=>{
  const call = t.mock.method(research,'forecast',async args=>normalizeForecast(rows,args,now));
  const history=[];
  for(const userMessage of ['Weather in Pune','And for the next seven days?']){
    const result = await runChatAgent({history,userMessage,userId:'test'});
    assert.equal(result.usage.calls,0);
    assert.deepEqual(validateOpenUi(result.openuiCode,{}).errors,[]);
    assert.equal(result.openuiCode.match(/"date":/g).length,history.length ? 7 : 1);
    assert.match(result.openuiCode,/"rain":0/);
    history.push({role:'user',content:userMessage},{role:'assistant',content:result.summary,openui_code:result.openuiCode});
  }
  assert.equal(call.mock.calls[1].arguments[0].place,'Pune, India');
  assert.match(history.at(-1).openui_code,/2026-12-24/);
  assert.equal(forecastIntent('Build a workout tracker for the next seven days',history),null);
  assert.equal(forecastIntent('next 7 days',[{role:'user',content:'Draw a chart'}]),null);
});
test('only simple public city forecasts bypass the general agent',()=>{
  for(const request of ['Weather in Pune next seven days','Pune weather for 7 days','7-day forecast for Pune']) {
    const intent=forecastIntent(request);
    assert.ok(intent.direct,request);
    assert.equal(intent.place,'Pune');
    assert.equal(intent.days,7);
  }
  for(const request of ['weather in my location','weather in London now','weather in Pune and Delhi','hourly weather in Pune','weather in Pune 20 days','weather in Pune tomorrow morning','forecast revenue','weather in Pune on Monday','weather in https://example.org']){
    assert.ok(!forecastIntent(request)?.direct,request);
  }
});
test('provider gaps, invalid values, stale dates and duplicate rows are never filled by inference',()=>{
  const args = {place:'Pune',days:7,tomorrow:true};
  const result = normalizeForecast([rows[2],rows[2],rows[0],rows[1],{...rows[4],temp_min:70}],args,now);
  assert.deepEqual(result.data.map(d=>d.date),['2026-12-19','2026-12-20']);
  assert.match(forecastAnswer(result).summary,/Only 2 of 7/);
  assert.throws(()=>normalizeForecast(rows,args,new Date('2027-01-01')),/No current/);
});

test('fixed Monid weather request enforces method, price, input and daily allowance',async()=>{
  const log=[];
  const service=createResearch({env:{MONID_API_KEY:'test',MONID_DAILY_LIMIT:1},request:async(url,options)=>{
    const body=JSON.parse(options.body);
    log.push(body);
    if(url.endsWith('inspect'))return Response.json({...body,method:'POST',price:{amount:{value:0.00095,currency:'USD'},type:'PER_CALL'}});
    const date = new Date(Date.now()+86400000).toISOString().slice(0,10);
    return Response.json({status:'COMPLETED',providerResponse:{httpStatus:200},output:{rows:[{...rows[0],date,timezone:'UTC'}]}});
  }});
  const args={place:'Pune',days:1,tomorrow:true,endpoint:'/buy',extra:'drop'};
  await assert.rejects(service.forecast({...args,place:'https://private.invalid'},'u'));
  await assert.rejects(service.forecast({...args,days:16},'u'));
  assert.equal(log.length,0);
  await service.forecast(args,'u');
  assert.deepEqual(log[1],{provider:'crawl4ai',endpoint:'/open-meteo/forecast',input:{body:{place:'Pune',days:2}}});
  await assert.rejects(service.forecast(args,'u'),/limit/);
  for(const [method,value] of [['GET',0],['POST',0.02]]) {
    const svc=createResearch({env:{MONID_API_KEY:'test'},request:async(url,options)=>{
      assert.ok(url.endsWith('inspect'));
      return Response.json({...JSON.parse(options.body),method,price:{amount:{value,currency:'USD'},type:'PER_CALL'}});
    }});
    await assert.rejects(svc.forecast(args,'u'),/budget/);
  }
});
