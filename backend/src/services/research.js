// A closed catalog: discovery may rank these reads, never add an operation.
// All request parameters are built here, never forwarded from generated UI.
const { planTool, refineTool, followUpQuery, shortlist, comparePrevious } = require('./researchPlan');
const { publicPlace, normalizeForecast } = require('./forecast');
const { catalogs, catalogInput, catalogRows, refineCatalog } = require('./catalog');
const { outingSchema, outingSearch, validPlace, hoursOf } = require('./outings');
const { review, checkClaims } = require('./evidenceReview');
const { shoppingSearch, comparePhoto, stores, amazonRows, SHOPPING_BATCH } = require('./shopping');
const { randomBytes, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { webSearch, findPlaces, findVideos, publicApiUrl } = require('./webTools');

// A continuation token for the next page of a video search, as the provider writes it.
const PAGE_TOKEN = /^ct2_[A-Za-z0-9_-]{100,32000}$/;
const endpoints = new Map([
  ['shopping', '/google/shopping'], ['local', '/google/local'],
  ['places', '/google/maps'], ['videos', '/youtube/search'],
  ...catalogs, ['web', '/free/search'],
]);
const provider = 'litescrape';
const clip = (s, max = 240) => typeof s === 'string' ? s.trim().slice(0, max) : '';
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
function link(s) {
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' && !u.username && !u.password && !u.hostname.endsWith('litescrape.com') && u.href.length <= 2000) return u.href;
  } catch { /* no usable source */ }
}

function normalize(rows, kind) {
  // Amazon and app stores return a whole provider page. Keep it for local
  // navigation while bounding the size of saved snapshots.
  const limit = kind === 'amazon' || catalogs.has(kind) ? 60 : kind === 'shopping' ? SHOPPING_BATCH : kind === 'videos' ? 30 : 12;
  const unique = new Map();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const title = clip(r.title || r.name);
    if (!title) continue;
    let url = link(r.link) || link(r.product_link) || link(r.mapsUrl) || link(r.url);
    if (!url && (kind === 'apps' || kind === 'games') && /^[a-z0-9_.]+$/i.test(r.product_id || ''))
      url = 'https://play.google.com/store/apps/details?id=' + encodeURIComponent(r.product_id);
    if (!url && ['local', 'places'].includes(kind) && r.place_id)
      url = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(title) + '&query_place_id=' + encodeURIComponent(r.place_id);
    if (kind === 'videos' && /^[a-zA-Z0-9_-]{11}$/.test(r.video_id || '')) url = 'https://www.youtube.com/watch?v=' + r.video_id;
    if (catalogs.has(kind) && !url) continue;
    const source = clip(r.source || r.developer || r.author || r.channel?.name || r.channel || r.type || (url && new URL(url).hostname), 100);
    const price = clip(r.price, 60);
    const detail = clip(r.address || r.snippet || r.summary || r.delivery || r.description, 350);
    const id = kind === 'places' && r.place_id ? digest(['place', r.place_id]) : digest([title, source, url || detail]);
    const key = ['shopping', 'amazon'].includes(kind) ? id : JSON.stringify([title, source, price, detail, url]).toLowerCase();
    if (unique.has(key)) continue;
    const rating = Number(r.rating);
    unique.set(key, {
      id,
      title, source, price, detail, url,
      ...(kind === 'places' && {
        lat: r.gps_coordinates?.latitude ?? r.lat, lng: r.gps_coordinates?.longitude ?? r.lng,
        ratingCount: r.reviews ?? r.ratingCount, website: link(r.website), openNow: r.openNow,
        hours: hoursOf(r.operating_hours), type: clip(r.type), summary: clip(r.summary),
        placeId: PLACE_ID.test(r.place_id || r.placeId || '') ? (r.place_id || r.placeId) : undefined,
      }),
      ...(kind === 'videos' && { published: clip(r.published_date || r.published) }),
      ...(!url && kind === 'shopping' && { searchUrl: 'https://www.google.com/search?q=' + encodeURIComponent(title + ' ' + source) }),
      image: kind === 'places' && r.photo?.startsWith(publicApiUrl() + '/api/media/') ? r.photo
        : kind === 'places' && /^https:\/\/lh\d\.googleusercontent\.com\//.test(r.thumbnail || '') ? googlePicture(r.thumbnail) : link(r.thumbnail || r.icon || r.photo),
      rating: rating > 0 && rating <= 5 ? rating : undefined,
      amount: price && Number.isFinite(r.extracted_price) && r.extracted_price >= 0 ? r.extracted_price : undefined,
    });
    if (unique.size === limit) break;
  }
  return [...unique.values()];
}

