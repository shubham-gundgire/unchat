const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { requestedStarter } = require('../seeds/starterApps');
const { runChatAgent } = require('../services/agent');
const { generateChatTitle, provisionalTitle } = require('../services/titles');
const { resolveDesignSystem } = require('../services/designSystemCompiler');
const { publicArtifact } = require('./artifacts');
const { saveBoardState } = require('../services/boardState');
const { pictureUrl } = require('../services/ingest');
const { refreshInstruction, markRefreshed } = require('../services/boards');
const { DEFAULT_DESIGN_SYSTEM_SLUG, SYSTEM_DESIGN_SYSTEMS } = require('../seeds');

const router = express.Router();
router.use(requireAuth);

// Send a chat message in a session, run Claude Sonnet agentic tool loop, and persist both turns
router.post('/:sessionId/messages', async (req, res) => {
  const { sessionId } = req.params;
  // "Refresh" on a board: the server writes the instruction itself, from the lookups saved with the board.
  const refreshId = req.body?.refreshBoard === true && typeof req.body?.boardId === 'string' && /^[0-9a-f-]{36}$/i.test(req.body.boardId) ? req.body.boardId : null;
  let refreshPrompt = '';
  if (refreshId) {
    try {
      const { rows } = await db.query('SELECT live_sources FROM artifacts WHERE id = $1 AND user_id = $2 AND session_id = $3', [refreshId, req.user.id, sessionId]);
      refreshPrompt = refreshInstruction(rows[0]);
    } catch (err) {
      console.error('[chat] refresh lookup failed:', err.message);
    }
    if (!refreshPrompt) return res.status(400).json({ error: 'This board has nothing to refresh: it was not made from live lookups.' });
  }
  const userMessage = refreshPrompt || String(req.body?.message || '').trim();
  // A button on a board sends the assistant a full instruction and shows the person one short line of their own.
  const shownRaw = refreshPrompt ? 'Refresh the board' : typeof req.body?.display === 'string' ? req.body.display.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
  const shown = shownRaw && shownRaw !== userMessage ? shownRaw : '';
  const requestedTheme = req.body?.themeId || null;
  const requestedModel = req.body?.modelId || 'claude-sonnet';

  if (!userMessage) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }
  if (userMessage.length > 12000) {
    return res.status(400).json({ error: 'Message is too long' });
  }

  // The browser asks for a stream with Accept: text/event-stream. Without it
  // the route answers once, with JSON, as before.
  const wantsStream = String(req.headers.accept || '').includes('text/event-stream');
  let streaming = false;
  const send = (event, data) => {
    if (!streaming || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  let userMessageId = null;
  try {
    const { rows: sessRows } = await db.query(
      'SELECT id, title, theme_id FROM sessions WHERE id = $1 AND user_id = $2',
      [sessionId, req.user.id]
    );
    if (!sessRows[0]) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const session = sessRows[0];
    // Named gallery requests use the same theme on the session, message and board.
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId : null;
    const starter = !boardId && requestedStarter(userMessage);
    // A board that is continued keeps the look it was made in: its moves and changes are written in
    // that design system, whatever the picker shows (a gallery app opens in its own).
    let boardTheme = null;
    if (boardId) {
      const { rows: made } = await db.query('SELECT design_system_snapshot FROM artifacts WHERE id = $1 AND user_id = $2', [boardId, req.user.id]).catch(() => ({ rows: [] }));
      const slug = made[0]?.design_system_snapshot?.slug;
      if (slug && SYSTEM_DESIGN_SYSTEMS.some((d) => d.slug === slug)) boardTheme = slug;
    }
    const activeTheme = starter?.theme || boardTheme || requestedTheme || session.theme_id || DEFAULT_DESIGN_SYSTEM_SLUG;
    const designSystem = await resolveDesignSystem(req.user.id, activeTheme);
    const resolvedThemeSlug = designSystem.slug || activeTheme;

    // Load existing history before inserting the new user message
    const { rows: history } = await db.query(
      'SELECT role, COALESCE(prompt, content) AS content, openui_code FROM messages WHERE session_id = $1 ORDER BY created_at ASC',
      [sessionId]
    );

    // The pictures uploaded to this chat since the person's last message came with this one.
    const { rows: newPictures } = await db.query(
      `SELECT id, name FROM sources
       WHERE session_id = $1 AND user_id = $2 AND kind = 'image'
         AND created_at > COALESCE((SELECT MAX(created_at) FROM messages WHERE session_id = $1 AND role = 'user'), 'epoch'::timestamptz)
       ORDER BY created_at ASC LIMIT 10`,
      [sessionId, req.user.id]
    );
    const attachments = newPictures.map((p) => ({ id: p.id, name: p.name, url: pictureUrl(p.id) }));

    // Persist user turn
    const { rows: userMsgRows } = await db.query(
      `
        INSERT INTO messages (session_id, role, content, theme_id, prompt, attachments)
        VALUES ($1, 'user', $2, $3, $4, $5::jsonb)
        RETURNING id, role, content, openui_code, tool_calls, theme_id, design_system_snapshot, created_at, attachments
      `,
      [sessionId, shown || userMessage, resolvedThemeSlug, shown ? userMessage : null, JSON.stringify(attachments)]
    );
    userMessageId = userMsgRows[0].id;

    // A new chat is named from its first message. It gets a provisional name
    // at once (the start of the message); the title model writes the real one
    // while the answer is being made.
    let updatedTitle = session.title;
    let titlePromise = null;
    if (history.length === 0 && session.title === 'New Chat') {
      const provisional = starter?.name || provisionalTitle(userMessage);
      updatedTitle = provisional;
      await db.query(
        'UPDATE sessions SET title = $1, theme_id = $2, updated_at = NOW() WHERE id = $3',
        [updatedTitle, resolvedThemeSlug, sessionId]
      );
      if (!starter) titlePromise = generateChatTitle(userMessage)
        .then(async (title) => {
          if (!title) return;
          // Only the provisional name is replaced: a name the user typed in
          // the meantime stays.
          const { rowCount } = await db.query(
            'UPDATE sessions SET title = $1 WHERE id = $2 AND user_id = $3 AND title = $4',
            [title, sessionId, req.user.id, provisional]
          );
          if (!rowCount) return;
          updatedTitle = title;
          send('title', { sessionTitle: title });
        })
        .catch((titleErr) => console.error('[title] not saved:', titleErr.message));
    } else {
      await db.query(
        'UPDATE sessions SET theme_id = $1, updated_at = NOW() WHERE id = $2',
        [resolvedThemeSlug, sessionId]
      );
    }

    if (wantsStream) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      streaming = true;
      send('start', { userMessage: userMsgRows[0], sessionTitle: updatedTitle });
    }

    // What the person has done on the open board travels with the message, so the
    // assistant reads the board as it is now, not as it was last saved.
    const openBoardId = typeof req.body?.boardId === 'string' && /^[0-9a-f-]{36}$/i.test(req.body.boardId) ? req.body.boardId : null;
    if (openBoardId && req.body?.boardState && typeof req.body.boardState === 'object') {
      try {
        await saveBoardState({ artifactId: openBoardId, userId: req.user.id, state: req.body.boardState });
      } catch (err) {
        console.error('[chat] board state save failed:', err.message);
      }
    }

    // Run selected AI model agent with full compiled Design System directive
    const agentRes = await runChatAgent({
      onEvent: wantsStream ? (event) => send(event.type, event) : undefined,
      userId: req.user.id,
      sessionId,
      themeId: resolvedThemeSlug,
      designSystem,
      modelId: requestedModel,
      history,
      userMessage,
      boardId,
    });

    // A refresh that looked things up and found nothing to change still counts: the board is as of now.
    if (refreshPrompt && !agentRes.artifact) {
      try {
        await markRefreshed(refreshId);
      } catch (err) {
        console.error('[chat] refresh mark failed:', err.message);
      }
    }

    const u = agentRes.usage;
    if (u) {
      console.log(
        `[chat] model=${agentRes.model} calls=${u.calls} in=${u.input} out=${u.output} cacheWrite=${u.cacheWrite} cacheRead=${u.cacheRead} repaired=${!!agentRes.repaired} errors=${(agentRes.errors || []).length}`
      );
    }

    // The snapshot is what the renderer needs to redraw this message later.
    // Recipes are prompt material only, so they are left out of every row.
    const { recipes: _recipes, ...designSystemSnapshot } = designSystem;

    // Persist assistant turn with a frozen design_system_snapshot so switching themes NEVER alters past messages
    const { rows: assistantMsgRows } = await db.query(
      `
        INSERT INTO messages (session_id, role, content, openui_code, tool_calls, theme_id, design_system_snapshot, query_results, artifact_id)
        VALUES ($1, 'assistant', $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
        RETURNING id, role, content, openui_code, tool_calls, theme_id, design_system_snapshot, query_results, created_at, artifact_id
      `,
      [
        sessionId,
        agentRes.summary || 'Here is your interactive view.',
        agentRes.openuiCode,
        JSON.stringify(agentRes.toolCalls || []),
        resolvedThemeSlug,
        JSON.stringify(designSystemSnapshot),
        // The rows the interface is bound to, frozen with the message.
        JSON.stringify(agentRes.queryResults || {}),
        agentRes.artifact?.id || null,
      ]
    );
    if (agentRes.artifact) {
      const a = agentRes.artifact;
      assistantMsgRows[0].artifact = {
        id: a.id,
        kind: a.kind,
        title: a.title,
        subtitle: a.subtitle,
        sectionCount: a.sections.length,
      };
    }

    userMessageId = null;
    // The title call has its own time limit, so this never holds the answer long.
    if (titlePromise) await titlePromise;
    const result = {
      sessionTitle: updatedTitle,
      userMessage: userMsgRows[0],
      assistantMessage: assistantMsgRows[0],
      artifact: agentRes.artifact ? publicArtifact(agentRes.artifact) : undefined,
      // How the turn went: tokens, model calls, and whether the interface needed a repair.
      meta: { model: agentRes.model || requestedModel, usage: agentRes.usage || null, repaired: !!agentRes.repaired, repairReasons: agentRes.repairReasons || [], errors: agentRes.errors || [] },
    };
    if (streaming) {
      // The saved message is the truth: it replaces whatever was streamed
      // (a repair may have changed the interface after the last delta).
      send('done', result);
      return res.end();
    }
    return res.json(result);
  } catch (err) {
    console.error('Chat turn error:', err.name, err.status);
    // The turn failed after the question was saved. Remove it, so the history
    // stays in question/answer pairs and a retry does not store it twice.
    if (userMessageId) {
      await db
        .query('DELETE FROM messages WHERE id = $1 AND session_id = $2', [userMessageId, sessionId])
        .catch((cleanupErr) => console.error('Chat cleanup error:', cleanupErr.message));
    }
    const error = err.status === 429
      ? 'The model is busy. Please try again shortly.'
      : 'Failed to generate the response. Please try again.'
    if (streaming) {
      send('error', { error });
      return res.end();
    }
    return res.status(500).json({ error });
  }
});

module.exports = router;
