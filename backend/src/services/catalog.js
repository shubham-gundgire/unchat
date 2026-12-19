// Only fixed, read-only Monid catalog operations. No model-supplied URLs,
// provider names, pagination tokens or purchase operations.
const catalogs = new Map([
  ['apps', '/google-play/apps'], ['ios', '/app-store/search'],
  ['games', '/google-play/games'], ['books', '/google-play/books'],
  ['movies', '/google-play/movies'], ['papers', '/google/scholar'],
]);

function catalogInput(kind, query, country) {
  if (kind === 'papers') return { q: query };
  if (kind === 'ios') return { term: query, ...(country && { country }) };
  return { q: query, ...(country && { gl: country }) };
}

function catalogRows(kind, data) {
  if (kind === 'papers') {
    return (Array.isArray(data.articles) ? data.articles : []).filter(Boolean).map(a => ({
      title: a.title, link: a.link, snippet: a.snippet,
      source: a.publication_info || (Array.isArray(a.authors) && a.authors.map(author => author?.name).filter(Boolean).join(', ')),
    }));
  }
  const groups = Array.isArray(data.organic_results) ? data.organic_results : [];
  const rows = groups.flatMap(group => Array.isArray(group?.items) ? group.items : [group]).filter(Boolean);
  return rows.map(row => {
    const ios = kind === 'ios';
    const source = (ios ? row.developer?.name : row.author || row.developer) || (ios ? 'App Store' : 'Google Play');
    const rating = Number(row.rating?.average ?? row.rating?.value ?? row.rating);
    const price = typeof row.price === 'string' ? row.price : row.price?.formatted;
    return {
      title: row.title, link: row.link, product_id: row.product_id, source,
      thumbnail: row.thumbnail || row.icon || row.logos?.[0]?.link,
      rating: rating > 0 && rating <= 5 ? +rating.toFixed(2) : undefined,
      price, description: row.description || row.category,
    };
  });
}

// Only retry successful searches that returned no usable links. Remove
// storefront filler, not product names, subjects or selection criteria.
function refineCatalog(kind, query) {
  const filler = {
    apps: /\b(?:android apps?|google play(?: store)?)\b/gi,
    ios: /\b(?:iphone apps?|ios apps?|apple app store)\b/gi,
    games: /\b(?:android games?|google play(?: store)?)\b/gi,
    movies: /\bgoogle play(?: movies)?\b|\s+(?:movies?|films?|trilogy|series)$/gi,
    books: /\b(?:google play books|google play)\b/gi,
    papers: /^(?:research papers|scholarly articles|academic papers) (?:on|about) /i,
  };
  if (!catalogs.has(kind)) return;
  // A franchise followed by a list of film names rarely has an exact
  // catalog entry. Retry the series name, keeping the requested market.
  const term = kind === 'movies' ? query.split(/\s+(?:movies|films|trilogy)\s+.{15,}$/i)[0] : query;
  const next = term.replace(filler[kind], ' ').replace(/\s+/g, ' ').trim();
  if (next !== query && next.length >= 3 && /[\p{L}\p{N}]/u.test(next)) return next;
}

module.exports = { catalogs, catalogInput, catalogRows, refineCatalog };