// DataForSEO's search is a queued read. The one POST target is fixed here,
// with exactly one page and no caller-controlled URL or search parameters.
function shoppingRows(output) {
  return (Array.isArray(output) ? output : []).flatMap(page => page.items || [])
    .filter(item => item.type === 'google_shopping_serp')
    .map(item => ({
      title: item.title, source: item.seller, link: item.url || item.shopping_url,
      price: Number.isFinite(item.price) && /^[A-Z]{3}$/.test(item.currency)
        ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: item.currency, minimumFractionDigits: 0 }).format(item.price) : '',
      extracted_price: item.price, rating: item.product_rating?.value,
      thumbnail: item.product_images?.[0], delivery: item.delivery_info?.delivery_message,
    }));
}

const STORE_CURRENCY = { in: 'INR', us: 'USD', gb: 'GBP', ca: 'CAD', au: 'AUD' };
const tidy = (v, max = 300) => typeof v === 'string' ? v.replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const priceNumber = p => { const m = String(p || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; };
// Amazon serves any size of a picture from the same name.
const amazonPicture = u => (link(u) || '').replace(/\._[^/]*_\.(jpg|png|webp)$/i, '._AC_SL800_.$1');

// Google serves a place photo at any size from the same address.
const googlePicture = (u, w = 800, h = 560) => (link(u) || '').replace(/=(?:w\d+-h\d+|s\d+|[a-z]+)?(-[a-z]+)*$/, `=w${w}-h${h}-k-no`);
const PLACE_ID = /^[A-Za-z0-9_-]{16,200}$/;
const REVIEW_ORDER = { best: 'qualityScore', newest: 'newestFirst', high: 'ratingHigh', low: 'ratingLow' };

/** One place's reviews page from Monid, reduced to what an app shows. */
function placeReviewsRecord(out, { placeId, sort }) {
  const info = out.place_info || {};
  const reviews = (out.reviews || []).slice(0, 10).map(r => {
    const sub = r.details || r.subratings || {};
    const num = v => (Number.isFinite(Number(v)) && Number(v) >= 1 && Number(v) <= 5 ? Number(v) : 0);
    return {
      id: tidy(r.review_id, 200), rating: num(r.rating),
      text: tidy(r.extracted_snippet?.original || r.snippet, 1200), when: tidy(r.date, 40), date: tidy(r.iso_date, 10),
      author: tidy(r.user?.name, 80), avatar: link(r.user?.thumbnail) || '', guide: r.user?.local_guide === true,
      authorReviews: Number(r.user?.reviews) || 0, likes: Number(r.likes) || 0,
      food: num(sub.food), service: num(sub.service), atmosphere: num(sub.atmosphere),
      photos: (r.images || []).map(u => googlePicture(u, 480, 480)).filter(Boolean).slice(0, 4),
      reply: tidy(r.response?.extracted_snippet?.original || r.response?.snippet, 500),
    };
  }).filter(r => r.rating && (r.text || r.photos.length));
  const topics = (out.topics || []).map(t => ({ name: tidy(t.keyword, 40), count: Number(t.mentions) || 0 }))
    .filter(t => t.name && t.count).sort((a, b) => b.count - a.count).slice(0, 10);
  return {
    placeId, sort, name: tidy(info.title, 120), address: tidy(info.address, 240), type: tidy(info.type, 60),
    rating: Number(info.rating) || 0, ratingCount: Number(info.reviews) || 0, topics, reviews,
  };
}

/** A product page and review rows from Monid, reduced to what an app shows. */
function amazonProductRecord(out, rows, { asin, domain, country }) {
  const p = out.product_results || {};
  const details = Object.entries(out.product_details || {})
    .map(([k, v]) => [tidy(k, 60).replace(/\s*:\s*$/, ''), tidy(String(v), 200).replace(/^:\s*/, '')])
    .filter(([k, v]) => k && v && !/customer reviews|best sellers rank|^asin$/i.test(k)).slice(0, 10)
    .map(([k, v]) => ({ k, v }));
  return {
    asin, url: 'https://www.' + domain + '/dp/' + asin, source: domain,
    title: tidy(p.title, 300), price: tidy(p.price, 40), amount: priceNumber(p.price), currency: STORE_CURRENCY[country] || '',
    rating: parseFloat(p.rating) || 0, reviewCount: Number(String(p.reviews || '').replace(/\D/g, '')) || 0,
    availability: tidy(p.availability, 80), description: tidy(p.description, 1500), image: amazonPicture(p.thumbnail),
    bullets: (Array.isArray(out.about_item) ? out.about_item : []).map(b => tidy(typeof b === 'string' ? b : b?.text || '', 400)).filter(Boolean).slice(0, 8),
    details,
    related: (Array.isArray(out.related_products) ? out.related_products : []).filter(r => /^[A-Z0-9]{10}$/.test(r?.asin || '') && r.title)
      .slice(0, 12).map(r => ({ asin: r.asin, title: tidy(r.title, 160), price: tidy(r.price, 40), url: 'https://www.' + domain + '/dp/' + r.asin })),
    // Two review shapes: {author, date, verified} and {reviewer, createdUtc, verifiedPurchase}.
    reviews: (Array.isArray(rows) ? rows : []).filter(r => r && (r.text || r.title)).slice(0, 10).map(r => ({
      title: tidy(r.title, 160), text: tidy(r.text, 1200), rating: Number(r.rating) || 0,
      date: tidy(r.date, 20) || (Number.isFinite(r.createdUtc) ? new Date(r.createdUtc * 1000).toISOString().slice(0, 10) : ''),
      verified: r.verified === true || r.verifiedPurchase === true, author: tidy(r.author || r.reviewer || '', 60),
      helpful: Number(r.helpful_votes ?? r.helpfulVotes) || 0, country: tidy(r.country || '', 40) })),
  };
}

function createResearch({ request = fetch, env = process.env, pause = delay } = {}) {
  const key = env.MONID_API_KEY?.trim();
  const kinds = key ? ['auto', ...endpoints.keys()] : env.GEMINI_API_KEY ? ['web'] : [];
  if (!key && env.GOOGLE_PLACES_API_KEY) kinds.push('places');
  if (!key && (env.YOUTUBE_API_KEY || env.GOOGLE_PLACES_API_KEY)) kinds.push('videos');
  const pending = new Map();
  const inspections = new Map();
  const usage = new Map();

  async function api(path, body, signal) {
    const res = await request('https://api.monid.ai/v1/' + path, {
      method: body ? 'POST' : 'GET', signal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error('Monid request failed (' + res.status + ').');
    return res.json();
  }

  // route: for an endpoint priced per route (a price table), the one route the call pins; only that route's price counts.
  async function inspect(endpoint, signal, provider = "litescrape", route = '') {
    const cacheKey = provider + ':' + endpoint + ':' + route;
    const cached = inspections.get(cacheKey);
    if (cached && cached.until > Date.now()) return cached.value;
    const spec = await api('inspect', { provider, endpoint }, signal);
    const p = spec.price?.type === 'PER_UNIT_MATRIX' && route
      ? spec.price.variants?.find(v => v?.when?.route === route)?.price
      : spec.price;
    const amount = p?.amount?.value ?? p?.amount;
    const currency = p?.amount?.currency ?? p?.currency;
    if (spec.provider !== provider || spec.endpoint !== endpoint || (spec.method && spec.method !== (['dataforseo','crawl4ai','anyapi'].includes(provider) ? 'POST' : 'GET')) ||
        currency !== 'USD' || p?.type !== 'PER_CALL' ||
        !Number.isFinite(amount) || amount < 0 || amount > 0.01)
      throw new Error('Monid pricing or endpoint outside the approved search budget.');
    inspections.set(cacheKey, { value: spec, until: Date.now() + 300000 });
    return spec;
  }

  async function runRead(selected, endpoint, input, userId, signal) {
    const today = new Date().toISOString().slice(0, 10);
    if (usage.get('day') !== today) { usage.clear(); usage.set('day', today); }
    const count = usage.get(userId) || 0;
    if (count >= (Number(env.MONID_DAILY_LIMIT) || 50)) throw new Error('Daily Monid search limit reached.');
    usage.set(userId, count + 1);
    let run = await api('run', { provider: selected, endpoint, input }, signal);
    for (let attempt = 0; run.status === 'RUNNING' && attempt < 35; attempt++) {
      if (!/^[a-z0-9_-]+$/i.test(run.runId || '')) break;
      await pause(Math.min(400 * (attempt + 1), 1800), undefined, { signal });
      run = await api('runs/' + run.runId, null, signal);
    }
    const status = run.providerResponse?.httpStatus;
    if (run.status !== 'COMPLETED' || !(status >= 200 && status < 300))
      throw new Error('Monid search did not return usable results.');
    return run;
  }

  async function forecast(args, userId) {
    const place = publicPlace(args?.place);
    const days = args?.days, tomorrow = args?.tomorrow === true;
    const count = days + Number(tomorrow);
    if (!key || !userId || !Number.isInteger(days) || days < 1 || count > 16)
      throw new Error('Daily forecasts cover up to 16 days including today.');
    const id = JSON.stringify([userId, 'forecast', place, days, tomorrow]);
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const signal = AbortSignal.timeout(35000);
      const endpoint = '/open-meteo/forecast';
      const spec = await inspect(endpoint, signal, 'crawl4ai');
      if (spec.method !== 'POST' || spec.metrics?.status === 'outage') throw new Error('Forecast unavailable.');
      const run = await runRead('crawl4ai', endpoint, { body: { place, days: count } }, userId, signal);
      return normalizeForecast(run.output?.rows || run.output?.data?.rows, {place,days,tomorrow});
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
  }

  async function monid(kind, query, country, userId, position = 0, page = '', near = null) {
    const signal = AbortSignal.timeout(kind === 'shopping' || kind === 'auto' ? 65000 : catalogs.has(kind) ? 35000 : 18000);
    if (kind === 'auto') {
      const matches = await api('discover', { query, limit: 12 }, signal);
      const match = matches.results?.find(r => ((r.provider === provider && r.endpoint !== '/free/search') || (r.provider === 'tinyfish' && r.endpoint === '/free/search')) && [...endpoints.values()].includes(r.endpoint));
      kind = [...endpoints].find(([, path]) => path === match?.endpoint)?.[0] || 'web';
    }
    let endpoint = kind === 'amazon' ? '/amazon/search' : endpoints.get(kind);
    let selected = kind === 'web' ? 'tinyfish' : provider;
    const spec = await inspect(endpoint, signal, selected);
    const params = { q: query, ...(country && { gl: country }), ...(kind === 'shopping' && { num: SHOPPING_BATCH, ...(position && { start: position }) }), ...(kind === 'places' && { type: 'search', ...(near && { ll: `@${near.lat},${near.lng},${near.m}m`, nearby: true }) }) };
    const fields = spec.input || spec.inputSchema?.properties;
    let input = fields?.queryParams ? { queryParams: params } : params;
    if (catalogs.has(kind)) input = { queryParams: catalogInput(kind, query, country) };
    if (kind === 'amazon') input = { queryParams: { k: query, amazon_domain: stores.get(country), ...(position && { page: position }) } };
    if (kind === 'web') input = { queryParams: { query: country ? query + ' ' + country.toUpperCase() : query } };
    // The next page of the same video search: the provider takes its token alone.
    if (kind === 'videos' && page) input = { queryParams: { page_token: page } };
    if (position && spec.metrics?.status === 'outage') throw new Error('More results are temporarily unavailable.');
    if (spec.metrics?.status === 'outage' && kind === 'shopping' && country) {
      const location = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }).of(country.toUpperCase());
      if (location) {
        selected = 'dataforseo';
        endpoint = '/google-shopping/products';
        await inspect(endpoint, signal, selected);
        input = { body: { keyword: query, location_name: location, language_code: 'en', depth: 12 } };
      }
    }
    const run = await runRead(selected, endpoint, input, userId, signal);
    if (selected === 'dataforseo') return { via: 'Monid · DataForSEO', kind, items: normalize(shoppingRows(run.output), kind) };
    const data = run.output?.data || run.output || {};
    const rows = kind === 'amazon' ? amazonRows(data, country) : kind === 'web' ? data.results : catalogs.has(kind) ? catalogRows(kind, data)
      : kind === 'videos' ? data.video_results : kind === 'shopping' ? [...(data.shopping_results || []),
      ...(data.categorized_shopping_results || []).flatMap(g => g.shopping_results || g.results || [])]
      : ['local', 'places'].includes(kind) ? data.local_results : data.organic_results;
    const items = normalize(rows || [], kind);
    if (kind === 'shopping' || kind === 'amazon') {
      const more = kind === 'shopping' ? rows.length >= SHOPPING_BATCH
        : data.pagination ? Boolean(data.pagination.next || data.pagination.next_page) : rows.length >= SHOPPING_BATCH;
      return { via: 'Monid · Litescrape', kind, items, more };
    }
    if (kind === 'places') {
      const mapped = items.filter(validPlace);
      if (mapped.length && (mapped.some(i => i.image) || !env.GOOGLE_PLACES_API_KEY)) return { via: 'Monid · Litescrape', kind, items: mapped };
      throw new Error('Missing map details.');
    }
    if (kind === 'videos') {
      const playable = items.filter(i => /^https:\/\/www\.youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}$/.test(i.url || '') && i.image);
      if (!playable.length) throw new Error('No playable videos.');
      const next = [data.next_page_token, data.pagination?.next_page_token, data.serpapi_pagination?.next_page_token].find(t => typeof t === 'string' && PAGE_TOKEN.test(t)) || '';
      return { via: 'Monid · Litescrape', kind, items: playable, next };
    }
    if (kind === 'web' && !items.some(i => i.url && i.detail)) throw new Error('No web sources.');
    return { via: kind === 'web' ? 'Monid · TinyFish' : 'Monid · Litescrape', kind, items };
  }

  async function search(args, userId, start = 0) {
    const query = clip(args?.query, 300);
    const page = kind => (kind === 'videos' && typeof args?.page === 'string' && PAGE_TOKEN.test(args.page) ? args.page : '');
    const kind = args?.kind;
    const country = clip(args?.country).toLowerCase();
    if (!userId || !query || !kinds.includes(kind) || (country && !/^[a-z]{2}$/.test(country)))
      throw new Error('Choose an available search type, a query and an optional two-letter country.');
    // A point to search around (places only), rounded to about 100 m before it leaves the server.
    const lat = Number(args?.near?.lat), lng = Number(args?.near?.lng);
    const near = kind === 'places' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)
      ? { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000, m: Math.min(20000, Math.max(500, Math.round(Number(args.near.m) || 3000))) } : null;
    const id = JSON.stringify([userId, kind, query, country, start, page(kind), near]);
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      let result;
      if (key) {
        try { result = await monid(kind, query, country, userId, start, page(kind), near); }
        catch (err) {
          const fallback = { places: env.GOOGLE_PLACES_API_KEY, videos: env.YOUTUBE_API_KEY || env.GOOGLE_PLACES_API_KEY, web: env.GEMINI_API_KEY };
          if (!fallback[kind]) throw err;
        }
      }
      if (!result && kind === 'places') result = { via: 'Google Places', items: normalize((await findPlaces(query, 10)).places, kind) };
      else if (!result && kind === 'videos') result = { via: 'YouTube', items: normalize((await findVideos(query, 10)).videos, kind) };
      else if (!result) {
        const out = await webSearch(query);
        result = { via: 'Google Search', items: normalize(out.sources, kind), findings: out.findings };
      }
      if (kind === 'auto' && result.kind === 'shopping') {
        result.nextBatch = result.more ? { start: SHOPPING_BATCH } : null;
      }
      return { searchId: digest([query, country, result.kind]), query, country, kind, ...result, checkedAt: new Date().toISOString() };
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
  }

  const available = kinds.includes('places') ? [...kinds, 'outing'] : kinds;
  const tools = kinds.length ? [{
    name: 'research', description: 'One public lookup for a live board. Use a suggested kind or search_tools. country is a two-letter market. picture is a 1-based shopping photo number.',
    input_schema: { type: 'object', additionalProperties: false, required: ['kind','query'], properties: {
      kind: { type: 'string', enum: available }, ...(available.includes('outing') && { outing: outingSchema }), query: { type: 'string', maxLength: 300 },
      picture: { type: 'integer', minimum: 1 },
      country: { type: 'string' },
    } },
  }] : [];
  if (key) tools.push(planTool(), refineTool);

  async function amazon(query, country, userId, page = 0) {
    if (!userId || !stores.has(country)) throw new Error('Unavailable market');
    const id = JSON.stringify([userId, 'amazon', query, country, page]);
    if (!pending.has(id)) {
      pending.set(id, monid('amazon', query, country, userId, page).finally(() => pending.delete(id)));
    }
    const result = await pending.get(id);
    return { ...result, query, country, searchId: digest([query, country, 'shopping']), checkedAt: new Date().toISOString() };
  }

  // One Amazon product: its page (price, description, bullet points, specs, related items) and
  // its latest customer reviews, two reads run side by side. A failed review read leaves reviews empty.
  async function amazonProduct(args, userId) {
    const country = String(args?.country || 'us').toLowerCase();
    const asin = String(args?.asin || '').match(/(?:^|\/dp\/|\/gp\/product\/)([A-Z0-9]{10})(?:[/?]|$)/)?.[1];
    if (!key || !userId || !asin || !stores.has(country)) throw new Error('Choose a product from the results first.');
    const domain = stores.get(country);
    const id = JSON.stringify([userId, 'amazon-product', asin, country]);
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const signal = AbortSignal.timeout(60000);
      // Reviews: crawl4ai reads amazon.com only (and is quicker); anyapi reads the other marketplaces.
      const [reviewer, reviewEndpoint, reviewInput] = country === 'us'
        ? ['crawl4ai', '/amazon/reviews', { body: { product: asin, limit: 10, timeout: 45 } }]
        : ['anyapi', '/amazon.reviews', { body: { product: 'https://www.' + domain + '/dp/' + asin, limit: 10, route: 'badger' } }];
      // anyapi prices by route; the default route charges per review, so the call pins the flat-priced one.
      await Promise.all([inspect('/amazon/product', signal, 'litescrape'), inspect(reviewEndpoint, signal, reviewer, reviewInput.body.route || '')]);
      const [page, reviews] = await Promise.allSettled([
        runRead('litescrape', '/amazon/product', { queryParams: { asin, amazon_domain: domain } }, userId, signal),
        runRead(reviewer, reviewEndpoint, reviewInput, userId, signal),
      ]);
      if (page.status !== 'fulfilled') throw new Error('That product page could not be read. Try again.');
      const out = reviews.status === 'fulfilled' ? reviews.value.output || {} : {};
      return amazonProductRecord(page.value.output || {}, out.rows || out.data?.items || [], { asin, domain, country });
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
  }

  // One place's reviews (rating, text, food/service/atmosphere marks, photos, the owner's reply) and the
  // topics people mention, in one read. sort: best (default), newest, high or low.
  async function placeReviews(args, userId) {
    const placeId = String(args?.placeId || '').trim().match(/(?:^|query_place_id=)([A-Za-z0-9_-]{16,200})$/)?.[1];
    const sort = REVIEW_ORDER[args?.sort] ? args.sort : 'best';
    if (!key || !userId || !placeId) throw new Error('Choose a place from the results first.');
    const id = JSON.stringify([userId, 'place-reviews', placeId, sort]);
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const signal = AbortSignal.timeout(60000);
      await inspect('/google/reviews', signal, 'litescrape');
      const run = await runRead('litescrape', '/google/reviews', { queryParams: { place_id: placeId, num: 10, hl: 'en', sort_by: REVIEW_ORDER[sort], timeout: 45 } }, userId, signal);
      return placeReviewsRecord(run.output?.data || run.output || {}, { placeId, sort });
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
  }

  function lookup(args, userId, preview) {
    if (args?.kind === 'outing' && available.includes('outing')) return outingSearch({ search }, args, userId, preview);
    if (key && catalogs.has(args?.kind)) return search(args, userId).then(async first => {
      if (first.items.length) return first;
      const query = refineCatalog(args.kind, first.query);
      if (!query) return first;
      try {
        const retry = await search({ kind: first.kind, query, country: first.country }, userId);
        return { ...retry, query: first.query, searchId: first.searchId, refinedQuery: query };
      } catch {
        return first;
      }
    });
    return key && args?.kind === 'shopping'
      ? shoppingSearch({ search, amazon }, args, userId, preview)
      : search(args, userId);
  }
  return { tools, search, lookup, ...(key && { forecast, amazon, amazonProduct, placeReviews }) };
}

