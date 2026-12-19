/**
 * Tables: every uploaded CSV or TSV is imported once into its own DuckDB
 * store file, and every query after that reads the store, never the text file.
 *
 *   - Import reads the whole file to decide column types, records how many
 *     lines could not be read, and measures every column (range, blanks,
 *     distinct values). That description is what the agent writes SQL from.
 *   - A chat's tables are its stores attached read-only to one in-memory
 *     engine, kept warm and shared by every query of that chat. A dashboard
 *     with thirty figures is thirty queries on one engine, not thirty imports.
 *   - The engine cannot open files or the network and its settings are locked,
 *     and a query is always run inside SELECT * FROM (...), so only a read can
 *     be expressed at all.
 */
const fs = require('fs');
const path = require('path');
const { DuckDBInstance } = require('@duckdb/node-api');

const STORE_DIR = path.join(__dirname, '..', '..', 'data', 'duckdb');
fs.mkdirSync(STORE_DIR, { recursive: true });

const QUERY_TIMEOUT_MS = Number(process.env.QUERY_TIMEOUT_MS) || 20000;
const QUERY_MEMORY = process.env.QUERY_MEMORY_LIMIT || '1GB';
const MAX_ENGINES = Number(process.env.QUERY_ENGINE_CACHE) || 8;
/** Rows a tool call hands back to the model. */
const TOOL_MAX_ROWS = 200;
/** Rows an interface may be bound to. More than this must be aggregated. */
const BOUND_MAX_ROWS = Number(process.env.BOUND_QUERY_MAX_ROWS) || 500;

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;
const quoteText = (text) => `'${String(text).replace(/'/g, "''")}'`;

function sanitizeTableName(filename, suffix = '') {
  const base = path
    .basename(filename, path.extname(filename))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const safeBase = /^[a-z]/.test(base) ? base : `csv_${base || 'data'}`;
  return suffix ? `${safeBase}_${suffix}` : safeBase;
}

const storeFile = (sourceId) => path.join(STORE_DIR, `${sourceId}.duckdb`);
/**
 * The store a source is read from. A copy being checked before it replaces a
 * table carries `store_id`: its queries read the new store under the old
 * table's name and place.
 */
const storeOf = (source) => storeFile(source.store_id || source.id);

function removeStore(sourceId) {
  evictSource(sourceId);
  for (const f of [storeFile(sourceId), `${storeFile(sourceId)}.wal`]) {
    try {
      fs.unlinkSync(f);
    } catch {
      // Already gone.
    }
  }
}

/** Rows as plain JSON values, with numbers as numbers wherever that is exact. */
function readRows(reader) {
  const types = reader.columnTypes().map((t) => String(t).toUpperCase());
  const names = reader.columnNames();
  const numeric = names.map((_, i) => /^(DECIMAL|BIGINT|HUGEINT|UBIGINT|UHUGEINT|UINTEGER)/.test(types[i]));
  return reader.getRowObjectsJson().map((row) => {
    const out = {};
    names.forEach((name, i) => {
      let v = row[name];
      if (numeric[i] && typeof v === 'string') {
        const n = Number(v);
        // Keep the text when a number this long would lose digits.
        const digits = v.replace(/[^0-9]/g, '').length;
        if (Number.isFinite(n) && digits <= 15) v = n;
      }
      out[name] = v;
    });
    return out;
  });
}

async function all(conn, sql) {
  return readRows(await conn.runAndReadAll(sql));
}

/**
 * Imports one file into a new store and describes it. Throws with a plain
 * message when the file cannot be read as a table.
 */
