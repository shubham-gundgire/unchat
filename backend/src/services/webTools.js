/**
 * Live facts from the web: a grounded web search, places (with photos,
 * ratings and positions) and videos. Each provider is optional and switched
 * on by its key, so a deployment without a key simply does not offer the tool.
 *
 *   GEMINI_API_KEY          web_search (Google Search grounding)
 *   GOOGLE_PLACES_API_KEY   find_places (Places API) and, unless
 *   YOUTUBE_API_KEY         is set separately, find_videos (YouTube Data API)
 */
const crypto = require('crypto');
const db = require('../db');

const SEARCH_MODEL = process.env.WEB_SEARCH_MODEL || 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 20000;

function publicApiUrl() {
  return (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 4001}`).replace(/\/$/, '');
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!res.ok) {
    const reason = data?.error?.message || text.slice(0, 200);
    throw new Error(`${new URL(url).hostname} answered ${res.status}: ${reason}`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Web search
// ---------------------------------------------------------------------------

async function webSearch(query) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Web search is not configured (GEMINI_API_KEY)');
  const q = String(query || '').trim().slice(0, 400);
  if (!q) throw new Error('The search query is empty');

  const data = await fetchJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${SEARCH_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Search the web and report what you find for: ${q}\n\nWrite the facts plainly and completely: names, numbers, dates, prices, steps, quotes. No introduction, no advice about what to do next.`,
              },
            ],
          },
        ],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2400 },
      }),
    }
  );

  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts || []).map((p) => p.text || '').join('').trim();
  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const seen = new Set();
  const sources = [];
  for (const c of chunks) {
    const uri = c?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ title: c.web.title || '', url: uri });
    if (sources.length >= 8) break;
  }
  if (!text) throw new Error('The search returned nothing');
  return { query: q, findings: text.slice(0, 9000), sources };
}

// ---------------------------------------------------------------------------
// Media references: a short public address for a picture that needs our key
// ---------------------------------------------------------------------------

async function mediaRef(kind, ref) {
  const id = crypto.createHash('sha256').update(`${kind}:${ref}`).digest('base64url').slice(0, 16);
  await db.query(
    'INSERT INTO media_refs (id, kind, ref) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING',
    [id, kind, ref]
  );
  return `${publicApiUrl()}/api/media/${id}`;
}

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

const PRICE = {
  PRICE_LEVEL_FREE: 'Free',
  PRICE_LEVEL_INEXPENSIVE: '$',
  PRICE_LEVEL_MODERATE: '$$',
  PRICE_LEVEL_EXPENSIVE: '$$$',
  PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
};

async function findPlaces(query, limit = 8) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error('Place search is not configured (GOOGLE_PLACES_API_KEY)');
  const q = String(query || '').trim().slice(0, 300);
  if (!q) throw new Error('The place query is empty');
  const pageSize = Math.min(Math.max(Number(limit) || 8, 1), 12);

  const data = await fetchJson('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': [
        'places.id',
        'places.displayName',
        'places.formattedAddress',
        'places.shortFormattedAddress',
        'places.location',
        'places.rating',
        'places.userRatingCount',
        'places.priceLevel',
        'places.primaryTypeDisplayName',
        'places.editorialSummary',
        'places.googleMapsUri',
        'places.websiteUri',
        'places.currentOpeningHours.openNow',
        'places.photos.name',
      ].join(','),
    },
    body: JSON.stringify({ textQuery: q, pageSize }),
  });

  const places = [];
  for (const p of data?.places || []) {
    const photoName = p.photos?.[0]?.name;
    places.push({
      name: p.displayName?.text || '',
      placeId: p.id || undefined,
      type: p.primaryTypeDisplayName?.text || undefined,
      summary: p.editorialSummary?.text || undefined,
      address: p.shortFormattedAddress || p.formattedAddress || undefined,
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      rating: p.rating,
      ratingCount: p.userRatingCount,
      price: PRICE[p.priceLevel] || undefined,
      openNow: p.currentOpeningHours?.openNow,
      photo: photoName ? await mediaRef('place-photo', photoName) : undefined,
      mapsUrl: p.googleMapsUri || undefined,
      website: p.websiteUri || undefined,
    });
  }
  return { query: q, count: places.length, places };
}

// ---------------------------------------------------------------------------
// Videos
// ---------------------------------------------------------------------------

