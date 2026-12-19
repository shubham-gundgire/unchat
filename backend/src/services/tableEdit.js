/**
 * Changing a table that pages are built on: edited in the grid, or replaced
 * by a new file. Both end in replaceTable, which is all or nothing:
 *
 *   1. The new file is imported into a store of its own. The live table is
 *      not touched, so a file that cannot be read changes nothing.
 *   2. Every page whose queries read this table runs them on the new copy.
 *      A query that worked on the old table and fails on the new one (a
 *      column renamed or removed) is reported, and nothing is saved unless the
 *      person confirms.
 *   3. The new store takes the old one's place under the same table name, the
 *      file and description are updated, and the revision goes up by one.
 *      A save made from an older revision is refused, so two tabs never
 *      overwrite each other's edits without knowing.
 *   4. Those pages' figures are run again, so an open page, a reopened page
 *      and a shared link all show the new data.
 *
 * Saves of one table run one after another (per server process).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { importTable, removeStore, storeFile, evictSource, tryQueries, forgetRelations, querySessionCsvs, resolveTables, BOUND_MAX_ROWS } = require('./duckdb');
const { extractQueries } = require('./openuiValidator');
const { refreshArtifactData } = require('./artifacts');
const { getSessionContextSources } = require('./agent');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'data', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

class TableEditError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

const locks = new Map(); // source id -> Promise
function oneAtATime(id, fn) {
  const before = locks.get(id) || Promise.resolve();
  const run = before.catch(() => {}).then(fn);
  const settled = run.catch(() => {});
  locks.set(id, settled);
  settled.then(() => {
    if (locks.get(id) === settled) locks.delete(id);
  });
  return run;
}

async function ownedTable(userId, sourceId) {
  const { rows } = await db.query(`SELECT * FROM sources WHERE id = $1 AND user_id = $2`, [sourceId, userId]);
  const source = rows[0];
  if (!source) throw new TableEditError('File not found', 404);
  if (source.kind !== 'csv') throw new TableEditError(`"${source.name}" is not a table`, 400);
  return source;
}

/** The chats that can read this table: its own chat, chats it was attached to, chats given its folder. */
async function chatsUsing(source) {
  const { rows } = await db.query(
    `SELECT id FROM sessions WHERE id = $1
     UNION SELECT session_id FROM session_sources WHERE source_id = $2
     UNION SELECT session_id FROM session_folders WHERE folder_id = $3`,
    [source.session_id, source.id, source.folder_id]
  );
  return rows.map((r) => r.id).filter(Boolean);
}

/** Every bound query of a page. */
function pageQueries(artifact) {
  const out = new Set();
  for (const s of artifact.sections || []) {
    for (const q of extractQueries(s.code || '')) {
      if (q.tool === 'query_csv_sql' && typeof q.args?.sql === 'string' && q.args.sql.trim()) out.add(q.args.sql.trim());
    }
  }
  return [...out];
}

