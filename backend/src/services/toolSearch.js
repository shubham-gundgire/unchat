// Local capability search. Only the research service decides which kinds run.
// Aliases and candidate metadata stay on the server, outside the cached prefix.
const { forecastTool } = require('./forecast');
const candidates = require('./monidCandidates.json');

const cards = {
  shopping: [
    'shopping|buy|purchase|shop for|price|prices|cheapest|cheaper|deals|offers|these shoes|sneakers|shoes|product match|amazon|compare products|google shopping',
    'Physical offers. Include country, exact model, colour, capacity and size system (UK 8). One query per variant. For a photo infer public terms and pass picture number. Store pages and visual matches are leads only. No duplicate web lookup.',
  ],
  outing: [
    'outing|movie night|showtimes|cinema|cinemas|show timings|show times|movie tickets|movie theatre|movie theater|dinner|restaurants|restaurant|cafes|cafe|near me|itinerary|day trip|trip|nearby|night out|route',
    'One combined outing. query = neighbourhood or destination. outing = {stops: ["cinemas","vegetarian restaurants"]} with 1–3 place searches in visit order. Optional days (1–7), listings (schedule query), videos (trailer query). No duplicate searches. Hours and trailers never prove screenings.',
  ],
  places: ['places|map pins|google maps|businesses|venues|landmarks|mapped places', 'Businesses with map pins and photos.'],
  local: ['local|addresses|business address|phone numbers|google local', 'Local business listings and addresses.'],
  videos: ['videos|video|youtube|trailers|trailer|tutorial|tutorials|lecture|lectures|watch', 'Playable YouTube videos.'],
  apps: ['android|android apps|mobile apps|google play apps|play store', 'Android apps on Google Play.'],
  ios: ['ios|iphone|ipad|app store|apple apps', 'Apple App Store apps.'],
  games: ['games|android games|google play games', 'Android games.'],
  books: ['books|book and|find a book|ebook|ebooks|e books|novels|audiobooks|book recommendations', 'Google Play ebooks.'],
  movies: ['movies|movie|films|film|movie catalog|google play movies', 'Digital movies only. Use a series name for franchises. No showtimes or streaming claims.'],
  papers: ['papers|paper|scholar|scholarly|academic|research articles|journal articles|studies|citations|publications', 'Scholarly papers. Snippets do not establish full text or access.'],
  web: ['web|news|current events|sources|websites|latest news|online sources', 'Public web sources. Verify claims from the sources.'],
  auto: ['auto|discovery', 'Provider discovery among approved reads. Prefer a specific kind.'],
};
const nativeAliases = {
  get_forecast: 'weather|forecast|daily weather|open meteo|rain forecast|temperature',
  load_kits: 'components|ui kit|widgets', create_artifact: 'multi section|long report',
  query_csv_sql: 'csv|sql|spreadsheet|table query',
  search_documents: 'pdf|uploaded files|passages|document search',
  read_document: 'document pages|read pdf', list_session_sources: 'attachments|list files',
  fetch_url: 'url|web page', open_board: 'build app|new board', edit_board: 'update board|modify app',
  refine_shopping: 'change size|change colour|saved offers|cheaper ones|shortlist',
  research_plan: 'parallel|multiple searches|compare variants',
};
const searchTool = {
  name: 'search_tools',
  description: 'Find tools by goal or name locally. Use when unsure which research kind fits. No external calls.',
  input_schema: { type: 'object', additionalProperties: false, required: ['query'],
    properties: { query: { type: 'string', maxLength: 200 } } },
};

function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function phrases(query, aliases) {
  return aliases.split('|').reduce((score, alias) =>
    score + Number(query.includes(' ' + alias + ' ')) * (1 + Number(alias.includes(' '))), 0);
}

// A small inverted index for inspected, unconnected endpoints. Never send
// provider descriptions to the model or treat a match as permission to run it.
function candidateIndex(rows) {
  const index = new Map();
  const names = new Map();
  const tokens = s => new Set(normalize(s).split(' ').filter(w =>
    w.length > 2 && !/^(the|for|from|and|with|find|get|search|tool|tools|monid|lookup|data|how|can|that|this|what|are|use|live|google|best|buy|prices?|offers?|help|you|list|about|using|want|need|query|location|please|show)$/.test(w))
    .map(w => w.length > 3 ? w.replace(/s$/, '') : w));
  for (const [path, description] of rows) {
    for (const key of [normalize(path), normalize(path.slice(path.indexOf('/') + 1))]) {
      if (!names.has(key)) names.set(key, []);
      names.get(key).push(path);
    }
    const pathWords = tokens(path);
    for (const word of tokens(path + ' ' + description)) {
      if (!index.has(word)) index.set(word, []);
      index.get(word).push({ path, inName: pathWords.has(word) });
    }
  }
  return (query, hasMatch) => {
    const exact = names.get(normalize(query));
    if (exact) return exact.slice(0, 2);
    const scores = new Map();
    for (const word of tokens(query)) {
      const matches = index.get(word) || [];
      if (!matches.length) continue;
      const weight = Math.log(1 + rows.length / matches.length);
      for (const { path, inName } of matches) {
        scores.set(path, (scores.get(path) || 0) + weight * (inName ? 2 : 1));
      }
    }
    // Avoid displacing a working tool just because a candidate shares
    // a single generic term such as 'article' or 'maps'.
    const ranked = [...scores].sort((a,b) => b[1] - a[1]);
    const threshold = hasMatch ? 2 * Math.log(1 + rows.length) : 0;
    return ranked.slice(0, 2).filter(([,score]) => score >= threshold).map(([path]) => path);
  };
}

