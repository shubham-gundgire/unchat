const { extractQueries } = require('./openuiValidator');

// A direct equality filter with "All" selected will hide every row unless the
// query itself returns an aggregate for "All". Check each query separately:
// a single selector may drive both grouped aggregates and raw detail rows.
function normalizeDashboardFilters(code, results) {
  if (!code.includes('@Filter(')) return code;
  const queries = new Map(extractQueries(code).map(q => [q.id, typeof q.args?.sql === 'string' ? q.args.sql.trim() : '']));
  const defaults = new Map();
  for (const [, name, value] of code.matchAll(/^\s*\$(\w+)\s*=\s*"(all)"\s*$/gim)) {
    if (code.includes('Choice("' + name + '"') || code.includes('Select("' + name + '"')) defaults.set(name, value);
  }
  const direct = /^(\w+\s*=\s*)(@Filter\((\w+)\.rows,\s*"(\w+)",\s*"==",\s*\$(\w+)\))\s*$/gm;
  return code.replace(direct, (line, prefix, filter, id, key, field) => {
    const all = defaults.get(field);
    const rows = results[queries.get(id)]?.rows;
    if (!all || !rows?.length || !rows.every(r => Object.hasOwn(r, key)) || rows.some(r => r[key] === all)) return line;
    return prefix + '$' + field + ' == "' + all + '" ? ' + id + '.rows : ' + filter;
  });
}

module.exports = { normalizeDashboardFilters };
