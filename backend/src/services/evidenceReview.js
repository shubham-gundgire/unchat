// Compare literal amounts with the listings attached to this board. A title
// from web search, photo similarity and a store search link never prove price.
const { offerMatcher } = require('./offerMatch');
const money = /(?:\b(?:CA|A|US)\$|\bCAD\b|\bAUD\b|₹|€|£|\$|\bINR\b|\bUSD\b|\bGBP\b|\bEUR\b|\bRs\.?)\s*\d+(?:,\d{2,3})*(?:\.\d{1,2})?(?:[kK]\b)?/gi;
function amounts(text) {
  return (String(text || '').match(money) || []).map(raw => {
    const symbol = raw.match(/^[^\d]+/)[0].trim().toUpperCase();
    const currency = ({ INR: '₹', RS: '₹', 'RS.': '₹', GBP: '£', EUR: '€', USD: '$', 'US$': '$', CAD: 'CA$', AUD: 'A$' })[symbol] || symbol;
    const amount = parseFloat(raw.slice(symbol.length).replaceAll(',', '')) * (/k$/i.test(raw) ? 1000 : 1);
    return { key: currency + amount, raw, currency, amount };
  });
}

// Apply the same eligibility rules to the model's ranking and to copy
// checked before saving. Keep unconfirmed listings in the original panel.
function priceEvidence(snapshot) {
  const match = offerMatcher(snapshot.query || '');
  const priced = [];
  const currencies = new Set();
  let unconfirmed = 0;
  for (const item of snapshot.items) {
    if (match(item.title) !== 'candidate' || (snapshot.pictureId && item.visual?.match !== 'similar')) {
      unconfirmed++;
      continue;
    }
    const [price] = amounts(item.price);
    if (!price || price.raw !== item.price.trim()) continue;
    currencies.add(price.currency);
    // Do not treat ranges, monthly instalments, or a disagreeing numeric
    // field as a single purchase price.
    if (price.amount > 0 && price.amount === item.amount) priced.push(item);
  }
  return { priced, unconfirmed, comparable: currencies.size === 1 && priced.length > 0 };
}

function review(snapshot) {
  const items = snapshot.items;
  if (snapshot.kind === 'outing') {
    const stops = snapshot.outing.stops.map(group => ({
      group, options: items.filter(p => p.group === group).length,
    }));
    return { stops, hoursAvailable: items.filter(p => p.hours).length, screeningsConfirmed: false,
      guidance: 'Check coverage for each day. Call out missing stops. Refer to listings for actual times.' };
  }
  if (snapshot.kind !== 'shopping') return;
  const { priced, unconfirmed, comparable } = priceEvidence(snapshot);
  const first = comparable && priced.reduce((a, b) => b.amount < a.amount ? b : a);
  return {
    unconfirmed, priced: priced.length, withLink: priced.filter(p => p.url).length,
    lowestListed: first ? { title: first.title, price: first.price, source: first.source } : undefined,
    guidance: [
      unconfirmed && 'Some listings lack evidence for the requested variant or photo. Do not quote their prices.',
      snapshot.pictureId && 'Only visually similar offers counted. Product identity is unconfirmed.',
      !priced.length ? 'No comparable priced matches. Explain the gap.' : !comparable ? 'Do not rank across currencies.' :
        'Lowest listed among these results only. Check variants, stock and delivery separately.',
    ].filter(Boolean).join(' '),
  };
}

function checkClaims(bound, copy, request, previous = '') {
  const panels = Object.values(bound || {}).filter(p => p.kind === 'shopping');
  if (!panels.length) return;
  const allowed = new Set([...amounts(request), ...panels.flatMap(s => priceEvidence(s).priced.flatMap(i => amounts(i.price)))].map(a => a.key));
  const prior = new Map();
  for (const { key } of amounts(previous)) prior.set(key, (prior.get(key) || 0) + 1);
  const unsupported = amounts(copy).find(({ key }) => {
    if (allowed.has(key)) return false;
    if (!prior.get(key)) return true;
    prior.set(key, prior.get(key) - 1);
    return false;
  });
  if (unsupported) throw new Error('No attached listing matching the requested variant or user budget supports ' + unsupported.raw +
    '. Remove unsupported amounts from the title, description, board and reply. Use the prices in LiveResults.');
}

module.exports = { review, checkClaims, priceEvidence, amounts };
