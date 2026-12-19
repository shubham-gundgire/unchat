/**
 * Checks a chess position and an intended line with the real rules, so a board
 * never goes out with an illegal position or a "mate in 2" that is not one.
 * A language model writes plausible chess, not reliable chess: this is the
 * part that knows the rules.
 */
const { Chess } = require('chess.js');

const BUDGET_MS = 400;

function open(fen) {
  try {
    return { game: fen && String(fen).trim() ? new Chess(String(fen).trim()) : new Chess() };
  } catch (err) {
    return { error: String(err.message || err) };
  }
}

function matingMoves(game) {
  const out = [];
  for (const move of game.moves()) {
    game.move(move);
    if (game.isCheckmate()) out.push(move);
    game.undo();
  }
  return out;
}

/** A first move after which every reply still allows mate on the next move, or null. */
function forcedMateInTwo(game, deadline) {
  for (const first of game.moves()) {
    if (Date.now() > deadline) return undefined;
    game.move(first);
    const replies = game.moves();
    let forced = replies.length > 0;
    for (const reply of replies) {
      game.move(reply);
      const mates = matingMoves(game).length > 0;
      game.undo();
      if (!mates) {
        forced = false;
        break;
      }
    }
    game.undo();
    if (forced) return first;
  }
  return null;
}

/**
 * Returns a list of problems, empty when the position and the line hold.
 * solution is the intended line in standard notation, both sides, in order.
 */
function checkChess(fen, solution) {
  const errors = [];
  const opened = open(fen);
  if (opened.error) return [`fen is not a legal chess position (${opened.error}). Write the full position: pieces, side to move, castling, en passant, move counters.`];
  const game = opened.game;
  if (game.isGameOver()) errors.push('the position in fen is already finished (checkmate, stalemate or a draw), so nothing can be played from it.');
  const line = String(solution || '').replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (line.length === 0) return errors;

  const start = game.fen();
  const mateNow = matingMoves(game);
  for (let i = 0; i < line.length; i += 1) {
    try {
      game.move(line[i]);
    } catch {
      const legal = game.moves();
      errors.push(
        `solution move ${i + 1} ("${line[i]}") is not legal in the position reached. Legal moves there: ${legal.slice(0, 40).join(', ') || (game.isCheckmate() ? 'none, because the move before it is already checkmate' : 'none')}. Change the position or the line so every move is legal.`
      );
      return errors;
    }
  }
  const claimsMate = /#$/.test(line[line.length - 1]);
  if (claimsMate && !game.isCheckmate()) errors.push(`the solution ends with "${line[line.length - 1]}" but that is not checkmate in the position reached.`);
  if (!game.isCheckmate()) return errors;

  if (line.length > 1 && mateNow.length > 0) {
    errors.push(`the position already has checkmate in one move (${mateNow.join(', ')}), so the ${line.length}-move solution is not the answer. Change the position.`);
    return errors;
  }
  if (line.length === 3) {
    const probe = new Chess(start);
    probe.move(line[0]);
    for (const reply of probe.moves()) {
      probe.move(reply);
      const mates = matingMoves(probe).length > 0;
      probe.undo();
      if (!mates) {
        errors.push(`the solution is not forced: after ${line[0]}, the reply ${reply} leaves no checkmate on the next move. Change the position so every reply is mated.`);
        break;
      }
    }
  } else if (line.length > 3) {
    const quicker = forcedMateInTwo(new Chess(start), Date.now() + BUDGET_MS);
    if (quicker) errors.push(`the position has a quicker forced checkmate in two starting with ${quicker}, so the ${line.length}-move solution is not the answer.`);
  }
  return errors;
}

module.exports = { checkChess };
