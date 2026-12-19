const { Pool } = require('pg');
const { SYSTEM_DESIGN_SYSTEMS, DEFAULT_DESIGN_SYSTEM_SLUG, RETIRED_DESIGN_SYSTEM_SLUGS } = require('./seeds');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL client error:', err);
});

// Two servers starting together (several replicas, or a deploy that starts the
// new one before the old has finished) would run the schema steps at the same
// time and one fails on a constraint the other just added. A database-wide lock
// makes them take turns; the steps themselves are safe to repeat.
const SCHEMA_LOCK = 727001;
async function initDb() {
  const lock = await pool.connect();
  try {
    await lock.query('SELECT pg_advisory_lock($1)', [SCHEMA_LOCK]);
    await createSchema();
  } finally {
    await lock.query('SELECT pg_advisory_unlock($1)', [SCHEMA_LOCK]).catch(() => {});
    lock.release();
  }
}

async function createSchema() {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      google_id TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      name TEXT,
      avatar_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS folders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'sky',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'New Chat',
      theme_id TEXT NOT NULL DEFAULT '${DEFAULT_DESIGN_SYSTEM_SLUG}',
      pinned BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS session_folders (
      session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      folder_id UUID NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
      mounted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (session_id, folder_id)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sources (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id UUID REFERENCES sessions(id) ON DELETE CASCADE,
      folder_id UUID REFERENCES folders(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('csv', 'document', 'url')),
      mime_type TEXT,
      file_path TEXT,
      source_url TEXT,
      table_name TEXT,
      row_count INTEGER DEFAULT 0,
      schema_json JSONB,
      chunk_count INTEGER DEFAULT 0,
      size_bytes BIGINT DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Single files of a folder that a chat was given, one row per file. A whole
  // folder given to a chat is a row in session_folders instead.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS session_sources (
      session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      attached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (session_id, source_id)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS document_chunks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      embedding vector(768),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // What a document was read into: its parts in order (pages, slides or
  // sections), kept whole so a part can be read in full, and its pictures.
  await pool.query(`ALTER TABLE sources ADD COLUMN IF NOT EXISTS unit TEXT;`);
  await pool.query(`ALTER TABLE sources ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE sources ADD COLUMN IF NOT EXISTS image_count INTEGER NOT NULL DEFAULT 0;`);
  // The map of a document: what it is, a summary, its parts.
  await pool.query(`ALTER TABLE sources ADD COLUMN IF NOT EXISTS profile_json JSONB;`);
  // Goes up by one each time a table is edited or replaced; a save made from an older one is refused.
  await pool.query(`ALTER TABLE sources ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS document_pages (
      source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      page_no INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      PRIMARY KEY (source_id, page_no)
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS source_images (
      id TEXT PRIMARY KEY,
      source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      page_no INTEGER,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'photo',
      caption TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL,
      file_path TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_source_images_source ON source_images(source_id, page_no);`);
  await pool.query(`ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS page_no INTEGER;`);
  await pool.query(`ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS heading TEXT;`);
  await pool.query(`ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS image_id TEXT;`);
  // Exact-word search beside the embedding search.
  await pool.query(
    `ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED;`
  );
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON document_chunks USING GIN (tsv);`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      openui_code TEXT,
      tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
      theme_id TEXT,
      design_system_snapshot JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Rows an assistant message's interface is bound to (Query statements),
  // keyed by SQL text. Saved so the message redraws without querying again.
  await pool.query(
    `ALTER TABLE messages ADD COLUMN IF NOT EXISTS query_results JSONB NOT NULL DEFAULT '{}'::jsonb`
  );

  await pool.query(`
    CREATE TABLE IF NOT EXISTS design_systems (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug TEXT UNIQUE NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '1.0.0',
      font_links JSONB NOT NULL DEFAULT '[]'::jsonb,
      tokens JSONB NOT NULL DEFAULT '{}'::jsonb,
      team_colors JSONB NOT NULL DEFAULT '{}'::jsonb,
      competitions JSONB NOT NULL DEFAULT '{}'::jsonb,
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Safe schema migrations for existing tables
  await pool.query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS design_system_snapshot JSONB;`);
  await pool.query(`ALTER TABLE sessions ALTER COLUMN theme_id SET DEFAULT '${DEFAULT_DESIGN_SYSTEM_SLUG}';`);

  await pool.query(`ALTER TABLE design_systems ADD COLUMN IF NOT EXISTS recipes JSONB NOT NULL DEFAULT '[]'::jsonb;`);

  // Seed the system design system, and bring it up to date when the seed in
  // code is a newer version than the stored row. User-owned design systems are
  // never touched. A stored row at the same or a newer version is left alone.
  for (const seed of SYSTEM_DESIGN_SYSTEMS) {
  await pool.query(
    `
      INSERT INTO design_systems (
        slug, name, description, notes, version, font_links, tokens, team_colors, competitions, recipes, is_system
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, TRUE)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        notes = EXCLUDED.notes,
        version = EXCLUDED.version,
        font_links = EXCLUDED.font_links,
        tokens = EXCLUDED.tokens,
        team_colors = EXCLUDED.team_colors,
        competitions = EXCLUDED.competitions,
        recipes = EXCLUDED.recipes,
        updated_at = NOW()
      WHERE design_systems.is_system = TRUE
        AND string_to_array(design_systems.version, '.')::int[] < string_to_array(EXCLUDED.version, '.')::int[]
    `,
    [
      seed.slug,
      seed.name,
      seed.description,
      seed.notes,
      seed.version,
      JSON.stringify(seed.fontLinks),
      JSON.stringify(seed.tokens),
      JSON.stringify(seed.teamColors),
      JSON.stringify(seed.competitions),
      JSON.stringify(seed.recipes || []),
    ]
  );
  }

  // Design systems that no longer ship: chats that used one move to the
  // default, and the system row is removed. The original saved messages and
  // boards stay in the database. Retired snapshots use neutral styling on read.
  if (RETIRED_DESIGN_SYSTEM_SLUGS.length > 0) {
    await pool.query(`UPDATE sessions SET theme_id = $1 WHERE theme_id = ANY($2::text[]) OR theme_id LIKE 'showcase-%'`, [DEFAULT_DESIGN_SYSTEM_SLUG, RETIRED_DESIGN_SYSTEM_SLUGS]);
    await pool.query(`DELETE FROM design_systems WHERE is_system = TRUE AND slug = ANY($1::text[])`, [RETIRED_DESIGN_SYSTEM_SLUGS]);
  }

  // A document or dashboard shown beside the chat. Each section is its own
  // OpenUI program; share_token, when set, makes the page readable by link.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS artifacts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
      kind TEXT NOT NULL CHECK (kind IN ('document', 'dashboard')),
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      sections JSONB NOT NULL DEFAULT '[]'::jsonb,
      theme_id TEXT,
      design_system_snapshot JSONB,
      query_results JSONB NOT NULL DEFAULT '{}'::jsonb,
      share_token TEXT UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_artifacts_user ON artifacts(user_id, updated_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_artifacts_session ON artifacts(session_id);`);
  await pool.query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS artifact_id UUID REFERENCES artifacts(id) ON DELETE SET NULL;`);
  // Whether the person may change the board themselves; the agent decides.
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS app_archived_at TIMESTAMPTZ;`);
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS editable BOOLEAN NOT NULL DEFAULT TRUE;`);
  // What the assistant is sent when it differs from what the chat shows: a button on a board may send a long
  // instruction while the person's message reads as one short line. NULL means the content is what was sent.
  await pool.query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS prompt TEXT;`);
  // What the person has done on a live board, per section: {sectionId: {"$name": value}} (see services/boardState.js).
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS state JSONB NOT NULL DEFAULT '{}'::jsonb;`);
  // A board made from live web lookups remembers them ([{tool, input}]), so it can be brought up to date:
  // live_sources is what to look up again, refreshed_at when that last happened, auto_refresh whether opening
  // a stale board does it without being asked.
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS live_sources JSONB NOT NULL DEFAULT '[]'::jsonb;`);
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS refreshed_at TIMESTAMPTZ;`);
  await pool.query(`ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS auto_refresh BOOLEAN NOT NULL DEFAULT FALSE;`);
  // A picture the person uploads (a screenshot, a photo) is a source of its own kind: the assistant sees it.
  await pool.query(`ALTER TABLE sources DROP CONSTRAINT IF EXISTS sources_kind_check;`);
  await pool.query(`ALTER TABLE sources ADD CONSTRAINT sources_kind_check CHECK (kind IN ('csv', 'document', 'url', 'image'));`);
  // The pictures that came with a message: [{id, name, url}], shown above it in the chat.
  await pool.query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;`);
  // A page can also be a deck: one section per slide.
  await pool.query(`ALTER TABLE artifacts DROP CONSTRAINT IF EXISTS artifacts_kind_check;`);
  await pool.query(
    `ALTER TABLE artifacts ADD CONSTRAINT artifacts_kind_check CHECK (kind IN ('document', 'dashboard', 'presentation'));`
  );

  // Short public ids for pictures that need a server key to fetch.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_refs (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_design_systems_user ON design_systems(user_id, updated_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, updated_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id, created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_sources_session ON sources(session_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_sources_folder ON sources(folder_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_chunks_source ON document_chunks(source_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at ASC);`);
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
  initDb,
};
