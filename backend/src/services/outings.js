// A search plan describes public interests in visit order. Every result must
// come from a configured read-only adapter, including optional schedules/media.
const { createHash } = require('node:crypto');

const outingSchema = {
  type: 'object', additionalProperties: false, required: ['stops'],
  description: 'Only for outing. Put location in query, place searches in stops, in visit order.',
  properties: {
    stops: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', maxLength: 90 } },
    days: { type: 'integer', minimum: 1, maximum: 7 },
    listings: { type: 'string', maxLength: 120, description: 'Schedule query' },
    videos: { type: 'string', maxLength: 120, description: 'Trailer or guide query' },
  },
};

function clean(value, max = 120) {
  if (typeof value !== 'string' || value.length > max || /https?:|data:|\/api\/media\/|@/i.test(value))
    throw new Error('Use short public place names and search terms only.');
  return value.trim().replace(/\s+/g, ' ');
}

function outingInputs(args) {
  const query = clean(args.query);
  const country = clean(args.country ?? '', 2).toLowerCase();
  const { stops, days = 1, listings, videos } = args.outing || {};
  if (!query || (country && !/^[a-z]{2}$/.test(country)) || !Array.isArray(stops) || !stops.length || stops.length > 3 ||
      !Number.isInteger(days) || days < 1 || days > 7)
    throw new Error('Give a location, one to three kinds of places and one to seven days.');
  const groups = [...new Set(stops.map(s => clean(s, 90)))];
  if (groups.includes('')) throw new Error('Each stop needs a search term.');
  const outing = { stops: groups, days, ...(listings && { listings: clean(listings) }), ...(videos && { videos: clean(videos) }) };
  return { kind: 'outing', query, country, outing };
}

function validPlace(p) {
  return p?.id && p.title && p.url && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
    Number.isFinite(p.lng) && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
}

function hoursOf(hours) {
  if (!hours || typeof hours !== 'object') return undefined;
  const week = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const pairs = week.filter(day => typeof hours[day] === 'string' && hours[day].trim()).map(day => [day, hours[day].slice(0, 120)]);
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

async function outingSearch(service, args, userId, preview = () => {}) {
  if (!userId) throw new Error('Sign in to search for places.');
  const request = outingInputs(args);
  const { query, country, outing } = request;
  const tasks = outing.stops.map(group => ({ kind: 'places', group, query: group + ' in ' + query }));
  if (outing.listings) tasks.push({ kind: 'web', group: 'Listings', query: outing.listings + ' ' + query });
  if (outing.videos) tasks.push({ kind: 'videos', group: 'Videos', query: outing.videos });
  const seen = new Set();
  const settled = await Promise.allSettled(tasks.map(async ({ kind, query: q, group }) => {
    const result = await service.search({ kind, query: q, country }, userId);
    const items = result.items.filter(i => kind === 'places' ? validPlace(i) : i.url);
    if (kind === 'places' && items.length) preview({ type: 'places', query: group + ' · ' + query, via: result.via, items: items.slice(0, 3) });
    return { ...result, items };
  }));
  const items = [], unavailable = [], pages = [], clips = [];
  const sources = new Set();
  settled.forEach(({ value }, index) => {
    const { group, kind } = tasks[index];
    if (!value?.items.length) return unavailable.push(group);
    sources.add(value.via);
    if (kind === 'web') {
      pages.push(...value.items.slice(0, 5).map(({ title, url, source }) => ({ title, url, source })));
    } else if (kind === 'videos') {
      clips.push(...value.items.slice(0, 4).map(({ title, url, source, image }) => ({ title, url, source, image })));
    } else {
      const limit = outing.stops.length === 1 ? 10 : Math.max(6, outing.days);
      let count = 0;
      for (const item of value.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push({ ...item, group, hours: hoursOf(item.hours) });
        if (++count === limit) break;
      }
      if (!count) unavailable.push(group);
    }
  });
  if (!items.length && !pages.length && !clips.length) throw new Error('No usable results. Try a larger area or a nearby city.');
  const searchId = createHash('sha256').update(JSON.stringify(request)).digest('hex').slice(0, 16);
  return { ...request, items, searchId, checkedAt: new Date().toISOString(), via: [...sources].join(' + '), pages, clips, unavailable };
}

// A shared board never exposes arbitrary owner form fields. Rebuild its route
// using only the venues in this snapshot and optional planned arrival times.
function publicPlan(snapshot, raw) {
  if (snapshot.kind !== 'outing' || typeof raw !== 'string' || raw.length > 4000) return;
  let days;
  try { days = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(days) || days.length !== snapshot.outing.days ||
      days.some(day => !Array.isArray(day) || day.length > 5)) return;
  const available = new Set(snapshot.items.map(i => i.id));
  return JSON.stringify(days.map(day => day.flatMap(stop => {
    if (!available.delete(stop?.id)) return [];
    const time = stop.time;
    return [{ id: stop.id, ...(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && { time }) }];
  })));
}

module.exports = { outingSchema, outingInputs, outingSearch, hoursOf, validPlace, publicPlan };
