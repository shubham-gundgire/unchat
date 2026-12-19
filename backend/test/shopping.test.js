const test = require('node:test');
const assert = require('node:assert/strict');
const { comparePhoto, shoppingSearch, amazonRows, relevantOffers, storePages, readThumbnail } = require('../src/services/shopping');
const { researchTurn } = require('../src/services/research');
const query = 'Sony WH-1000XM5 silver';
const args = { kind: 'shopping', country: 'IN', query };
const item = { id: 'offer', title: 'Sony WH1000XM5', price: '₹23,000', source: 'Store', image: 'https://example.org/p.jpg' };
const page = { title: 'Headphones', url: 'https://example.com/product/1' };
const picture = { id: 'owner-file', mediaType: 'image/webp', data: 'private' };

test('first store pages stream before slow prices and remain separate from offers', async () => {
  let resolve;
  const slow = new Promise(done => { resolve = done; });
  const events = [];
  const work = shoppingSearch({
    search: async req => req.kind === 'web' ? { items: [page], via: 'web' } : slow,
  }, args, 'user', p => events.push(p));
  await new Promise(setImmediate);
  assert.equal(events[0].type, 'pages');
  resolve({ kind: 'shopping', items: [item], via: 'prices' });
  const result = await work;
  assert.equal(events[1].type, 'offers');
  assert.equal(result.items[0].url, undefined);
  assert.equal(result.pages[0].url, page.url);
  assert.equal(result.pages[0].price, undefined);
});

test('failed lookup keeps independent evidence or reports a failure if all sources fail', async () => {
  const fail = async () => { throw new Error('Unavailable'); };
  const links = await shoppingSearch({ search: async req => req.kind === 'web' ? { items: [page] } : fail() }, args, 'u');
  assert.equal(links.priceUnavailable, true);
  assert.deepEqual(links.items, []);
  const priced = await shoppingSearch({ search: fail, amazon: async () => ({ items: [item] }) }, args, 'u');
  assert.deepEqual(priced.items, [item]);
  await assert.rejects(shoppingSearch({ search: fail }, args, 'u'), /Unavailable/);
});

test('storefront links are built only from valid product identifiers and an approved market', () => {
  const row = { title: 'Shoes', price: '₹2,499.00', asin: 'B012345678', rating: '4.2 out of 5', link: 'https://other.example/' };
  const data = { organic_results: [row, { ...row, sponsored: true }, { ...row, asin: '../other' }] };
  const [result] = amazonRows(data, 'in');
  assert.equal(amazonRows(data, 'in').length, 1);
  assert.equal(result.link, 'https://www.amazon.in/dp/B012345678');
  assert.equal(result.extracted_price, 2499);
  assert.equal(result.rating, 4.2);
  assert.deepEqual(amazonRows(data, 'unknown'), []);
});

test('filters other models and cheap accessories, with no price inferred from pages', () => {
  const cable = { title: 'Sony WH-1000XM5 cable' };
  assert.deepEqual(relevantOffers(query, [item, cable, { title: 'Sony WH-1000XM4' }]), [item]);
  assert.deepEqual(relevantOffers(query + ' cable', [cable]), [cable]);
  assert.deepEqual(relevantOffers('shoes under 5000', [{ title: 'Trainers' }]), [{ title: 'Trainers' }]);
  assert.equal(storePages({ items: [page, page, { title: 'blocked', url: 'javascript:xxx' }] }).length, 1);
});