async function importTable({ filePath, name, sourceId }) {
  removeStore(sourceId);
  const file = storeFile(sourceId);
  const inst = await DuckDBInstance.create(file);
  const conn = await inst.connect();
  try {
    let rejectedRows = 0;
    try {
      // The whole file decides the types; a line that still does not fit is
      // set aside and counted, never guessed at.
      await conn.run(
        `CREATE TABLE data AS SELECT * FROM read_csv(${quoteText(filePath)}, header=true, sample_size=-1, store_rejects=true)`
      );
      const rejects = await all(conn, 'SELECT count(DISTINCT line) AS n FROM reject_errors');
      rejectedRows = Number(rejects[0]?.n || 0);
    } catch (first) {
      try {
        await conn.run('DROP TABLE IF EXISTS data');
        await conn.run(
          `CREATE TABLE data AS SELECT * FROM read_csv(${quoteText(filePath)}, header=true, sample_size=-1, ignore_errors=true, null_padding=true, parallel=false)`
        );
      } catch {
        throw new Error(`"${name}" could not be read as a table: ${String(first.message || first).split('\n')[0].slice(0, 200)}`);
      }
    }

    const described = await describe(conn);
    if (described.columns.length === 0) throw new Error(`"${name}" has no columns`);
    return { tableName: sanitizeTableName(name), rejectedRows, ...described };
  } catch (err) {
    conn.closeSync();
    inst.closeSync();
    removeStore(sourceId);
    throw err;
  } finally {
    try {
      conn.closeSync();
      inst.closeSync();
    } catch {
      // Closed above.
    }
  }
}

/** Columns, row count, three real rows and a measurement of every column. */
async function describe(conn) {
  const columns = (await all(conn, 'DESCRIBE data')).map((c) => ({ name: c.column_name, type: c.column_type }));
  const rowCount = Number((await all(conn, 'SELECT count(*) AS n FROM data'))[0]?.n || 0);
  const sampleRows = await all(conn, 'SELECT * FROM data LIMIT 3');

  const profile = {};
  if (rowCount > 0) {
    for (const s of await all(conn, 'SUMMARIZE data')) {
      const type = String(s.column_type || '').toUpperCase();
      const isNumber = /INT|DECIMAL|DOUBLE|FLOAT|REAL/.test(type);
      const isTime = /DATE|TIME/.test(type);
      profile[s.column_name] = {
        blank: Number(s.null_percentage || 0),
        distinct: Number(s.approx_unique || 0),
        ...(isNumber || isTime ? { min: s.min, max: s.max } : {}),
        ...(isNumber && s.avg != null ? { avg: Number(Number(s.avg).toPrecision(6)) } : {}),
      };
    }
    // A text column that only takes a few values: list them, most common
    // first, so a filter can be written without looking first.
    const text = columns.filter((c) => /CHAR|TEXT|STRING|BOOL/i.test(c.type)).slice(0, 60);
    for (const c of text) {
      if ((profile[c.name]?.distinct || 0) > 40) continue;
      const col = quoteIdent(c.name);
      const top = await all(
        conn,
        `SELECT ${col}::VARCHAR AS v, count(*) AS n FROM data WHERE ${col} IS NOT NULL GROUP BY 1 ORDER BY n DESC, v LIMIT 21`
      );
      if (top.length === 0 || top.length > 20) continue;
      if (top.map((t) => t.v).join('').length > 400) continue;
      profile[c.name] = { ...profile[c.name], distinct: top.length, values: top.map((t) => t.v) };
    }
    // The exact number of distinct values where it matters for joining.
    for (const c of columns) {
      const p = profile[c.name];
      if (!p || p.values) continue;
      if (p.distinct >= rowCount * 0.8) {
        const exact = await all(conn, `SELECT count(DISTINCT ${quoteIdent(c.name)}) AS n FROM data`);
        p.distinct = Number(exact[0]?.n || 0);
        if (p.distinct === rowCount && p.blank === 0) p.unique = true;
      }
    }
  }
  return { columns, rowCount, sampleRows, profile };
}

/**
 * The name each table is queried by in a chat. Names are unique within the
 * chat: when two files share a name the later one is numbered. The order is
 * fixed (oldest first), so a saved query keeps meaning the same table.
 */
function resolveTables(csvSources) {
  const ordered = [...(csvSources || [])].sort((a, b) => {
    const at = new Date(a.created_at || 0).getTime();
    const bt = new Date(b.created_at || 0).getTime();
    return at === bt ? String(a.id).localeCompare(String(b.id)) : at - bt;
  });
  const used = new Set();
  return ordered.map((source) => {
    const base = source.table_name || sanitizeTableName(source.name);
    let table = base;
    for (let n = 2; used.has(table); n++) table = `${base}_${n}`;
    used.add(table);
    return { source, table };
  });
}

