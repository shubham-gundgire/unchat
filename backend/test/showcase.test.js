const test = require('node:test');
const assert = require('node:assert/strict');
const { loadStarters, requestedStarter } = require('../src/seeds/starterApps');
const { validateOpenUi } = require('../src/services/openuiValidator');
const { runChatAgent } = require('../src/services/agent');
const { cleanBoardState } = require('../src/services/boardState');
const { resolveDesignSystem } = require('../src/services/designSystemCompiler');
const { selectKits } = require('../src/services/kits');
const db = require('../src/db');

test('new chats default to Lilac without changing named themes or starter designs', async () => {
  const { DEFAULT_DESIGN_SYSTEM_SLUG } = require('../src/seeds');
  assert.equal(DEFAULT_DESIGN_SYSTEM_SLUG, 'lilac');
  assert.equal((await resolveDesignSystem('u')).slug, 'lilac');
  assert.equal((await resolveDesignSystem('u', 'quest')).slug, 'quest');
  assert.equal(requestedStarter('Open Calculator').theme, 'skeuomorphism');
});

test('every gallery app reproduces in a fresh agent turn', async t => {
  const entries = loadStarters();
  assert.deepEqual(entries.map(s=>s.id),['calculator','groovebox','chess','tic-tac-toe','sudoku','diagram-maker','video-hub','lilac-market','lilac-weather','paprika-eats','graphing-calc','flashcards','brainstorm','focus-timer','split-bills']);
  for (const field of ['id','name','code']) assert.equal(new Set(entries.map(s=>s[field])).size,entries.length);
  assert.deepEqual([...new Set(entries.map(s=>s.theme))],['skeuomorphism','quest','sketchbook','bonfire','lilac','paprika','signal']);
  for (const id of ['arcade','blaze','campus','whiteboard','halo','tactile','showcase-music']) {
    assert.equal((await resolveDesignSystem('u',id)).slug,'lilac');
  }
  let row;
  t.mock.method(db,'query',async(sql,args)=>{
    if(sql.includes('INSERT INTO artifacts')) row={ id:'board',kind:'document',title:args[2],sections:JSON.parse(args[4]),design_system_snapshot:JSON.parse(args[6]) };
    else if(sql.includes('UPDATE artifacts SET title')) row.sections=JSON.parse(args[3]);
    else throw new Error('Unexpected query '+sql);
    return {rows:[row]};
  });
  for(const entry of entries) {
    const ds = await resolveDesignSystem('u',entry.theme);
    assert.equal(ds.slug,entry.theme);
    const verdict = validateOpenUi(entry.code,ds);
    assert.ok(verdict.ok,entry.id+' '+verdict.errors.join(' '));
    assert.doesNotMatch(entry.code,/Showcase\(|Calculator\(/);
    assert.match(entry.code,/@Set\(/);
    const events=[];
    const result=await runChatAgent({ userId:'u',sessionId:'s',userMessage:'Build '+entry.name,history:[],onEvent:e=>events.push(e.type) });
    assert.equal(result.artifact.title,entry.name);
    assert.equal(result.artifact.sections[0].code,entry.code);
    assert.equal(result.artifact.design_system_snapshot.slug,entry.theme);
    assert.ok(events.includes('artifact_section'));
  }
  assert.equal(requestedStarter("Explain chess vs AI to a child"),undefined);
  assert.equal(requestedStarter("Make a music sequencer with a tutor"),undefined);
  assert.equal(requestedStarter("Make a calculator app!").id,"calculator");
  assert.equal(requestedStarter("Build the Groovebox").id,"groovebox");
  assert.equal(requestedStarter("Play chess").id,"chess");
  assert.equal(requestedStarter("Build Tic Tac Toe").id,"tic-tac-toe");
  assert.equal(requestedStarter("Open the Sudoku app").id,"sudoku");
  assert.equal(requestedStarter("Open Diagram Maker").id,"diagram-maker");
  assert.equal(requestedStarter("Build Video Hub").id,"video-hub");
  assert.equal(requestedStarter("Build Lilac Market").id,"lilac-market");
  assert.equal(requestedStarter("Build Lilac Weather").id,"lilac-weather");
  assert.equal(requestedStarter("Build Paprika Eats").id,"paprika-eats");
});

test('board state preserves typed application records',()=>{
  const data={abcdef:{ $sc_music_pattern:[{data:[77,32,0,1,3]}],$sc_chess_ai_games:[{data:{board:"opening",turn:2}}] }};
  assert.deepEqual(cleanBoardState(data),data);
});

test('the old studio shortcuts are retired from generation',()=>{
  assert.equal(require('../src/services/kits').KITS.some(k=>k.id==='showcase'),false);
  assert.equal(requestedStarter('Build Music Sequencer'),undefined);
});

test('vision accepts bounded photos, strips invented prices and deduplicates setup slots',async t=>{
  const {analyzePhoto}=require('../src/services/showcasePhoto');
  const Anthropic=require('@anthropic-ai/sdk');
  const proto=Object.getPrototypeOf(new Anthropic({apiKey:'mock'}).messages);
  const old=process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY='mock';
  t.after(()=>{
    if(old===undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY=old;
  });
  const product={name:'Headphones ₹3,000',query:'Studio headphones https://example.org',confidence:'unknown'};
  const mock=t.mock.method(proto,'create',async params=>{
    assert.equal(params.messages[0].content[0].source.media_type,'image/png');
    const name=params.tool_choice.name;
    const input=name==='record_product_identification'?product:{items:[product,product]};
    return {content:[{type:'tool_use',name,input}]};
  });
  const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a5kAAAAASUVORK5CYII=';
  await assert.rejects(analyzePhoto({image},null),/Sign in/);
  await assert.rejects(analyzePhoto({image,mediaType:'image/jpeg'},'u'),/does not match/);
  await assert.rejects(analyzePhoto({image:'a'.repeat(720000)},'u'),/exceeds/);
  await assert.rejects(analyzePhoto({image:'x'.repeat(40)},'u'),/header/);
  assert.equal(mock.mock.callCount(),0);
  const found=await analyzePhoto({image},'u');
  assert.equal(found.product.query,'Studio headphones');
  assert.equal(found.product.name,'Headphones');
  assert.equal(found.product.confidence,'style');
  const setup=await analyzePhoto({image,mode:'setup'},'u');
  assert.equal(setup.items.length,1);
  assert.ok(!JSON.stringify(setup).includes(image));
  assert.equal(mock.mock.callCount(),2);
});

test('retired styles do not reappear in saved cards, and the source data stays intact',()=>{
  const { withoutRetiredTheme, SYSTEM_DESIGN_SYSTEMS } = require('../src/seeds');
  assert.deepEqual(SYSTEM_DESIGN_SYSTEMS.map(d=>d.slug),['lilac','skeuomorphism','quest','sketchbook','bonfire','paprika','signal']);
  for(const system of SYSTEM_DESIGN_SYSTEMS) for(const recipe of system.recipes) {
    assert.deepEqual(validateOpenUi(recipe.code,system).errors,[],system.slug+' '+recipe.id);
  }
  const row={theme_id:'showcase-chess-ai',design_system_snapshot:{slug:'showcase-chess-ai'},state:{moves:['e4']}};
  const view=withoutRetiredTheme(row);
  assert.equal(view.theme_id,'fallback');
  assert.equal(view.design_system_snapshot.slug,'fallback');
  assert.deepEqual(view.state,row.state);
  assert.equal(row.design_system_snapshot.slug,'showcase-chess-ai');
  assert.equal(withoutRetiredTheme(view),view);
});

test('board state keeps app-sized result lists and long tokens, within a per-section budget', () => {
  const { cleanSectionState } = require('../src/services/boardState');
  const video = i => ({ title: 'A fairly long video title that runs on a bit, number ' + i, channel: 'Some Channel Name', url: 'https://www.youtube.com/watch?v=' + String(i).padStart(11, 'x'), thumbnail: 'https://i.ytimg.com/vi/' + String(i).padStart(11, 'x') + '/hqdefault.jpg', published: '3mo ago' });
  const ninety = Array.from({ length: 90 }, (_, i) => video(i));
  assert.ok(JSON.stringify(ninety).length > 16000);
  const token = 'ct2_' + 'a'.repeat(6000);
  const out = cleanSectionState({ $videos: ninety, $next: token });
  assert.equal(out.$videos.length, 90);
  assert.equal(out.$next, token);
  // One value too large is refused, not cut; the section never passes its budget.
  assert.equal(cleanSectionState({ $big: Array.from({ length: 400 }, (_, i) => video(i)) }).$big, undefined);
  const many = Object.fromEntries(Array.from({ length: 8 }, (_, k) => ['$l' + k, Array.from({ length: 180 }, (_, i) => video(i))]));
  const kept = cleanSectionState(many);
  assert.ok(Object.keys(kept).length < 8 && JSON.stringify(kept).length <= 256000);
});

test('app tools read shop prices, currencies, pictures and weather icons', () => {
  const { priceAmount, priceCurrency, largeImage, weatherIcon } = require('../src/services/appTools');
  assert.deepEqual(['EUR\u00a033.76', '$1,299.00', '1.234,56 €', '₹1,299', '$64', 'Free'].map(priceAmount), [33.76, 1299, 1234.56, 1299, 64, 0]);
  assert.deepEqual(['$64.00', 'EUR 33.76', '€12', '£9.99', '₹1,299', '12 kr'].map(priceCurrency), ['USD', 'EUR', 'EUR', 'GBP', 'INR', '']);
  assert.equal(largeImage('https://m.media-amazon.com/images/I/71tFHHg3xIL._AC_SR160,134_CB1169409_QL70_.jpg'), 'https://m.media-amazon.com/images/I/71tFHHg3xIL._AC_SL640_.jpg');
  assert.equal(largeImage('https://encrypted-tbn1.gstatic.com/shopping?q=tbn:abc'), 'https://encrypted-tbn1.gstatic.com/shopping?q=tbn:abc');
  assert.deepEqual(['drizzle', 'overcast', 'partly cloudy', 'clear sky', 'thunderstorm', 'snow', 'fog', 'Unavailable'].map(weatherIcon), ['cloud-rain', 'cloud', 'cloud-sun', 'sun', 'cloud-lightning', 'cloud-snow', 'cloud-fog', 'cloud']);
});

test('the browser can call every app tool the server offers to apps', () => {
  const { APP_TOOL_NAMES } = require('../src/services/appTools');
  const api = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../frontend/src/lib/api.ts'), 'utf8');
  const browser = JSON.parse(api.match(/export const APP_TOOL_NAMES = (\[[^\]]*\])/)[1]);
  // analyze_photo is called by its own picture control, not by a Mutation.
  assert.deepEqual(APP_TOOL_NAMES.filter(n => n !== 'analyze_photo').sort(), [...browser].sort());
});

test('place reviews keep marks, photos and replies; place photos are asked for at card size', () => {
  const { placeReviewsRecord, googlePicture } = require('../src/services/research');
  assert.equal(googlePicture('https://lh3.googleusercontent.com/grass-cs/abc=w129-h86-k-no'), 'https://lh3.googleusercontent.com/grass-cs/abc=w800-h560-k-no');
  assert.equal(googlePicture('https://lh3.googleusercontent.com/grass-cs/abc=k-no', 480, 480), 'https://lh3.googleusercontent.com/grass-cs/abc=w480-h480-k-no');
  const r = placeReviewsRecord({ place_info: { title: 'A', rating: 4.4, reviews: 80 }, topics: [{ keyword: 'pasta', mentions: 3 }, { keyword: 'view', mentions: 9 }],
    reviews: [{ rating: 5, snippet: 'short', extracted_snippet: { original: 'Full text' }, date: 'a week ago', user: { name: 'Ann', local_guide: true }, details: { food: 5, service: 4 }, images: ['https://lh3.googleusercontent.com/x=k-no'], response: { snippet: 'Thanks' } },
      { rating: 0, snippet: 'no rating' }, { rating: 4, snippet: '' }] }, { placeId: 'ChIJ0000000000000000', sort: 'best' });
  assert.equal(r.reviews.length, 1);
  assert.deepEqual([r.reviews[0].text, r.reviews[0].food, r.reviews[0].atmosphere, r.reviews[0].guide, r.reviews[0].reply], ['Full text', 5, 0, true, 'Thanks']);
  assert.deepEqual(r.topics.map(t => t.name), ['view', 'pasta']);
  assert.equal(r.ratingCount, 80);
});
