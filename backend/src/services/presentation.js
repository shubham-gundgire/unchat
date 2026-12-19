// Common rules go in the shared prompt. One short, task-specific suggestion
// goes after the cache breakpoints. No provider calls or source values here.
const DATA_DESIGN_GUIDE = `## Presenting evidence
- Put the supported finding where the eye lands first. For a bound query you have not read, use a neutral question and let the live values supply the answer. Name the time span, unit, population and relevant source, using only what is known.
- Pick the visual that makes the question easy to check. One total needs context. Change over time needs chronological points. Categories need aligned labels and a common baseline. A part needs its whole. Exact comparisons need matching rows with the same units. Never invent a benchmark or connect unrelated categories.
- Keep the main comparison visible. Right-align numbers with tabular-nums. Use consistent precision and signs, readable dates and separators. Keep raw chart values numeric and format display separately. Keep missing values distinct from zero. Distinguish change in percentage points from percent change. Check totals, ordering and denominators.
- Give each section a different job. A chart shows the pattern, a short annotation explains the exception, detail rows let the person check it. Remove repeated totals, unrelated fields and decorative meters. Respect explicit requests for all records.
- For visual browsing use sourced photos. For routes connect stops to map pins. Play verified media in place. Open real source links. LiveResults already handles its own evidence and controls. Keep it full width.`;

const suggestions = {
  trend: 'Lead with the period and change. Plot a line in date order with readable endpoints. Mark gaps and partial periods. Keep the same interval throughout.',
  rank: 'Order by the requested measure. Use Chart("bars", rows) for long labels or signed changes. Put units in display and highlight only the item that matters. State the scope of any top-N cut.',
  share: 'Show the total and denominator first. Use a donut only for 2–6 nonnegative, mutually exclusive parts of one complete whole. Use labelled bars for overlapping or partial categories.',
  table: 'Make the exact records easy to scan. Put the identifier first, align numbers right and keep comparable fields adjacent. Use DataGrid from the table kit for large sortable sets. Preserve the requested rows.',
  compare: 'Open with the deciding tradeoff. Put shared criteria in the same order, with units and unknowns visible. Use equal Columns for a pair or aligned rows for many. Say when the choice changes.',
  explain: 'Start with the intuition. Show one worked example or annotated mechanism with a specific thing to notice. Keep the explanation beside the visual and put optional derivation in Details.',
  workflow: 'Start at the first unfinished step. Show progress only if meaningful. Keep the current instruction beside the control, show the result in place and make a wrong move easy to reverse.',
  explore: 'Keep the input and its changing result visible together. Start with a usable case, label units, show what changed against the starting point and offer a reset.',
  overview: 'Find one question these records can answer. Lead with the result, follow with the strongest breakdown, then make supporting rows reachable. Give each section a distinct purpose.',
  edit: 'For a continuation, keep the existing reading order, values and selection. Make the requested change easy to spot near its cause. Respect explicit redesign requests.',
  live: 'Give each full-width results panel a clear purpose. Lead with the decision or the constraint still unverified. Keep the route, shortlist or source controls near their evidence. No duplicate cards.',
  brief: 'Keep the answer to one compact reading group. Include the essential qualifier beside the answer. Omit unrelated sections and controls.',
};

// Use measured column types only as a tie-breaker for open-ended data requests.
// A date column alone is insufficient reason to plot a time series.
function dataShape(sources) {
  if (sources.length !== 1) return 'overview';
  const { columns = [], profile = {} } = sources[0].schema_json || {};
  const measures = columns.filter(c => /INT|DECIMAL|DOUBLE|FLOAT|REAL/i.test(c.type) &&
    !/(^|[_ ])(id|code|year|zip|phone)($|[_ ])/i.test(c.name));
  if (!measures.length) return 'overview';
  if (columns.some(c => /DATE|TIME/i.test(c.type) && profile[c.name]?.distinct >= 3)) return 'trend';
  if (columns.some(c => /CHAR|TEXT|STRING/i.test(c.type) && profile[c.name]?.distinct >= 2 &&
    profile[c.name]?.distinct <= 12)) return 'rank';
  return 'overview';
}

function presentationHint(message, { csvSources = [], continuing, liveResults, planned } = {}) {
  const text = String(message || '').toLowerCase().slice(0, 2400);
  let kind;
  if (continuing && !/\b(new app|new board|start over|from scratch)\b/.test(text)) kind = 'edit';
  else if (liveResults) kind = 'live';
  else if (/\b(briefly|one sentence|just the answer|keep it short|tl dr)\b/.test(text)) kind = 'brief';
  else if (/\b(raw data|all rows|every row|sortable|as a table|in a table|tabular)\b/.test(text)) kind = 'table';
  else if (/\b(calculator|simulate|simulator|what if|adjustable|slider)\b/.test(text)) kind = 'explore';
  else if (/\b(quiz|checklist|flashcards|practice|walk me through)\b/.test(text)) kind = 'workflow';
  else if (/\b(rank(ed|ing)?|top \d+|bottom \d+|highest|lowest|leaderboard)\b/.test(text)) kind = 'rank';
  else if (/\b(trends?|over time|month by month|time series|year over year|monthly sales)\b/.test(text)) kind = 'trend';
  else if (/\b(market share|share of|proportions|percentage breakdown|composition of sales)\b/.test(text)) kind = 'share';
  else if (/\b(compare|versus|vs|difference between|pros and cons|which is better)\b/.test(text)) kind = 'compare';
  else if (/\b(explain|teach|how does|how do|why does|illustrate)\b/.test(text)) kind = 'explain';
  else if (csvSources.length && /\b(data|csv|sales|dashboard|analytics|insights|analy[sz]e|summari[sz]e)\b/.test(text)) kind = dataShape(csvSources);
  if (!kind || (planned && ['explore','workflow'].includes(kind))) return '';
  return 'Presentation suggestion if relevant (the requested format takes priority) — ' + suggestions[kind];
}

module.exports = { DATA_DESIGN_GUIDE, presentationHint };