async function findVideos(query, limit = 6) {
  const key = process.env.YOUTUBE_API_KEY || process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error('Video search is not configured (YOUTUBE_API_KEY)');
  const q = String(query || '').trim().slice(0, 300);
  if (!q) throw new Error('The video query is empty');
  const max = Math.min(Math.max(Number(limit) || 6, 1), 10);

  const data = await fetchJson(
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=${max}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`
  );
  const decode = (s) =>
    String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  const videos = (data?.items || [])
    .filter((it) => it?.id?.videoId)
    .map((it) => ({
      title: decode(it.snippet?.title),
      channel: decode(it.snippet?.channelTitle),
      published: (it.snippet?.publishedAt || '').slice(0, 10),
      url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
      thumbnail: it.snippet?.thumbnails?.high?.url || it.snippet?.thumbnails?.medium?.url,
    }));
  return { query: q, count: videos.length, videos };
}

// ---------------------------------------------------------------------------
// Tool definitions offered to the model (only those whose key is present)
// ---------------------------------------------------------------------------

function webToolDefs() {
  const defs = [];
  if (process.env.MONID_API_KEY || process.env.GEMINI_API_KEY) {
    defs.push({
      name: 'web_search',
      description:
        'Search the live web (Google) and get the findings with their sources. Use it for anything that is true today rather than timeless: news, prices, schedules, results, opening times, recent releases, "best" or "top" lists, anything about a named real business or event, and any fact you are not sure of. Several searches can be requested in one turn; they run at the same time.',
      input_schema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'What to look up, as you would type it into a search engine.' } },
        required: ['query'],
      },
    });
  }
  if (process.env.MONID_API_KEY || process.env.GOOGLE_PLACES_API_KEY) {
    defs.push({
      name: 'find_places',
      description:
        'Find real places (cafes, restaurants, hotels, sights, shops, venues) and get, for each: name, type, address, latitude and longitude, rating and number of ratings, price level, open now, a photo address, a maps link and its website. Use it whenever the answer names places a person could go to, so that every place shown is real, has its photo and sits at its true position on a map.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What and where, e.g. "specialty coffee in Koregaon Park Pune" or "things to see in Kyoto".' },
          limit: { type: 'number', description: 'How many places, 1 to 12 (default 8).' },
        },
        required: ['query'],
      },
    });
  }
  if (process.env.MONID_API_KEY || process.env.YOUTUBE_API_KEY || process.env.GOOGLE_PLACES_API_KEY) {
    defs.push({
      name: 'find_videos',
      description:
        'Find real videos on YouTube and get, for each: title, channel, date, a thumbnail address and the watch address (playable by the Video component). Use it when watching would help: a how-to, a recipe, highlights, a talk, a trailer, a walkthrough.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to find.' },
          limit: { type: 'number', description: 'How many videos, 1 to 30 (default 6).' },
        },
        required: ['query'],
      },
    });
  }
  return defs;
}

const WEB_TOOL_NAMES = new Set(['web_search', 'find_places', 'find_videos']);

// Preserve the existing map, video and source contracts for both agent calls
// and older generated apps. Only the server chooses the underlying provider.
// Settings for the video search: the most a single call returns, and the provider pages it may read for them.
const MAX_VIDEOS = Number(process.env.VIDEO_SEARCH_MAX) || 30;
const VIDEO_PAGES = Number(process.env.VIDEO_SEARCH_PAGES) || 3;

function presentResults(result, limit) {
  const { query, kind, via, items } = result;
  const rows = items.slice(0, Math.max(1, Math.min(Number(limit) || (kind === 'videos' ? 6 : 8), kind === 'videos' ? MAX_VIDEOS : 12)));
  let payload;
  if (kind === 'places') {
    const places = rows.map(i => ({
      name: i.title, type: i.type, address: i.detail, lat: i.lat, lng: i.lng, rating: i.rating,
      ratingCount: i.ratingCount, price: i.price, openNow: i.openNow, hours: i.hours,
      photo: i.image, mapsUrl: i.url, website: i.website, summary: i.summary, placeId: i.placeId,
    }));
    payload = { places, count: places.length };
  } else if (kind === 'videos') {
    const videos = rows.map(i => ({ title: i.title, channel: i.source, thumbnail: i.image, url: i.url, published: i.published }));
    // next fetches the videos after these (empty when there are no more).
    payload = { videos, count: videos.length, next: result.next || '' };
  } else {
    const sources = rows.filter(i => i.url).map(i => ({ title: i.title, url: i.url }));
    const findings = result.findings || rows.map(i => i.title + ' — ' + i.detail).join('\n');
    payload = { findings, sources };
  }
  return { label: via + ' · ' + rows.length + ' results', payload: { query, via, ...payload } };
}

async function runWebTool(name, input, userId) {
  if (process.env.MONID_API_KEY && userId && WEB_TOOL_NAMES.has(name)) {
    const kind = { web_search: 'web', find_places: 'places', find_videos: 'videos' }[name];
    const { research } = require('./research');
    const near = kind === 'places' && Number.isFinite(Number(input?.lat)) && Number.isFinite(Number(input?.lng)) && input?.lat !== '' ? { lat: Number(input.lat), lng: Number(input.lng), m: input.radius } : undefined;
    const result = await research.search({ kind, query: input?.query, page: input?.page, near }, userId);
    // More videos than one provider page holds: follow its next pages, a few at most.
    const want = Math.min(Math.max(Number(input?.limit) || 6, 1), MAX_VIDEOS);
    for (let pages = 1; kind === 'videos' && result.items.length < want && result.next && pages < VIDEO_PAGES; pages++) {
      const more = await research.search({ kind, query: input?.query, page: result.next }, userId).catch(() => null);
      if (!more) break;
      const seen = new Set(result.items.map(i => i.url));
      result.items = [...result.items, ...more.items.filter(i => !seen.has(i.url))];
      result.next = more.next || '';
    }
    return presentResults(result, input?.limit);
  }
  if (name === 'web_search') {
    const out = await webSearch(input?.query);
    return { label: `Searched the web for "${out.query.slice(0, 48)}"`, payload: out };
  }
  if (name === 'find_places') {
    const out = await findPlaces(input?.query, input?.limit);
    return { label: `Found ${out.count} places for "${out.query.slice(0, 40)}"`, payload: out };
  }
  if (name === 'find_videos') {
    const out = await findVideos(input?.query, input?.limit);
    return { label: `Found ${out.count} videos for "${out.query.slice(0, 40)}"`, payload: out };
  }
  throw new Error(`Unknown web tool: ${name}`);
}

module.exports = { presentResults, webToolDefs, runWebTool, WEB_TOOL_NAMES, webSearch, findPlaces, findVideos, publicApiUrl };