/** Makes sure a source has a store, importing its file if it never had one. */
const storeBuilds = new Map();
async function ensureStore(source) {
  if (fs.existsSync(storeOf(source))) return null;
  if (source.store_id) throw new Error(`The new copy of "${source.name}" is missing`);
  if (!source.file_path || !fs.existsSync(source.file_path)) {
    throw new Error(`The file behind table "${source.name}" is no longer on the server`);
  }
  if (!storeBuilds.has(source.id)) {
    storeBuilds.set(
      source.id,
      importTable({ filePath: source.file_path, name: source.name, sourceId: source.id }).finally(() => storeBuilds.delete(source.id))
    );
  }
  return storeBuilds.get(source.id);
}

// ---- One warm engine per set of tables ----

const engines = new Map(); // key -> { ready: Promise<{inst, tables}>, ids, at, active }

function engineKey(csvSources) {
  return [...csvSources.map((s) => s.store_id || s.id)].sort().join(',');
}

function closeEngine(entry) {
  entry.ready
    .then(({ inst }) => inst.closeSync())
    .catch(() => {});
}

function evictSource(sourceId) {
  for (const [key, entry] of engines) {
    if (entry.ids.has(sourceId)) {
      engines.delete(key);
      if (entry.active === 0) closeEngine(entry);
      else entry.closeWhenIdle = true;
    }
  }
}

async function buildEngine(csvSources) {
  const tables = resolveTables(csvSources);
  for (const { source } of tables) await ensureStore(source);
  const inst = await DuckDBInstance.create(':memory:');
  const conn = await inst.connect();
  try {
    let i = 0;
    for (const { source, table } of tables) {
      const alias = `s${i++}`;
      await conn.run(`ATTACH ${quoteText(storeOf(source))} AS ${alias} (READ_ONLY)`);
      await conn.run(`CREATE VIEW ${quoteIdent(table)} AS SELECT * FROM ${alias}.data`);
    }
    await conn.run(`SET memory_limit = ${quoteText(QUERY_MEMORY)}`);
    await conn.run('SET threads = 2');
    // From here the engine may not open files or the network, whatever the
    // SQL says, and that setting cannot be turned back.
    await conn.run('SET enable_external_access = false');
    await conn.run('SET lock_configuration = true');
  } catch (err) {
    conn.closeSync();
    inst.closeSync();
    throw err;
  }
  conn.closeSync();
  return { inst, tables };
}

function engineFor(csvSources) {
  const key = engineKey(csvSources);
  let entry = engines.get(key);
  if (!entry) {
    entry = { ready: buildEngine(csvSources), ids: new Set(csvSources.map((s) => s.id)), at: Date.now(), active: 0 };
    engines.set(key, entry);
    entry.ready.catch(() => engines.delete(key));
    // Keep the most recently used engines; close the rest when they are idle.
    if (engines.size > MAX_ENGINES) {
      const idle = [...engines.entries()].filter(([k, e]) => k !== key && e.active === 0).sort((a, b) => a[1].at - b[1].at);
      for (const [k, e] of idle.slice(0, engines.size - MAX_ENGINES)) {
        engines.delete(k);
        closeEngine(e);
      }
    }
  }
  entry.at = Date.now();
  return entry;
}

// ---- Query checking ----

const FORBIDDEN_SQL_PATTERN =
  /\b(ATTACH|DETACH|COPY|EXPORT|IMPORT|INSTALL|LOAD|PRAGMA|CALL|CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|GRANT|REVOKE|RESET|READ_\w+|GLOB|HTTPFS|SNIFF_CSV|PARQUET_\w+|DUCKDB_\w+|PRAGMA_\w+|CURRENT_SETTING|GETENV)\b/i;

/** The query with everything inside quotes blanked, so names and values are never mistaken for commands. */
function withoutQuoted(sql) {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""');
}