// Each turn has a private reference table. Only used results go into the saved
// board. The model never writes the card data, even on edits.
function researchTurn(board, userId, service = research, { pictures = [], emit = () => {}, compare = comparePhoto, request = '' } = {}) {
  const enabled = service.tools?.find(t => t.name === 'research')?.input_schema.properties.kind.enum;
  const snapshots = new Map();
  for (const section of board?.sections || []) {
    for (const [id, value] of Object.entries(section.research || {})) snapshots.set(id, value);
  }
  const fresh = new Set();
  const requiredPanels = new Set();
  const preserve = new Set();
  let remaining = 5;
  // Repeated model calls during a repair reuse the original prices, photo
  // verdicts and reference. A refresh begins a new turn with an empty cache.
  const cache = new Map();
  function lookup(args) {
    // Preserve an explicit market even when the model drops it in a batch.
    if (args?.kind === 'shopping' && !args.country && /₹|\b(?:India|INR)\b/i.test(request)
        && !/\b(?:US|USA|UK|UAE|Canada|Australia|USD|GBP|EUR)\b|[$£€]/.test(request)) {
      args = { ...args, country: 'in' };
    }
    // Catalogue searches are case insensitive. Keep punctuation, variants,
    // market and photo number distinct. Never reuse a different user's turn.
    const key = (args?.kind === 'shopping' || catalogs.has(args?.kind)) && typeof args.query === 'string'
      ? JSON.stringify([args.kind, args.query.trim().replace(/\s+/g, ' ').toLowerCase(),
        String(args.country || '').toLowerCase(), args.picture])
      : JSON.stringify([args?.kind, args?.query, args?.country, args?.picture, args?.outing]);
    if (!cache.has(key)) cache.set(key, search(args).catch(err => { cache.delete(key); throw err; }));
    return cache.get(key);
  }
  async function search(args) {
    if (!args || typeof args.query !== 'string' || !args.query.trim()) throw new Error('A public query is required.');
    if (service.tools && !enabled?.includes(args.kind))
      throw new Error('Unavailable research kind. Call search_tools with your goal and use a returned kind.');
    if (--remaining < 0) throw new Error('Search budget reached. Use existing results.');
    const picture = args?.picture;
    const term = String(args?.query || '') + (args?.kind === 'outing' ? JSON.stringify(args.outing || {}) : '');
    if (/\/api\/media\/picture\/|data:image\//i.test(term) ||
        pictures.some(p => p.id && term.toLowerCase().includes(p.id.toLowerCase()))) {
      throw new Error('Search public words only. Refer to a private picture by its number.');
    }
    if (picture != null && (args.kind !== 'shopping' || !Number.isInteger(picture) || !pictures[picture - 1])) {
      throw new Error('Choose an attached picture number for shopping, or omit picture for a text search.');
    }
    if (/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.\w+)/i.test(term))
      throw new Error('Use only public search words, without personal addresses or URLs.');
    const result = await service.lookup({ kind: args.kind, query: args.query, country: args.country, ...(args.kind === 'outing' && { outing: args.outing }) }, userId, preview => emit({ type: 'research_preview', preview }));
    if ((catalogs.has(result.kind) || result.kind === 'videos') && result.items.length) {
      const items = result.items.slice(0, 3).map(({ title, source, url, image, price }) => ({ title, source, url, image, price }));
      emit({ type: 'research_preview', preview: { type: 'pages', query: result.query, via: result.via, items } });
    }
    const prior = result.searchId && [...snapshots.values()].find(s => s.searchId === result.searchId && s.pictureId);
    const original = picture ? pictures[picture - 1] : prior && pictures.find(p => p.id === prior.pictureId);
    const ref = 'r_' + randomBytes(5).toString('hex');
    const { findings, ...snapshot } = result;
    if ((original || prior) && snapshot.kind === 'shopping') {
      // A refresh without access to the private photo cannot verify the
      // replacement images. Keep the requirement and withhold the ranking.
      snapshot.pictureId = original?.id || prior.pictureId;
      if (original && snapshot.items.some(item => item.image)) {
        emit({ type: 'tool_start', tool: 'compare_photo' });
        snapshot.items = await compare(original, snapshot.items);
      }
    }
    snapshots.set(ref, snapshot);
    if (snapshot.items.length || snapshot.pages?.length || snapshot.clips?.length) fresh.add(ref);
    const { pictureId, nextBatch, more, ...publicData } = snapshot;
    // The generated program references the snapshot. Keep long media URLs and
    // weekly schedules out of the model context, while preserving them on the board.
    const count = snapshot.items.length;
    const sample = snapshot.kind === 'shopping' || catalogs.has(snapshot.kind) ? snapshot.items.slice(0, 12) : snapshot.items;
    if (sample.length < count) publicData.count = count;
    const items = sample.map(({ image, id, searchUrl, ...item }) =>
      snapshot.kind === 'outing' ? { title: item.title, group: item.group, address: item.detail, rating: item.rating, price: item.price } : item);
    if (snapshot.kind === 'outing') publicData.clips = snapshot.clips.map(({ title, source }) => ({ title, source }));
    return {
      label: result.via + ' · ' + count + ' results',
      payload: { ref, ...publicData, items, findings, review: review(snapshot), display: 'LiveResults("' + ref + '")' },
    };
  }
  async function plan(tasks) {
    if (!Array.isArray(tasks) || tasks.length < 2 || tasks.length > 4)
      throw new Error('Plan two to four independent searches.');
    const settled = await Promise.allSettled(tasks.map(lookup));
    const results = [], gaps = [];
    for (const [i, outcome] of settled.entries()) {
      if (outcome.status === 'rejected' || !fresh.has(outcome.value.payload.ref)) {
        gaps.push({ task: i + 1, reason: outcome.status === 'rejected' ? outcome.reason.message : 'No results' });
        continue;
      }
      const { payload } = outcome.value;
      if (results.some(p => p.ref === payload.ref)) continue;
      requiredPanels.add(payload.ref);
      results.push({ ...payload, task: i + 1, count: payload.count ?? payload.items.length, items: payload.items.slice(0, 4) });
    }
    return { results, gaps };
  }

  async function refine(change) {
    const previous = snapshots.get(change?.ref);
    if (previous?.kind !== 'shopping') throw new Error('Use an existing shopping reference from this board.');
    const query = followUpQuery(previous.query, change);
    const picture = pictures.findIndex(p => p.id === previous.pictureId);
    if (previous.pictureId && picture < 0) throw new Error('The original photo is unavailable. Ask for it again before comparing.');
    const hadPrices = previous.items.some(item => item.price);
    if (hadPrices) preserve.add(change.ref);
    const result = await lookup({ kind: 'shopping', query, country: previous.country, ...(picture >= 0 && { picture: picture + 1 }) });
    const snapshot = snapshots.get(result.payload.ref);
    const difference = comparePrevious(previous, shortlist(board, change.ref, previous), snapshot);
    if (result.payload.review.lowestListed) preserve.delete(change.ref);
    if (!preserve.has(change.ref)) return { ...result, payload: { ...result.payload, difference } };
    return { ...result, payload: {
      ...result.payload, difference, keep: 'LiveResults("' + change.ref + '")',
      guidance: 'No comparable current prices. Keep the original panel and saved picks. Say the comparison is inconclusive. Show new leads separately only if present. Never quote a previous price as current.',
    } };
  }

  function bind(code) {
    const refs = [...code.matchAll(/\bLiveResults\s*\(\s*"([^"]+)"\s*\)/g)].map(m => m[1]);
    if (refs.length !== (code.match(/\bLiveResults\s*\(/g) || []).length || refs.some(id => !snapshots.has(id)))
      throw new Error('Use LiveResults with one quoted reference returned by research in this conversation.');
    return refs.length ? Object.fromEntries(refs.map(id => [id, snapshots.get(id)])) : undefined;
  }
  function bindNew(code, input = {}) {
    const bound = bind(code);
    const missing = [...requiredPanels].filter(ref => !bound?.[ref]);
    if (missing.length) throw new Error('Missing planned results. Include ' + missing.map(ref => 'LiveResults("' + ref + '")').join(', ') + ' in the visible layout.');
    const kinds = new Set([...fresh].map(ref => snapshots.get(ref).kind).filter(k => catalogs.has(k) || ['shopping', 'outing'].includes(k)));
    for (const kind of kinds.size ? kinds : [null]) {
      const required = [...fresh].filter(ref => !kind || snapshots.get(ref).kind === kind);
      if (!required.length || required.some(ref => bound?.[ref])) continue;
      throw new Error('This board needs its live source. Include at least one of ' +
        required.map(ref => 'LiveResults("' + ref + '")').join(', ') +
        ' in the visible layout. Remove any manual copies of the list and duplicate filters.');
    }
    checkClaims(bound, [input.title, input.subtitle, input.say, code, JSON.stringify(input.state)].join('\n'), request);
    return bound;
  }
  function checkEdit(sections, input = {}) {
    const code = sections.map(s => s.code).join('\n');
    if (preserve.size) {
      const bound = bind(code);
      for (const ref of preserve) {
        if (!bound?.[ref]) throw new Error('No verified replacement prices. Keep LiveResults("' + ref + '") for the previous shortlist and put any new leads separately.');
      }
    }
    if (fresh.size) return bindNew(code, input);
    if (![...snapshots.values()].some(s => s.kind === 'shopping')) return;
    // Ordinary follow-ups can reuse saved evidence. Preserve unchanged
    // budget labels, but validate new prices even on a state-only edit.
    const bound = bind(code);
    const previous = (board?.sections || []).map(s => s.code).join('\n');
    checkClaims(bound, [input.title, input.subtitle, input.say, JSON.stringify(input.state)].join('\n'), request);
    checkClaims(bound, code, request, previous);
  }
  function fallback() {
    const refs = [...new Set([...requiredPanels, ...fresh])];
    if (!refs.length) return;
    return 'root = Stack([' + refs.map(ref => 'LiveResults("' + ref + '")').join(', ') + '])';
  }
  return { lookup, plan, refine, bind, bindNew, checkEdit, fallback };
}

const research = createResearch();
module.exports = { placeReviewsRecord, googlePicture,
  amazonProductRecord, research, createResearch, researchTurn, normalize };
