"use client";

/**
 * The parts of a small app that cannot be made from boxes and state alone.
 *
 * Most of an app is wired by the model from the canvas: state variables,
 * controls that drive them, @Calc for arithmetic, a tap that sends the state
 * to the assistant. The components here are the exceptions, where the
 * behaviour is an engine of its own: the rules of chess, a running clock, a
 * question box that sends on Enter. Each one publishes what the person did as
 * a state variable, so the rest of the app, and the assistant, can read it.
 */
import { oweRun } from "../settle";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";
import { defineComponent, useTriggerAction } from "@openuidev/react-lang";
import { Chess, type Square } from "chess.js";
import { useDS, useFollowUp, usePreview } from "../openui-context";
import { cleanClasses, useFormField, useStateValue } from "../openui-canvas";
import { K } from "./shared";
import { createBeat, soundRunning } from "../sound";

// ============================================================================
// ChessBoard
// ============================================================================

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
// The solid glyphs for both sides (drawn white or black), with the selector that stops a phone showing an emoji.
const GLYPH: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const FILES = "abcdefgh";

function safeGame(fen: string | undefined): Chess {
  try {
    return new Chess(fen && fen.trim() ? fen.trim() : START_FEN);
  } catch {
    return new Chess(START_FEN);
  }
}

/** A line of moves as written ("1. Qd8+ Rxd8 2. Rxd8#") as its moves. */
function sanLine(text: string | undefined): string[] {
  return String(text || "").replace(/\d+\.(\.\.)?/g, " ").trim().split(/\s+/).filter(Boolean);
}
/** A move without its check and mate marks, so "Qd8" and "Qd8+" compare equal. */
function bare(move: string): string {
  return move.replace(/[+#!?]/g, "");
}
/** Whether the line ends in mate: then any mate in as few moves also solves it. */
function mateSought(line: string[]): boolean {
  return /#$/.test(line[line.length - 1] || "");
}

export const ChessBoard = defineComponent({
  name: "ChessBoard",
  description:
    'A chess board the person plays on: tap a piece, then a marked square. Only legal moves are accepted (the rules are enforced here, not by you). fen is the position it starts from (omit for the starting position). name publishes what the person has done as state: $name is the moves they made since fen, in standard notation separated by spaces ("Qh5 Nc6 Qxf7#"), and $name_fen is the position reached, and $name_status is where the game stands ("playing", "check", "checkmate", "stalemate", "draw", and for a puzzle "solved" or "missed"); declare the ones you use (`$game = ""`, `$game_status = ""`) and read them in the interface and in a prompt. view is the side at the bottom ("white" default, "black"). max limits how many moves may be entered (3 for "find the three moves"); the person can undo and reset. To make your own move or set a new position, change fen with edit_board: the board restarts from it and $name is cleared. locked true shows a position without letting it be played. solution is for a puzzle: the full intended line, both sides, in standard notation ("Qd8+ Rxd8 Rxd8#"). It is never shown; the board uses it to judge the person at once ($name_status becomes "solved" or "missed"), and it is checked with the real rules before the board is accepted, so work the line out move by move: every move must be legal and a mate must be forced.',
  props: z.object({
    name: z.string(),
    fen: z.string().optional(),
    view: z.enum(["white", "black"]).optional(),
    max: z.number().optional(),
    locked: z.boolean().optional(),
    cls: z.string().optional(),
    solution: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const startFen = props.fen && props.fen.trim() ? props.fen.trim() : START_FEN;
    const publishMoves = useFormField(props.name);
    const publishFen = useFormField(`${props.name}_fen`);
    const publishStatus = useFormField(`${props.name}_status`);
    const wanted = useMemo(() => sanLine(props.solution), [props.solution]);
    const statusOf = useCallback(
      (g: Chess): string => {
        const played = g.history();
        if (wanted.length > 0) {
          if (g.isCheckmate() && played.length <= wanted.length) return "solved";
          if (played.length >= wanted.length) return played.map(bare).join(" ") === wanted.map(bare).join(" ") ? "solved" : "missed";
          if (played.some((m, i) => bare(m) !== bare(wanted[i])) && !mateSought(wanted)) return "missed";
        }
        if (g.isCheckmate()) return "checkmate";
        if (g.isStalemate()) return "stalemate";
        if (g.isDraw()) return "draw";
        return g.isCheck() ? "check" : "playing";
      },
      [wanted]
    );
    const heldMoves = useStateValue(props.name);
    const game = useRef<Chess>(safeGame(startFen));
    const [, redraw] = useState(0);
    const [from, setFrom] = useState<Square | null>(null);
    const restored = useRef(false);
    const lastFen = useRef(startFen);

    // A new starting position (the assistant moved, or set a new puzzle) restarts the board.
    useEffect(() => {
      if (lastFen.current === startFen) return;
      lastFen.current = startFen;
      game.current = safeGame(startFen);
      setFrom(null);
      publishMoves("");
      publishFen(game.current.fen());
      publishStatus(statusOf(game.current));
      redraw((n) => n + 1);
    }, [startFen, publishMoves, publishFen, publishStatus, statusOf]);

    // A board opened again replays the moves that were saved with it.
    useEffect(() => {
      if (restored.current || typeof heldMoves !== "string") return;
      restored.current = true;
      if (!heldMoves.trim() || game.current.history().length > 0) return;
      const g = safeGame(startFen);
      for (const san of heldMoves.trim().split(/\s+/)) {
        try {
          g.move(san);
        } catch {
          break;
        }
      }
      game.current = g;
      // Saved moves that no longer fit this position (the puzzle changed) are let go.
      if (g.history().join(" ") !== heldMoves.trim()) {
        publishMoves(g.history().join(" "));
        publishFen(g.fen());
        publishStatus(statusOf(g));
      }
      redraw((n) => n + 1);
    }, [heldMoves, startFen, publishMoves, publishFen, publishStatus, statusOf]);

    const g = game.current;
    const history = g.history();
    // A puzzle takes as many moves as its solution has, unless max says otherwise.
    const limit = Number.isFinite(props.max) && (props.max as number) > 0 ? (props.max as number) : wanted.length;
    const full = limit > 0 && history.length >= limit;
    const over = g.isGameOver();
    const canPlay = !props.locked && !full && !over;
    const targets = useMemo(() => {
      if (!from || !canPlay) return new Map<string, boolean>();
      return new Map(g.moves({ square: from, verbose: true }).map((m) => [m.to as string, Boolean(m.captured)]));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from, canPlay, history.length]);

    const commit = () => {
      publishMoves(game.current.history().join(" "));
      publishFen(game.current.fen());
      publishStatus(statusOf(game.current));
      setFrom(null);
      redraw((n) => n + 1);
    };
    const tap = (sq: Square) => {
      if (!canPlay) return;
      if (from && targets.has(sq)) {
        try {
          // A pawn reaching the last rank becomes a queen.
          g.move({ from, to: sq, promotion: "q" });
          commit();
        } catch {
          setFrom(null);
        }
        return;
      }
      const piece = g.get(sq);
      setFrom(piece && piece.color === g.turn() && sq !== from ? sq : null);
    };
    const undo = () => {
      if (g.undo()) commit();
    };
    const reset = () => {
      game.current = safeGame(startFen);
      commit();
    };

    const flipped = props.view === "black";
    const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
    const files = flipped ? [...FILES].reverse() : [...FILES];
    const verbose = g.history({ verbose: true });
    const last = verbose[verbose.length - 1];
    const verdict = statusOf(g);
    const status = verdict === "solved" ? "Solved" : verdict === "missed" ? "Not the solution · undo and try again" : g.isCheckmate() ? "Checkmate" : g.isStalemate() ? "Stalemate" : g.isDraw() ? "Draw" : `${g.turn() === "w" ? "White" : "Black"} to move${g.isCheck() ? " · check" : ""}`;
    const light = `color-mix(in srgb, ${K.accent} 10%, #f4f1ea)`;
    const dark = `color-mix(in srgb, ${K.accent} 42%, #8a8f98)`;
    const cls = cleanClasses(props.cls, ds) || "w-full max-w-[440px]";
    const pairs: string[] = [];
    for (let i = 0; i < history.length; i += 2) pairs.push(`${history[i]}${history[i + 1] ? ` ${history[i + 1]}` : ""}`);
    const blackFirst = startFen.split(" ")[1] === "b";

    return (
      <div className={`flex flex-col gap-2 ${cls}`} style={{ color: K.ink, maxWidth: 480, marginInline: "auto" }}>
        <div className="overflow-hidden" style={{ borderRadius: K.radius, border: `1.5px solid ${K.ink}` }}>
          <svg viewBox="0 0 80 80" className="block w-full" role="group" aria-label="Chess board">
            {ranks.map((rank, r) =>
              files.map((file, f) => {
                const sq = `${file}${rank}` as Square;
                const piece = g.get(sq);
                const isDark = (FILES.indexOf(file) + rank) % 2 === 1;
                const picked = from === sq;
                const wasMoved = last && (last.from === sq || last.to === sq);
                const target = targets.get(sq);
                return (
                  <g key={sq} onClick={() => tap(sq)} style={{ cursor: canPlay ? "pointer" : "default" }} role="button" aria-label={`${sq}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : ""}`}>
                    <rect x={f * 10} y={r * 10} width="10" height="10" style={{ fill: isDark ? dark : light }} />
                    {wasMoved || picked ? <rect x={f * 10} y={r * 10} width="10" height="10" style={{ fill: picked ? K.accent : "#f5d90a" }} opacity={picked ? 0.55 : 0.42} /> : null}
                    {f === 0 ? <text x={f * 10 + 0.6} y={r * 10 + 2.6} style={{ fontSize: 2, fontWeight: 700, fill: isDark ? light : dark }}>{rank}</text> : null}
                    {r === 7 ? <text x={f * 10 + 9.4} y={r * 10 + 9.5} textAnchor="end" style={{ fontSize: 2, fontWeight: 700, fill: isDark ? light : dark }}>{file}</text> : null}
                    {piece ? (
                      <text x={f * 10 + 5} y={r * 10 + 8.1} textAnchor="middle" style={{ fontSize: 8.4, fill: piece.color === "w" ? "#ffffff" : "#16171a", stroke: piece.color === "w" ? "#16171a" : "#ffffff", strokeWidth: piece.color === "w" ? 0.42 : 0.22, paintOrder: "stroke", fontFamily: '"Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", sans-serif', userSelect: "none" }}>
                        {GLYPH[piece.type]}
                        {"︎"}
                      </text>
                    ) : null}
                    {target !== undefined ? (
                      target ? <circle cx={f * 10 + 5} cy={r * 10 + 5} r="4.2" fill="none" style={{ stroke: K.ink }} strokeWidth="0.8" opacity="0.55" /> : <circle cx={f * 10 + 5} cy={r * 10 + 5} r="1.5" style={{ fill: K.ink }} opacity="0.4" />
                    ) : null}
                  </g>
                );
              })
            )}
          </svg>
        </div>
        <div className="flex items-center justify-between gap-3" style={{ fontSize: 12.5 }}>
          <span style={{ fontWeight: 700 }}>
            {status}
            {full && !over ? " · all moves entered" : ""}
          </span>
          {props.locked ? null : (
            <span className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={undo} disabled={history.length === 0} className="h-8 cursor-pointer px-3 disabled:cursor-default disabled:opacity-40" style={{ borderRadius: 999, border: `1.5px solid ${K.line}`, fontWeight: 600 }}>
                Undo
              </button>
              <button type="button" onClick={reset} disabled={history.length === 0} className="h-8 cursor-pointer px-3 disabled:cursor-default disabled:opacity-40" style={{ borderRadius: 999, border: `1.5px solid ${K.line}`, fontWeight: 600 }}>
                Reset
              </button>
            </span>
          )}
        </div>
        {history.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1" style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
            {pairs.map((p, i) => (
              <span key={i}>
                <span style={{ color: K.muted }}>{i + 1}.{blackFirst && i === 0 ? ".." : ""}</span> <span style={{ fontWeight: 600 }}>{p}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  },
});

// ============================================================================
// Timer
// ============================================================================

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

export const Timer = defineComponent({
  name: "Timer",
  description:
    'A clock the person starts, pauses and resets. seconds is the length of a countdown (1500 for 25 minutes); 0 or omitted makes it a stopwatch that counts up. label names what is being timed. With name, $name becomes 1 when a countdown reaches zero and 0 when it is reset, so the rest of the board can react (`$focus == 1 ? breakCard : workCard`). Use it for focus sessions, timed practice, cooking, exercise sets. For a countdown to a calendar date use Ticker instead.',
  props: z.object({ seconds: z.number().optional(), label: z.string().optional(), name: z.string().optional(), cls: z.string().optional() }),
  component: ({ props }) => {
    const ds = useDS();
    const total = Number.isFinite(props.seconds) && (props.seconds as number) > 0 ? Math.min(86400, props.seconds as number) : 0;
    const publish = useFormField(props.name || "");
    const [running, setRunning] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    // Time is taken from the clock, not counted in ticks, so a sleeping tab cannot make it drift.
    const startedAt = useRef(0);
    const before = useRef(0);
    useEffect(() => {
      if (!running) return;
      startedAt.current = Date.now();
      const id = setInterval(() => {
        const now = before.current + (Date.now() - startedAt.current) / 1000;
        if (total > 0 && now >= total) {
          before.current = total;
          setElapsed(total);
          setRunning(false);
          publish("1", 1);
        } else setElapsed(now);
      }, 200);
      return () => {
        before.current += (Date.now() - startedAt.current) / 1000;
        clearInterval(id);
      };
    }, [running, total, publish]);
    const done = total > 0 && elapsed >= total;
    const shown = total > 0 ? total - elapsed : elapsed;
    const frac = total > 0 ? Math.min(1, elapsed / total) : (elapsed % 60) / 60;
    const reset = () => {
      setRunning(false);
      before.current = 0;
      setElapsed(0);
      publish("0", 0);
    };
    const R = 54;
    const C = 2 * Math.PI * R;
    const cls = cleanClasses(props.cls, ds) || "w-full";
    return (
      <div className={`flex items-center gap-5 ${cls}`} style={{ color: K.ink }}>
        <div className="relative shrink-0" style={{ width: 132, height: 132 }}>
          <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="66" cy="66" r={R} fill="none" style={{ stroke: K.line }} strokeWidth="8" />
            <circle cx="66" cy="66" r={R} fill="none" style={{ stroke: done ? K.ink : K.accent, transition: "stroke-dashoffset 0.2s linear" }} strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center" style={{ fontFamily: K.display, fontWeight: 800, fontSize: shown >= 3600 ? 22 : 28, fontVariantNumeric: "tabular-nums" }} role="timer" aria-live="off">
            {clock(shown)}
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {props.label ? <span className="truncate" style={{ fontSize: 15, fontWeight: 700 }}>{props.label}</span> : null}
          <span style={{ fontSize: 12.5, color: K.muted }}>{done ? "Time is up" : running ? "Running" : elapsed > 0 ? "Paused" : total > 0 ? `${clock(total)} countdown` : "Stopwatch"}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => (done ? reset() : setRunning((r) => !r))} className="h-10 cursor-pointer px-5" style={{ borderRadius: 999, background: K.ink, color: K.onInk, fontWeight: 700, fontSize: 14 }}>
              {done ? "Again" : running ? "Pause" : elapsed > 0 ? "Resume" : "Start"}
            </button>
            <button type="button" onClick={reset} disabled={elapsed === 0} className="h-10 cursor-pointer px-4 disabled:cursor-default disabled:opacity-40" style={{ borderRadius: 999, border: `1.5px solid ${K.line}`, fontWeight: 600, fontSize: 14 }}>
              Reset
            </button>
          </div>
        </div>
      </div>
    );
  },
});

// ============================================================================
// Ask
// ============================================================================

export const Ask = defineComponent({
  name: "Ask",
  description:
    'A question box inside the interface: the person types and presses Enter (or the arrow), and it is sent to you. prompt is the message you will receive, with {q} where their words go; write it so that, when it arrives later with no other context, it tells you what to do with the answer and where to put it ("On the learning board, answer this about the video as a new note under the others, with a figure or formula where it helps: {q}"). placeholder is the hint in the empty box. This is what turns a board into something the person keeps working in: put one where the next question naturally comes up.',
  props: z.object({ prompt: z.string(), placeholder: z.string().optional(), button: z.string().optional(), cls: z.string().optional() }),
  component: ({ props }) => {
    const ds = useDS();
    const followUp = useFollowUp();
    const [text, setText] = useState("");
    const cls = cleanClasses(props.cls, ds) || "w-full";
    const ready = Boolean(followUp) && text.trim().length > 0;
    const send = () => {
      if (!followUp || !text.trim()) return;
      const q = text.trim().slice(0, 2000);
      const template = String(props.prompt || "{q}");
      followUp(template.includes("{q}") ? template.replace(/\{q\}/g, q) : `${template} ${q}`);
      setText("");
    };
    return (
      <div className={`flex items-center gap-2 ${cls}`} style={{ borderRadius: 999, border: `1.5px solid ${K.line}`, background: K.surface, padding: "5px 5px 5px 16px" }}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent?.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          disabled={!followUp}
          placeholder={followUp ? props.placeholder || "Ask a question" : "Open this in the chat to ask"}
          aria-label={props.placeholder || "Ask a question"}
          className="h-9 min-w-0 flex-1 bg-transparent outline-none"
          style={{ color: K.ink, fontSize: 14.5 }}
        />
        <button type="button" onClick={send} disabled={!ready} aria-label={props.button || "Send"} className="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 disabled:cursor-default disabled:opacity-35" style={{ borderRadius: 999, background: K.ink, color: K.onInk, minWidth: 36, padding: props.button ? "0 14px" : 0, fontWeight: 700, fontSize: 13.5 }}>
          {props.button ? <span>{props.button}</span> : null}
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
            <path d="M10 16V4M4.5 9.5L10 4l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    );
  },
});

// ============================================================================
// Every: time, as a primitive
// ============================================================================

export const Every = defineComponent({
  name: "Every",
  description:
    'Runs an Action again and again while on is true: the passing of time, as a building block. It draws nothing, but like every element it must be in a children list to exist. seconds is the gap between runs (0.05 to 3600; default 1). A countdown is `Every(1, Action([@Set($left, $left > 0 ? $left - 1 : 0), @Set($run, $left > 0 ? 1 : 0)]), $run == 1)` with a Start button that sets $run to 1 (the second step sees the new $left, so it stops exactly at zero); a stopwatch adds 1; a slideshow steps an index. Always give it an on condition that a tap controls, and stop it in its own Action when it is finished. first true also runs it at the moment it turns on, instead of waiting one gap (the first beat of a rhythm).',
  props: z.object({ seconds: z.number().optional(), action: z.any(), on: z.any().optional(), first: z.boolean().optional() }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const plan = useRef(props.action);
    plan.current = props.action;
    const gap = Math.max(0.05, Math.min(3600, Number.isFinite(props.seconds) ? (props.seconds as number) : 1));
    const gapRef = useRef(gap);
    gapRef.current = gap;
    const firstRef = useRef(props.first === true);
    firstRef.current = props.first === true;
    const preview = usePreview();
    const on = !preview && (props.on === undefined || props.on === null ? true : Boolean(props.on) && props.on !== "0" && props.on !== "false");
    useEffect(() => {
      if (!on) return;
      // Each run is due one gap after the last one was due, not after it happened to run, so the
      // rhythm does not drift. A new gap (a tempo change) takes effect from the next run.
      let next = performance.now() + (firstRef.current ? 0 : gapRef.current * 1000);
      let since = gapRef.current;
      let id = 0;
      const beat = createBeat();
      // A run that happens the moment this switches on is owed to whatever switched it on:
      // a request to the assistant that follows the same press waits for it (see settle.ts).
      let finish: (() => void) | null = firstRef.current ? oweRun() : null;
      const run = () => {
        const now = performance.now();
        const p = plan.current;
        const done = finish;
        finish = null;
        // Sounds played by the Action start at the moment it was due, however late the timer woke.
        if (p && typeof p === "object" && document.visibilityState !== "hidden") beat.run(next - now, since, () => void Promise.resolve(trigger("", undefined, p as Parameters<typeof trigger>[2])).finally(() => done?.()));
        else done?.();
        since = gapRef.current;
        next += since * 1000;
        if (next < now) next = now + gapRef.current * 1000;
        arm();
      };
      // With sound running the Action is started a moment early, so its sounds can be placed exactly on the beat.
      const arm = () => { id = window.setTimeout(run, Math.max(0, next - performance.now() - (soundRunning() ? 30 : 0))); };
      arm();
      return () => { window.clearTimeout(id); finish?.(); };
    }, [on, trigger]);
    return null;
  },
});
