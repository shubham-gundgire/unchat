// Parse only explicit catalogue attributes. A missing size is not a match,
// and we never infer a UK size from a US or EU listing.
const modelNumber = /\b(?!(?:uk|us|eu|in)-?\d)[a-z]{1,8}-?\d{2,6}[a-z0-9]*(?:-[a-z0-9]+)*\b/i;
const compact = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const accessories = /\b(ear ?pads?|ear ?cushions?|replacement|protective case|cover|charger|cable|adapter|skins?|laces|insoles?|stand|earcups?|screen protectors?|phone cases?|cases? for)\b/i;
const condition = /\b(refurbished|renewed|pre[- ]?owned|second[- ]?hand|used|open[- ]box)\b/i;
const colours = /\b(black|white|silver|grey|blue|green|pink|purple|orange|red|yellow|gold|beige|brown|navy)\b/g;

const sizes = /\b(uk|eu|us)\s*(?:size\s*)?[:-]?\s*(\d{1,2}(?:\.5)?)\b(?!\.\d)(?:\s*(?:[-–/]|to)\s*(\d{1,2}(?:\.5)?))?/g;

function attributes(text) {
  const t = text.toLowerCase().replace(/\bgray\b/g, 'grey');
  const values = new Map();
  function add(key, value) {
    if (!values.has(key)) values.set(key, new Set());
    values.get(key).add(value);
  }
  // "UK 8", "UK size 8.5", "8 UK". A range doesn't establish a
  // price for a specific size, even when it contains the requested size.
  for (const m of t.matchAll(sizes)) {
    const field = m[1].toUpperCase() + ' size';
    add(field, Number(m[2]));
    if (m[3]) add(field, Number(m[3]));
  }
  for (const m of t.matchAll(/\b(\d{1,2}(?:\.5)?)\s*(uk|eu|us)\b(?!\s*(?:size\s*)?[:-]?\s*\d)/g)) {
    add(m[2].toUpperCase() + ' size', Number(m[1]));
  }
  for (const m of t.matchAll(/\b(\d{1,4})\s*(gb|tb)\b(?!\s*ram)/g)) {
    if (m[2] === 'tb' || Number(m[1]) >= 32) add('capacity', m[1] + m[2].toUpperCase());
  }
  for (const m of t.matchAll(colours)) add('colour', m[0]);
  for (const m of t.matchAll(/\b(iphone|pixel|pegasus|gel[- ]?kayano|air max)\s*(\d{1,3})\s*(pro\s*max|pro\s*xl|pro|plus|mini|xl|a|e)?\b/g)) {
    add('model', compact(m[0]));
  }
  for (const m of t.matchAll(/\bgalaxy\s*(s\d{2})\s*(ultra\b|fe\b|plus\b|\+)?/g)) {
    add('model', m[1] + (m[2] === '+' ? 'plus' : m[2] || ''));
  }
  return values;
}

function offerMatcher(query) {
  const wanted = attributes(query);
  const model = query.match(modelNumber)?.[0];
  const accessory = accessories.test(query);
  const allowUsed = condition.test(query);
  return title => {
    if (!accessory && accessories.test(title)) return 'conflict';
    if (!allowUsed && condition.test(title)) return 'conflict';
    if (model && !compact(title).includes(compact(model))) return 'conflict';
    const found = attributes(title);
    let incomplete = allowUsed && !condition.test(title);
    for (const [field, choices] of wanted) {
      const given = found.get(field);
      if (!given || choices.size > 1 || given.size > 1) incomplete = true;
      if (given && ![...given].some(v => choices.has(v))) return 'conflict';
    }
    return incomplete ? 'unconfirmed' : 'candidate';
  };
}

// Put plausible matches first before limiting the combined catalogue or
// spending the photo comparison budget. Keep uncertain leads for inspection.
function relevantOffers(query, items) {
  const match = offerMatcher(query);
  const candidates = [], unknown = [];
  for (const item of items) {
    const status = match(item.title);
    if (status === 'candidate') candidates.push(item);
    if (status === 'unconfirmed') unknown.push(item);
  }
  return candidates.concat(unknown);
}

module.exports = { colours, sizes, modelNumber, offerMatcher, relevantOffers };