function validateReadOnlySql(sql) {
  const trimmed = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!trimmed) throw new Error('SQL query cannot be empty');
  const bare = withoutQuoted(trimmed).replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (bare.includes(';')) throw new Error('Multiple SQL statements are not allowed');
  if (!/^\s*(SELECT|WITH)\b/i.test(bare)) throw new Error('Only SELECT / WITH read-only queries are permitted');
  const hit = FORBIDDEN_SQL_PATTERN.exec(bare);
  if (hit) throw new Error(`"${hit[1]}" is not allowed in a query. If it is a column name, put it in double quotes.`);
  if (/\bs\d+\s*\.\s*data\b/i.test(bare)) throw new Error('Query the tables by the names listed, not by store name');
  return trimmed;
}

/**
 * Runs one read-only query over a chat's tables.
 * Returns { columns, rows, rowCount, truncated }. `truncated` is true when the
 * query had more rows than maxRows: the rows returned are then only the first.
 */
async function querySessionCsvs(csvSources, sql, maxRows = TOOL_MAX_ROWS) {
  const safeSql = validateReadOnlySql(sql);
  if (!csvSources || csvSources.length === 0) throw new Error('No tables are available in this session');
  const cap = Math.max(1, Math.min(Number(maxRows) || TOOL_MAX_ROWS, 5000));

  const entry = engineFor(csvSources);
  entry.active += 1;
  try {
    const { inst } = await entry.ready;
    return await runOn(inst, safeSql, cap);
  } finally {
    entry.active -= 1;
    if (entry.closeWhenIdle && entry.active === 0) closeEngine(entry);
  }
}

/** One checked query on an engine, stopped after QUERY_TIMEOUT_MS. */
async function runOn(inst, safeSql, cap) {
  let conn = null;
  let timer = null;
  let timedOut = false;
  try {
    conn = await inst.connect();
    timer = setTimeout(() => {
      timedOut = true;
      try {
        conn.interrupt();
      } catch {
        // The query ended at the same moment.
      }
    }, QUERY_TIMEOUT_MS);
    const reader = await conn.runAndReadAll(`SELECT * FROM (${safeSql}\n) AS _forma_q LIMIT ${cap + 1}`);
    const rows = readRows(reader);
    const truncated = rows.length > cap;
    if (truncated) rows.length = cap;
    return { columns: reader.columnNames(), rowCount: rows.length, rows, truncated };
  } catch (err) {
    if (timedOut) throw new Error(`The query took longer than ${Math.round(QUERY_TIMEOUT_MS / 1000)} seconds and was stopped. Make it lighter.`);
    throw new Error(String(err.message || err).split('\n\nLINE')[0].slice(0, 600));
  } finally {
    if (timer) clearTimeout(timer);
    if (conn) {
      try {
        conn.closeSync();
      } catch {
        // Already closed.
      }
    }
  }
}

/**
 * Runs queries on an engine of its own, which is closed afterwards and never
 * shared. Used to try a page's queries on a new copy of a table before that
 * copy replaces the table. Returns [{ sql, ok, error }] in the order given.
 */
async function tryQueries(csvSources, sqls, maxRows = BOUND_MAX_ROWS) {
  if (!sqls.length) return [];
  const { inst } = await buildEngine(csvSources);
  try {
    const out = [];
    for (const sql of sqls) {
      try {
        await runOn(inst, validateReadOnlySql(sql), maxRows);
        out.push({ sql, ok: true });
      } catch (err) {
        out.push({ sql, ok: false, error: String(err.message || err).split('\n')[0].slice(0, 300) });
      }
    }
    return out;
  } finally {
    inst.closeSync();
  }
}

/** Forgets the joins found for any set of tables that includes this source. */
function forgetRelations(sourceId) {
  for (const key of [...relationCache.keys()]) if (key.split(',').includes(String(sourceId))) relationCache.delete(key);
}

/**
 * The table exactly as written, every cell as text, for editing. Read from the
 * file the person gave (so "007" stays "007" and dates keep their format);
 * from the store only when the file is gone. Throws a plain message when the
 * table is larger than the editor takes.
 */
