// Daily forecasts are observations from one provider response, never model-written rows.
const forecastTool = {
  name: 'get_forecast',
  description: 'Daily weather by public city, 1–16 days including today. For tomorrow use tomorrow=true and at most 15 days. No historical, hourly or current readings.',
  input_schema: { type: 'object', additionalProperties: false, required: ['place','days'], properties: {
    place: { type: 'string', maxLength: 90 }, days: { type: 'integer', minimum: 1, maximum: 16 }, tomorrow: { type: 'boolean' },
  } },
};
const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(' ');
function dayCount(text) {
  const m = text.toLowerCase().match(/\b(\d+|[a-z]+)[ -]+days?\b/);
  if (m) return /^\d+$/.test(m[1]) ? Number(m[1]) : numbers.indexOf(m[1]) > 0 ? numbers.indexOf(m[1]) : null;
  return null;
}

function publicPlace(value) {
  if (typeof value !== 'string' || !/^[\p{L}][\p{L}\p{M} .,'’-]{0,89}$/u.test(value) ||
      /\.\w|\b(?:home|work|my|me|here|nearby|current location|office)\b/i.test(value))
    throw new Error('Use a public city name, optionally with a country.');
  return value.trim();
}

// Only direct city requests skip the general model. Compound questions and
// ambiguous references still get the regular tool loop and conversation.
function forecastIntent(message, history = []) {
  const text = message.trim().replace(/[?.!]+$/, '').replace(/\s+/g,' ');
  const prev = history.at(-1);
  const saved = prev?.role === 'assistant' && prev.openui_code?.match(/^root = Stack\(\[Forecast\("([^"]+)",/);
  const last = history.slice(-3).findLast(m => m.role === 'user')?.content || '';
  const repeated = /\b(weather|weather forecast|forecast (in|for)|whether in)\b/i.test(last);
  const follow = /^(?:(?:now|and|for|what about|how about|show me|give me|i want|please|for the|the) )*(?:next |coming )?(?:(?:\d+|[a-z]+)[ -]days?|week|tomorrow|today)(?: please)?$/i.test(text);
  const explicit = /\b(weather|whether in)\b/i.test(text) ||
    (/\bforecast\b/i.test(text) && !/\b(sales|revenue|profits?|cash|expenses|income|business|budget|market|stocks?|demand|traffic|price|model|financial|data|csv|growth|production)\b/i.test(text));
  if (!explicit && !(follow && (saved || repeated))) return null;
  const tomorrow = /\btomorrow\b/i.test(text);
  const days = dayCount(text) ?? (/\b(week|weekly)\b/i.test(text) ? 7 : 1);
  const simple = (follow || !/\band\b/i.test(text)) && !/\b(also|plus|nearby|restaurants?|cafés?|reviews?|prices?|videos?|morning|noon|afternoon|evening|tonight|night|hourly|hours?|currently|right now|now|current|humidity|conditions now|ago|fahrenheit|monday|tuesday|wednesday|thursday|friday|saturday|sunday|pack|wear|advice|recommend|advisory|alerts?|workout|schedule|itinerary|event|travel|safe|should|air quality|aqi|compare|vs|plan|trip|app|build|make|dashboard|yesterday|last|history|historical|why|explain|between|from|weekend|chart|graph)\b/i.test(text);
  const extract = s => {
    const bare = s.trim().replace(/[?.!]+$/, '').replace(/^(?:what(?:'s| is)|show me|give me|tell me|how(?:'s| is)|check) (?:the )?/i,'')
      .replace(/\b(?:for )?(?:the )?(?:next |coming )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen)[ -]days?\b/ig,'')
      .replace(/\b(?:for )?(?:tomorrow|today|next week|this week|weekly)\b/ig,'').trim().replace(/\s+/g,' ');
    const place = bare.match(/^(?:weather(?: forecast)?|forecast|whether in) (?:in |for |at |of )?(.+)$/i)?.[1] ||
      bare.match(/^(.+?) (?:weather|forecast)$/i)?.[1];
    if (!place || place.split(/\s+/).length > 5 || /\b(and|or|is|a|the|this|next|will|with|like|on|please|forecast|rain|it|day|days|there|week|sunny|dry|temperature)\b/i.test(place)) return;
    try { return publicPlace(place); } catch { return; }
  };
  if (follow && dayCount(text) == null && /\bdays?\b/i.test(text)) return null;
  const place = follow ? (saved && saved[1]) || extract(last) : extract(text);
  const supported = days > 0 && days + Number(tomorrow) <= 16;
  return { direct: simple && !!place && supported,
    place, days, tomorrow, simple: simple && supported };
}

const number = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
function normalizeForecast(rows, { place, days, tomorrow }, now = new Date()) {
  const first = Array.isArray(rows) && rows.find(r=>r?.timezone && r?.date);
  if (!Array.isArray(rows) || !first?.timezone) throw new Error('Missing daily weather observations.');
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:first.timezone, year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
  const byDate = new Map(rows.filter(r => r?.place === first.place && r.timezone === first.timezone).map(r=>[r.date,r]));
  const data = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.parse(today + 'T00:00:00Z') + (i + Number(!!tomorrow)) * 86400000).toISOString().slice(0,10);
    const row = byDate.get(date);
    if (!row) continue;
    const low = number(row.temp_min,-100,70), high = number(row.temp_max,-100,70);
    if (low == null || high == null || high < low) continue;
    const time = s => typeof s === 'string' && s.startsWith(date + 'T') ? s.match(/T([0-2]\d:[0-5]\d)/)?.[1] : undefined;
    data.push({ date, low, high, condition: typeof row.weather === 'string' && /^[a-z ,()-]{1,55}$/i.test(row.weather) ? row.weather : 'Unavailable',
      rain: number(row.precipitation_chance,0,100), mm: number(row.precipitation_mm,0,2000), wind: number(row.wind_max,0,500),
      sunrise: time(row.sunrise), sunset: time(row.sunset) });
  }
  if (!data.length) throw new Error('No current dates in the weather response.');
  let location = place;
  try { location = publicPlace(first.place); } catch { /* retain validated request */ }
  return { place: location, days, data, checkedAt: now.toISOString() };
}

function forecastAnswer({ place, data, days, checkedAt }) {
  const high = Math.max(...data.map(r=>r.high)), low = Math.min(...data.map(r=>r.low));
  const coverage = data.length < days ? 'Only ' + data.length + ' of ' + days + ' days were available. ' : '';
  const summary = coverage + place + ' · ' + (data.length === 1 ? data[0].condition + ', ' : 'daily forecast, ') + low + '–' + high + '°C.';
  const openuiCode = 'root = Stack([Forecast(' + [place, data, checkedAt, days].map(v=>JSON.stringify(v)).join(', ') + ')])';
  return { summary, openuiCode };
}
module.exports = { forecastTool, dayCount, publicPlace, forecastIntent, normalizeForecast, forecastAnswer };