function toolDirectory(core, researchTools, rows = candidates) {
  const kinds = researchTools.find(t => t.name === 'research')?.input_schema.properties.kind.enum || [];
  const monid = kinds.includes('auto');
  const native = [...core, ...researchTools, ...(monid ? [forecastTool] : [])];
  const findCandidates = monid ? candidateIndex(rows) : () => [];
  // The public envelope stays identical as the server catalog grows.
  const tools = native.map(tool => {
    if (tool.name !== 'research') return tool;
    const { input_schema: schema } = tool;
    return { ...tool, input_schema: { ...schema, properties: { ...schema.properties, kind: { type: 'string' } } } };
  });
  tools.push(searchTool);

  function rank(text, explicit) {
    const query = ' ' + normalize(text) + ' ';
    const scores = [];
    for (const kind of kinds) {
      const [aliases, use] = cards[kind] || [kind, kind];
      const score = phrases(query, aliases) + (query.trim() === kind ? 20 : 0);
      if (score) scores.push({ score, match: { kind, use } });
    }
    if (explicit) {
      for (const tool of native) {
        const name = normalize(tool.name);
        const score = query.trim() === name ? 30 : phrases(query, nativeAliases[tool.name] || name);
        if (score) scores.push({ score, match: { tool: tool.name, use: tool.description.slice(0, 135) } });
      }
    }
    const redundant = new Set();
    // An outing includes cinema/media searches. Preserve unrelated goals.
    if (kinds.includes('outing') && / movie night | showtimes | cinemas? | movie tickets /.test(query)) {
      redundant.add('movies');
      if (!/ tutorials? | lectures? /.test(query)) redundant.add('videos');
    }
    if (/ flights? | hotels? | tickets? | fares? | airfares? /.test(query) && !/ shoes | products? /.test(query))
      redundant.add('shopping');
    if (/ iphone | ipad /.test(query) && scores.some(s => s.match.kind === 'shopping') && !/ apps? /.test(query))
      redundant.add('ios');
    if (query.includes(' games ') && !query.includes(' apps ')) redundant.add('apps');
    if (/ movie trailers? | film trailers? /.test(query) && !/ movies | films /.test(query)) redundant.add('movies');
    return scores.filter(s => !redundant.has(s.match.kind)).sort((a,b) => b.score - a.score).slice(0, 4).map(s => s.match);
  }

  function hint(message, board) {
    if (!kinds.length) return '';
    const saved = board?.sections?.some(s => Object.values(s.research || {}).some(r => r.kind === 'shopping'));
    if (saved && kinds.includes('shopping') && /\b(cheaper|instead|ones|same|size|colou?r|shortlist|change it)\b/i.test(message))
      return 'For saved offers use refine_shopping with the matching ref and only changed fields. Ask if ambiguous. difference.cheaper=null means unknown. Keep the shortlist and use edit_board.';
    const matches = rank(message.slice(0, 2000), false);
    return matches.length ? 'Suggested research kinds if needed (only requested goals):\n' +
      matches.map(m => m.kind + ' — ' + m.use).join('\n') : '';
  }

  function search(query) {
    if (typeof query !== 'string' || !query.trim() || query.length > 200) throw new Error('Give a short tool name or goal (1–200 characters).');
    const matches = rank(query, true);
    const disabled = findCandidates(query, matches.length > 0);
    // Suggest supported alternatives when the dedicated adapter isn't connected.
    if (disabled.length && kinds.includes('web') && !matches.some(m => m.kind === 'web') && matches.length < 4)
      matches.push({ kind: 'web', use: 'Public web sources only. Dedicated endpoints marked unavailable cannot run.' });
    if (!matches.length && kinds.includes('web')) matches.push({ kind: 'web', use: 'Fallback only. Search public sources if appropriate.' });
    return { matches, ...(disabled.length && { unavailable: disabled }) };
  }
  return { tools, hint, search };
}

module.exports = { toolDirectory };