async function readTableText(source, { maxRows = 100000, maxCells = 2000000 } = {}) {
  const fromFile = source.file_path && fs.existsSync(source.file_path);
  if (!fromFile) await ensureStore(source);
  const inst = await DuckDBInstance.create(':memory:');
  const conn = await inst.connect();
  try {
    if (fromFile) {
      // Read the way the import read it, so the editor shows the table the
      // dashboard uses: a line that does not fit is skipped (and reported),
      // not padded into extra columns. One pass (parallel=false): the fast
      // parallel reader refuses line breaks inside quoted cells, which real
      // files (descriptions, notes) have.
      const from = (extra) =>
        `CREATE OR REPLACE TABLE t AS SELECT * FROM read_csv(${quoteText(source.file_path)}, header=true, all_varchar=true, sample_size=-1, ignore_errors=true, parallel=false${extra})`;
      try {
        await conn.run(from(''));
      } catch {
        await conn.run(from(', null_padding=true'));
      }
    } else {
      await conn.run(`ATTACH ${quoteText(storeOf(source))} AS s (READ_ONLY)`);
      await conn.run('CREATE VIEW t AS SELECT * FROM s.data');
    }
    const columns = (await all(conn, 'DESCRIBE t')).map((c) => c.column_name);
    const count = Number((await all(conn, 'SELECT count(*) AS n FROM t'))[0]?.n || 0);
    if (count > maxRows || count * columns.length > maxCells) {
      const err = new Error(
        `"${source.name}" has ${count.toLocaleString('en-US')} rows, more than the ${maxRows.toLocaleString('en-US')} the editor opens. Replace the file with an edited copy instead.`
      );
      err.status = 413;
      throw err;
    }
    const select = columns.map((c) => `${quoteIdent(c)}::VARCHAR`).join(', ');
    const reader = await conn.runAndReadAll(`SELECT ${select} FROM t`);
    const rows = reader.getRows().map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v))));
    return { columns, rows };
  } finally {
    conn.closeSync();
    inst.closeSync();
  }
}

/**
 * How the tables of a chat connect: a column of one table whose values are the
 * unique key of another. Found by name and confirmed by counting, so a join is
 * only suggested when the values really match.
 */
const relationCache = new Map();
async function tableRelations(csvSources) {
  if (!csvSources || csvSources.length < 2) return [];
  const key = engineKey(csvSources);
  if (relationCache.has(key)) return relationCache.get(key);
  const found = [];
  try {
    const tables = resolveTables(csvSources);
    const norm = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const parent of tables) {
      const profile = parent.source.schema_json?.profile || {};
      const keys = (parent.source.schema_json?.columns || []).filter((c) => profile[c.name]?.unique);
      for (const k of keys) {
        for (const child of tables) {
          if (child === parent) continue;
          const match = (child.source.schema_json?.columns || []).find((c) => norm(c.name) === norm(k.name));
          if (!match) continue;
          try {
            const res = await querySessionCsvs(
              csvSources,
              `SELECT count(*) AS total, count(p.k) AS matched FROM (SELECT DISTINCT ${quoteIdent(match.name)} AS v FROM ${quoteIdent(child.table)} WHERE ${quoteIdent(match.name)} IS NOT NULL) c LEFT JOIN (SELECT ${quoteIdent(k.name)} AS k FROM ${quoteIdent(parent.table)}) p ON c.v::VARCHAR = p.k::VARCHAR`
            );
            const total = Number(res.rows[0]?.total || 0);
            const matched = Number(res.rows[0]?.matched || 0);
            if (total > 0 && matched / total >= 0.5) {
              found.push({
                from: `${child.table}.${match.name}`,
                to: `${parent.table}.${k.name}`,
                matched: Math.round((matched / total) * 1000) / 10,
              });
            }
          } catch (err) {
            console.warn('[duckdb] relation check failed:', err.message);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[duckdb] relations unavailable:', err.message);
  }
  relationCache.set(key, found);
  if (relationCache.size > 200) relationCache.delete(relationCache.keys().next().value);
  return found;
}

module.exports = {
  storeFile,
  evictSource,
  tryQueries,
  forgetRelations,
  readTableText,
  sanitizeTableName,
  importTable,
  ensureStore,
  removeStore,
  resolveTables,
  querySessionCsvs,
  tableRelations,
  validateReadOnlySql,
  TOOL_MAX_ROWS,
  BOUND_MAX_ROWS,
};