/** True when the SQL names this table (as a whole word, quoted or not). */
function readsTable(sql, table) {
  const t = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_])"?${t}"?(?![A-Za-z0-9_])`, 'i').test(sql);
}

/** The pages built on this table, with the chat's tables and the queries that read it. */
async function pagesUsing(source) {
  const chats = await chatsUsing(source);
  if (chats.length === 0) return [];
  const { rows } = await db.query(
    `SELECT id, title, kind, session_id, sections, query_results FROM artifacts WHERE user_id = $1 AND session_id = ANY($2::uuid[])`,
    [source.user_id, chats]
  );
  const out = [];
  const tablesByChat = new Map();
  for (const artifact of rows) {
    const sqls = pageQueries(artifact);
    if (sqls.length === 0) continue;
    if (!tablesByChat.has(artifact.session_id)) {
      const all = await getSessionContextSources(source.user_id, artifact.session_id);
      tablesByChat.set(artifact.session_id, all.filter((s) => s.kind === 'csv'));
    }
    const csvSources = tablesByChat.get(artifact.session_id);
    const me = resolveTables(csvSources).find((t) => t.source.id === source.id);
    if (!me) continue;
    const reading = sqls.filter((sql) => readsTable(sql, me.table));
    if (reading.length === 0) continue;
    out.push({ artifact, csvSources, table: me.table, sqls: reading, allSqls: sqls });
  }
  return out;
}

/** What the editor opens with. */
async function tableForEdit(userId, sourceId) {
  const source = await ownedTable(userId, sourceId);
  const { readTableText } = require('./duckdb');
  const { columns, rows } = await readTableText(source);
  const types = Object.fromEntries((source.schema_json?.columns || []).map((c) => [c.name, c.type]));
  const chats = await chatsUsing(source);
  return {
    source: {
      id: source.id,
      name: source.name,
      revision: source.revision,
      row_count: source.row_count,
      size_bytes: Number(source.size_bytes || 0),
      folder_id: source.folder_id,
      chats: chats.length,
      rejected_rows: Number(source.schema_json?.rejectedRows || 0),
    },
    columns: columns.map((name) => ({ name, type: types[name] || 'VARCHAR' })),
    rows,
  };
}

/**
 * Puts the file at tempPath in place of the table. `revision` is the revision
 * the person edited; `force` saves even when pages' queries would break.
 * Returns { source, pages, broken } or throws a TableEditError:
 *   409 code "stale"   the table was changed after it was opened;
 *   409 code "breaks"  some queries fail on the new table (listed in `broken`);
 *   400                the file cannot be read as a table.
 * The file at tempPath is kept on success and removed otherwise.
 */
async function replaceTable({ userId, sourceId, tempPath, revision, force = false }) {
  return oneAtATime(sourceId, async () => {
    let tempId = null;
    let swapped = null;
    let committed = false;
    try {
      const source = await ownedTable(userId, sourceId);
      if (revision != null && Number(revision) !== Number(source.revision)) {
        throw new TableEditError(`"${source.name}" was changed somewhere else after you opened it. Reload it to see the latest version.`, 409, { code: 'stale' });
      }

      tempId = crypto.randomUUID();
      let info;
      try {
        info = await importTable({ filePath: tempPath, name: source.name, sourceId: tempId });
      } catch (err) {
        throw new TableEditError(String(err.message || err).replace(/^"[^"]*"/, `"${source.name}"`), 400);
      }
      if (info.rowCount === 0) throw new TableEditError(`The new "${source.name}" has no rows. A table needs at least one row.`, 400);

      // Every page built on this table tries its queries on the new copy.
      const pages = await pagesUsing(source);
      const broken = [];
      for (const page of pages) {
        const trial = page.csvSources.map((s) => (s.id === source.id ? { ...s, store_id: tempId } : s));
        const results = await tryQueries(trial, page.sqls);
        for (const r of results.filter((x) => !x.ok)) {
          // Only what the change breaks: a query that already failed is not new.
          let workedBefore = true;
          try {
            await querySessionCsvs(page.csvSources, r.sql, BOUND_MAX_ROWS);
          } catch {
            workedBefore = false;
          }
          if (workedBefore) broken.push({ page_id: page.artifact.id, page: page.artifact.title, error: r.error });
        }
      }
      if (broken.length > 0 && !force) {
        throw new TableEditError(
          `${broken.length} ${broken.length === 1 ? 'figure' : 'figures'} would stop working with this version of "${source.name}".`,
          409,
          { code: 'breaks', broken }
        );
      }

      // The new store takes the old one's place. Engines that have the old
      // one open finish with it; every new query reads the new one.
      evictSource(source.id);
      const live = storeFile(source.id);
      for (const ext of ['', '.wal']) {
        try {
          fs.unlinkSync(`${live}${ext}`);
        } catch {
          // Not there.
        }
      }
      fs.renameSync(storeFile(tempId), live);
      tempId = null;
      swapped = source.id;
      forgetRelations(source.id);

      const size = fs.statSync(tempPath).size;
      const { rows } = await db.query(
        `UPDATE sources SET file_path = $1, row_count = $2, schema_json = $3, size_bytes = $4, revision = revision + 1
         WHERE id = $5 RETURNING id, name, revision, row_count, size_bytes`,
        [
          tempPath,
          info.rowCount,
          JSON.stringify({ columns: info.columns, sampleRows: info.sampleRows, profile: info.profile, rejectedRows: info.rejectedRows }),
          size,
          source.id,
        ]
      );
      committed = true;
      if (source.file_path && source.file_path !== tempPath) fs.unlink(source.file_path, () => {});

      // Pages show the new data the next time anyone looks.
      let refreshed = 0;
      for (const page of pages) {
        try {
          await refreshArtifactData(page.artifact, page.csvSources);
          refreshed += 1;
        } catch (err) {
          console.error('[table-edit] page refresh failed:', err.message);
        }
      }
      return {
        source: { ...rows[0], size_bytes: Number(rows[0].size_bytes || 0), rejected_rows: info.rejectedRows },
        pages: pages.map((p) => ({ id: p.artifact.id, title: p.artifact.title })),
        refreshed,
        broken,
      };
    } finally {
      if (tempId) removeStore(tempId);
      // Swapped but not recorded: drop the new store, and the old file is
      // imported again on the next query, so the table and its description agree.
      if (swapped && !committed) removeStore(swapped);
      if (!committed) fs.unlink(tempPath, () => {});
    }
  });
}

/** Writes an edit from the grid (CSV text) to a new file, then replaces the table with it. */
async function saveEditedTable({ userId, sourceId, csvText, revision, force }) {
  const text = String(csvText || '');
  if (!text.trim()) throw new TableEditError('The table is empty. A table needs a header row and at least one row.', 400);
  const source = await ownedTable(userId, sourceId);
  const ext = path.extname(source.name).toLowerCase() === '.tsv' ? '.tsv' : '.csv';
  const tempPath = path.join(UPLOAD_DIR, `${crypto.randomUUID()}${ext}`);
  fs.writeFileSync(tempPath, text);
  return replaceTable({ userId, sourceId, tempPath, revision, force });
}

/**
 * The tables a page is built on, for its "Edit source" button: the chat's
 * tables that its queries read. When no query names a table (an older page),
 * every table of the chat.
 */
async function pageTables(userId, artifactId) {
  const { rows } = await db.query(`SELECT id, session_id, sections FROM artifacts WHERE id = $1 AND user_id = $2`, [artifactId, userId]);
  const artifact = rows[0];
  if (!artifact) throw new TableEditError('Page not found', 404);
  if (!artifact.session_id) return [];
  const csvSources = (await getSessionContextSources(userId, artifact.session_id)).filter((s) => s.kind === 'csv');
  const sqls = pageQueries(artifact);
  const tables = resolveTables(csvSources).map(({ source, table }) => ({
    id: source.id,
    name: source.name,
    table,
    row_count: source.row_count,
    columns: (source.schema_json?.columns || []).length,
    revision: source.revision,
    used: sqls.some((sql) => readsTable(sql, table)),
  }));
  return tables.some((t) => t.used) ? tables.filter((t) => t.used) : tables;
}

module.exports = { TableEditError, tableForEdit, replaceTable, saveEditedTable, pageTables };