test('image comparison keeps numbering across missing photos and rejects unknown verdicts', async () => {
  const items = [{ ...item, image: null }, item, item];
  const output = await comparePhoto(picture, items, {
    read: async () => picture,
    review: async content => {
      assert.deepEqual(content.filter(x => x.type === 'text').map(x => x.text), ['Reference photo', 'Listing 2', 'Listing 3']);
      return [{ number: 1, match: 'similar', reason: 'imagined' }, { number: 2, match: 'different', reason: 'Black headband' },
        { number: 3, match: 'guaranteed', reason: 'unsupported' }];
    },
  });
  assert.deepEqual(output.map(i => i.visual?.match), [undefined, 'different', undefined]);
  assert.equal(items[1].visual, undefined);
  assert.equal(await comparePhoto(picture, items, { read: async () => null }), items);
  assert.equal(await readThumbnail('https://m.media-amazon.com.other.invalid/1'), null);
});

test('only an attached picture may be compared, and no private identifier travels to tools or model results', async () => {
  let lookupCount = 0;
  const service = {
    lookup: async input => {
      lookupCount++;
      assert.equal(input.picture, undefined);
      return { ...args, items: [item], via: 'Monid' };
    },
  };
  const turn = researchTurn(null, 'u', service, { pictures: [picture], compare: async (_, items) => items });
  await assert.rejects(turn.lookup({ ...args, picture: 2 }), /attached/);
  await assert.rejects(turn.lookup({ ...args, query: 'https://host/api/media/picture/owner-file' }), /public words/);
  assert.equal(lookupCount, 0);
  const { payload } = await turn.lookup({ ...args, picture: 1 });
  assert.equal(payload.pictureId, undefined);
  assert.equal(turn.bindNew(payload.display)[payload.ref].pictureId, picture.id);
  assert.ok(!JSON.stringify(payload).includes('private'));
});

test('catalog searches shorten model descriptions without losing variants, accessory terms or the original query', async () => {
  for (const [term,expected] of [
    ['Sony WH-1000XM5 wireless noise cancelling headphones', 'Sony WH-1000XM5'],
    ['Sony WH-1000XM5 Bluetooth headphones silver', 'Sony WH-1000XM5 silver'],
    ['Sony WH-1000XM5 headphone cable', 'Sony WH-1000XM5 cable'],
    ['wireless headphones under 5000', 'wireless headphones under 5000'],
  ]) {
    const queries = {};
    const r = await shoppingSearch({
      search: async input => {
        queries[input.kind] = input.query;
        return {items:input.kind === 'web' ? [page] : [{...item,price:''}]};
      },
      amazon:async q => { queries.amazon = q; return { items:[] }; },
    },{...args,query:term},'user');
    assert.equal(queries.shopping, expected);
    assert.equal(queries.amazon, expected);
    assert.ok(queries.web.startsWith(term));
    assert.equal(r.query,term);
    assert.equal(r.priceUnavailable,true);
    assert.equal(r.pages.length,1);
  }
});

test('empty model lookup retries once with the same model and preserves the first search identity', async () => {
  const queries = [];
  const r = await shoppingSearch({search: async input => {
    if (input.kind === 'web') return {items:[page]};
    queries.push(input.query);
    if (queries.length > 1) return {items:[item,{...item,title:'Sony WH-1000XM4'}],searchId:'new'};
    return {items:[{...item,title:'Sony'}],searchId:'original'};
  }},args,'user');
  assert.deepEqual(queries, [query,'Sony WH1000XM5 silver']);
  assert.equal(r.searchId,'original');
  assert.equal(r.query,query);
  assert.deepEqual(r.items,[item]);
  assert.equal(r.priceUnavailable,false);
  assert.equal(r.pages.length,1);
});

test('a local market excludes explicitly foreign prices in previews and later pages', async () => {
  const service = {search: async input => ({
    ...input, items: input.kind === 'shopping' ? [item, {...item,id:'foreign',price:'$10'}] : [],
  })};
  const previews = [];
  const result = await shoppingSearch(service,args,'u',p=>previews.push(p));
  assert.deepEqual(result.items,[item]);
  assert.deepEqual(previews[0].items,[item]);
  const more = await shoppingSearch(service,{...args,nextBatch:{start:12}},'u');
  assert.deepEqual(more.items,[item]);
});
