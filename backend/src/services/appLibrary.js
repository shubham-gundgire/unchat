// Shared by the listing and the explicit one-time archive operation.
const { randomBytes } = require('node:crypto');
const appPredicate = String.raw`a.kind <> 'presentation' AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(a.sections) sec
  WHERE sec ? 'research'
    OR sec->>'code' ~ '\m(Showcase|StoryDeck|RangeLens)\s*\('
    OR (sec->>'code' ~ '(^|\n)\$[A-Za-z_][A-Za-z0-9_]*\s*='
        AND sec->>'code' ~ '@Set\(|prompt\s*:|Mutation\(')
)`;

function starterPreview(starter) {
  const {id, name, blurb, theme, design, code} = starter;
  return {
    id, name, blurb, theme,
    preview: {
      id: 'starter-' + id, kind: 'document', title: name, subtitle: '',
      sections: [{id:'app', heading:name, code, status:'done', card:true}],
      state: {}, design_system_snapshot: design,
    },
  };
}

// The caller owns the transaction. Never share a mutable session between users.
async function createStarterCopy(client, userId, starter) {
  const {name, theme, design, code} = starter;
  const {rows:[session]} = await client.query(
    'INSERT INTO sessions (user_id, title, theme_id) VALUES ($1, $2, $3) RETURNING id',
    [userId, name, theme]
  );
  const section = {id:randomBytes(5).toString('hex'), heading:name, brief:'', code, status:'done', card:true};
  const {rows:[artifact]} = await client.query(
    `INSERT INTO artifacts (user_id, session_id, kind, title, subtitle, sections, theme_id, design_system_snapshot, editable)
     VALUES ($1, $2, 'document', $3, '', $4::jsonb, $5, $6::jsonb, FALSE) RETURNING id`,
    [userId, session.id, name, JSON.stringify([section]), theme, JSON.stringify(design)]
  );
  await client.query(
    `INSERT INTO messages (session_id, role, content, theme_id, design_system_snapshot, artifact_id)
     VALUES ($1, 'assistant', $2, $3, $4::jsonb, $5)`,
    [session.id, `${name} is open on the board. This is your copy. Ask me to change it whenever you like.`, theme, JSON.stringify(design), artifact.id]
  );
  return { sessionId:session.id, artifactId:artifact.id };
}
module.exports = { appPredicate, createStarterCopy, starterPreview };
