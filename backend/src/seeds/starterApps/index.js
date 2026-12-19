// The gallery and the agent compile the same allowlisted OpenUI programs.
const { recipes: _recipes, ...design } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'skeuomorphism');
const { recipes: _questRecipes, ...quest } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'quest');
const { recipes: _sketchRecipes, ...sketchbook } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'sketchbook');
const { recipes: _bonfireRecipes, ...bonfire } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'bonfire');
const { recipes: _paprikaRecipes, ...paprika } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'paprika');
const { recipes: _lilacRecipes, ...lilac } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'lilac');
const { recipes: _signalRecipes, ...signal } = require('..').SYSTEM_DESIGN_SYSTEMS.find(d => d.slug === 'signal');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8').trim();
const starters = [{
  id:'calculator', name:'Calculator', theme:design.slug, design,
  blurb:'Desktop calculator with memory, percentages, grand total and a 120-step history.',
  code:read('calculator.openui'),
}, {
  id:'groovebox', name:'Groovebox', theme:design.slug, design,
  blurb:'Sixteen-pad drum machine: three synthesized kits, a 16-step sequencer with swing, live recording, eight patterns and a knob for every part of a sound.',
  code:read('groovebox.openui'),
}, {
  id:'chess', name:'Chess', theme:quest.slug, design:quest,
  blurb:'Play White against the assistant. The board knows every rule, so only legal moves can be made; each move you make is sent to the chat and the assistant answers with its own.',
  code:read('chess.openui'),
}, {
  id:'tic-tac-toe', name:'Tic Tac Toe', theme:quest.slug, design:quest,
  blurb:'Three in a row against the assistant, with a running score, undo and reset.',
  code:read('tictactoe.openui'),
}, {
  id:'sudoku', name:'Sudoku', theme:quest.slug, design:quest,
  blurb:'Six puzzles from easy to hard with a clock, mistake count, hints, undo and keyboard entry.',
  code:read('sudoku.openui'),
}, {
  id:'diagram-maker', name:'Diagram Maker', theme:sketchbook.slug, design:sketchbook,
  blurb:'Type what you want drawn: the assistant draws hand-sketched diagrams onto one canvas, as many as you ask for, and redraws the one you select when you ask for a change. Layout, direction, remove, undo.',
  code:read('diagram-maker.openui'),
}, {
  id:'video-hub', name:'Video Hub', theme:bonfire.slug, design:bonfire,
  blurb:'Search videos and get 10, 20 or 30 at a time, load more, watch one, and keep notes under it stamped with the time; tap a note to jump back there.',
  code:read('video-hub.openui'),
}, {
  id:'lilac-market', name:'Lilac Market', theme:lilac.slug, design:lilac,
  blurb:'Search Amazon in India, the US or the UK, sort the results, open a product for its details, about-this-item points and the latest reviews, and keep a cart while you decide.',
  code:read('lilac-market.openui'),
}, {
  id:'lilac-weather', name:'Lilac Weather', theme:lilac.slug, design:lilac,
  blurb:'Search any city for its next 7 days: highs and lows, rain chance and precipitation, wind, sunrise and sunset, in °C or °F, with a week at a glance.',
  code:read('lilac-weather.openui'),
}, {
  id:'paprika-eats', name:'Paprika Eats', theme:paprika.slug, design:paprika,
  blurb:'Find the best or nearest places to eat in any area, or near you, see them on a map, open one for its Google reviews, food, service and atmosphere marks, hours and directions, and save favourites.',
  code:read('paprika-eats.openui'),
}, {
  id:'graphing-calc', name:'Graphing Calculator', theme:design.slug, design:design,
  blurb:'Plot three functions and calculate with scientific keys, memory and history.',
  code:read('graphing-calc.openui'),
}, {
  id:'flashcards', name:'Flashcards', theme:signal.slug, design:signal,
  blurb:'Practice a deck with spaced repetition, edit cards and track recall.',
  code:read('flashcards.openui'),
}, {
  id:'brainstorm', name:'Brainstorm', theme:signal.slug, design:signal,
  blurb:'Collect ideas, vote on them and summarize the wall together.',
  code:read('brainstorm.openui'),
}, {
  id:'focus-timer', name:'Focus Timer', theme:design.slug, design:design,
  blurb:'Plan tasks and alternate focus sessions with short or long breaks.',
  code:read('focus-timer.openui'),
}, {
  id:'split-bills', name:'Split Bills', theme:signal.slug, design:signal,
  blurb:'Record group expenses, choose who shares each bill and settle balances.',
  code:read('split-bills.openui'),
}];

function loadStarters() { return starters; }

// Match the whole request. Extra rules, data or styling belong to the planner.
const aliases = new Map([
  ['drum machine', 'groovebox'], ['drum sequencer', 'groovebox'],
  ['graphing calc', 'graphing-calc'], ['flash cards', 'flashcards'],
  ['pomodoro timer', 'focus-timer'], ['bill splitter', 'split-bills'],
  ['weather app', 'lilac-weather'], ['video search app', 'video-hub'],
  ['restaurant finder', 'paprika-eats'], ['amazon shopping app', 'lilac-market'],
  ['tictactoe', 'tic-tac-toe'], ['noughts and crosses', 'tic-tac-toe'],
]);

function requestedStarter(message) {
  const text = String(message || '').toLowerCase().replace(/[’]/g, "'").replace(/[\s-]+/g, ' ').trim()
    .replace(/[?!.]+$/, '').replace(/,? please$/, '')
    .replace(/^(?:(?:can|could|would) you |can (?:i|we) |let's |i want to |i'd like to )?(?:please )?(?:build|create|open|recreate|launch|make|play|start) (?:me )?(?:the |an? )?(?:game of )?/, '');
  const game = text.match(/^(chess|tic tac toe|tictactoe|noughts and crosses)(?: game| app)? (?:against|with|vs\.?) (?:the |an? )?(?:ai|agent|assistant|computer|you|me)$/);
  const name = (game?.[1] || text).replace(/ (?:starter )?app$/, '');
  const id = aliases.get(text) || aliases.get(name);
  return starters.find(s => s.id === id || name === s.name.toLowerCase() ||
    (['chess', 'tic-tac-toe', 'sudoku'].includes(s.id) && name === s.name.toLowerCase() + ' game'));
}

module.exports = { loadStarters, requestedStarter };
