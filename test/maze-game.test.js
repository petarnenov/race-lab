import { test } from 'node:test';
import assert from 'node:assert/strict';

import { countPellets, createMazeGame, PAUSE_TICKS, queueDirection, startMazeGame, tickMaze } from '../src/maze/maze-game.js';
import { HOUSE_CENTER, HOUSE_EXIT, isDoor, isOpen, PLAYER_START, sameCell, START_PELLETS } from '../src/maze/maze-layout.js';

const ALWAYS_FIRST = () => 0;
const ALWAYS_LAST = () => 0.99;
// A pellet no test comes near, so the level is not cleared under a test.
const FAR_CELL = { x: 19, y: 1 };

function emptyPellets() {
  return START_PELLETS.map((row) => ' '.repeat(row.length));
}

function withPellet(pellets, { x, y }, symbol) {
  return pellets.map((row, rowIndex) => (rowIndex === y ? row.slice(0, x) + symbol + row.slice(x + 1) : row));
}

function chaserAt(id, x, y, direction, mode) {
  return { id, x, y, direction, mode };
}

function onePellet(cell = FAR_CELL, symbol = '.') {
  return withPellet(emptyPellets(), cell, symbol);
}

// A running game with the given parts replaced; the chasers default to none, so only the ones a test names act.
function runningGame(overrides = {}) {
  return { ...startMazeGame(), chasers: [], pellets: onePellet(), ...overrides };
}

function player(x, y, direction, queuedDirection = null) {
  return { x, y, direction, queuedDirection };
}

function tickTimes(state, count, random = ALWAYS_FIRST) {
  let next = state;
  for (let index = 0; index < count; index += 1) next = tickMaze(next, { random });
  return next;
}

test('a new game is ready with full pellets, 3 lives and ticks to nothing until started', () => {
  const ready = createMazeGame();
  assert.equal(ready.status, 'ready');
  assert.deepEqual([ready.level, ready.lives, ready.score, ready.tick], [1, 3, 0, 0]);
  assert.equal(countPellets(ready.pellets), countPellets(START_PELLETS));
  assert.deepEqual(ready.player, { ...PLAYER_START, direction: 'left', queuedDirection: null });
  assert.deepEqual(ready.chasers.map((chaser) => [chaser.id, chaser.mode]), [
    ['ember', 'scatter'],
    ['tide', 'home'],
    ['moss', 'home'],
    ['dusk', 'home'],
  ]);
  assert.equal(tickMaze(ready, { random: ALWAYS_FIRST }), ready);
  assert.equal(startMazeGame().status, 'running');
});

test('the player moves one cell per tick and eats the pellet it reaches for 10 points', () => {
  const state = runningGame({ player: player(10, 15, 'left'), pellets: withPellet(onePellet(), { x: 9, y: 15 }, '.') });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.deepEqual([next.player.x, next.player.y, next.tick], [9, 15, 1]);
  assert.equal(next.score, 10);
  assert.deepEqual(next.events, ['pellet']);
  assert.equal(next.pellets[15][9], ' ');
  assert.equal(state.player.x, 10, 'the old state stays as it was');
});

test('a queued direction waits until its way is open, then turns and is used up', () => {
  const queued = queueDirection(runningGame({ player: player(10, 15, 'left') }), 'up');
  assert.equal(queued.ok, true);
  assert.equal(queued.state.player.queuedDirection, 'up');
  const twoTicks = tickTimes(queued.state, 2);
  assert.deepEqual([twoTicks.player.x, twoTicks.player.y, twoTicks.player.direction], [8, 15, 'left']);
  const turned = tickMaze(twoTicks, { random: ALWAYS_FIRST });
  assert.deepEqual(turned.player, { x: 8, y: 14, direction: 'up', queuedDirection: null });
});

test('queueDirection refuses unknown directions and games that are not running', () => {
  assert.deepEqual(queueDirection(runningGame(), 'north'), { ok: false, reason: 'invalid-direction' });
  assert.deepEqual(queueDirection(createMazeGame(), 'up'), { ok: false, reason: 'not-running' });
});

test('a wall stops the player, which stands until a way is chosen', () => {
  const blocked = tickMaze(runningGame({ player: player(1, 15, 'left') }), { random: ALWAYS_FIRST });
  assert.deepEqual([blocked.player.x, blocked.player.y, blocked.player.direction], [1, 15, 'left']);
  const still = tickMaze(runningGame({ player: player(1, 15, null) }), { random: ALWAYS_FIRST });
  assert.deepEqual([still.player.x, still.player.y], [1, 15]);
});

test('the tunnel row wraps the player from one side of the maze to the other', () => {
  const left = tickMaze(runningGame({ player: player(0, 9, 'left') }), { random: ALWAYS_FIRST });
  assert.deepEqual([left.player.x, left.player.y], [20, 9]);
  const right = tickMaze(runningGame({ player: player(20, 9, 'right') }), { random: ALWAYS_FIRST });
  assert.deepEqual([right.player.x, right.player.y], [0, 9]);
});

test('a power pellet scores 50, frightens and turns around the hunting chasers', () => {
  const state = runningGame({
    player: player(2, 21, 'left'),
    pellets: withPellet(onePellet(), { x: 1, y: 21 }, 'o'),
    chasers: [chaserAt('ember', 8, 7, 'left', 'scatter'), chaserAt('tide', 9, 9, null, 'home')],
    eatChain: 2,
  });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(next.score, 50);
  assert.deepEqual(next.events, ['power']);
  assert.equal(next.frightenedTicks, 29);
  assert.equal(next.eatChain, 0);
  assert.deepEqual(next.chasers.map((chaser) => chaser.mode), ['frightened', 'home']);
  assert.equal(next.chasers[0].direction, 'right');
});

test('the frightened time shrinks with each level down to 10 ticks', () => {
  const powerAt = (level) =>
    tickMaze(runningGame({ level, player: player(2, 21, 'left'), pellets: withPellet(onePellet(), { x: 1, y: 21 }, 'o') }), { random: ALWAYS_FIRST })
      .frightenedTicks;
  assert.deepEqual([powerAt(1), powerAt(2), powerAt(4), powerAt(9)], [29, 24, 14, 9]);
});

test('frightened chasers the player touches are eaten for 200, 400, 800 and 1600 in a row', () => {
  const frightened = ['ember', 'tide', 'moss', 'dusk'].map((id) => chaserAt(id, 6, 3, 'left', 'frightened'));
  const state = runningGame({ player: player(5, 3, 'right'), chasers: frightened, frightenedTicks: 5 });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(next.score, 200 + 400 + 800 + 1600);
  assert.deepEqual(next.events, ['chaser-eaten']);
  assert.ok(next.chasers.every((chaser) => chaser.mode === 'eaten'));
  assert.equal(next.eatChain, 4);

  const longChain = runningGame({ player: player(5, 3, 'right'), chasers: [frightened[0]], frightenedTicks: 5, eatChain: 6 });
  assert.equal(tickMaze(longChain, { random: ALWAYS_FIRST }).score, 1600);
});

test('touching a hunting chaser costs a life, resets the positions and pauses the game', () => {
  const state = runningGame({
    player: player(5, 3, 'right'),
    chasers: [chaserAt('ember', 6, 3, 'left', 'chase')],
    frightenedTicks: 0,
    roundTick: 80,
    score: 120,
  });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(next.lives, 2);
  assert.deepEqual(next.events, ['life-lost']);
  assert.equal(next.score, 120);
  assert.deepEqual([next.pauseTicks, next.roundTick], [PAUSE_TICKS, 0]);
  assert.deepEqual(next.player, { ...PLAYER_START, direction: 'left', queuedDirection: null });
  assert.deepEqual(next.chasers.map((chaser) => chaser.mode), ['scatter', 'home', 'home', 'home']);

  const paused = tickMaze(next, { random: ALWAYS_FIRST });
  assert.deepEqual([paused.tick, paused.pauseTicks, paused.player.x], [next.tick + 1, PAUSE_TICKS - 1, PLAYER_START.x]);
  assert.deepEqual(paused.events, []);
  const resumed = tickTimes(next, PAUSE_TICKS + 1);
  assert.equal(resumed.player.x, PLAYER_START.x - 1);
});

test('a chaser that steps onto a standing player costs a life too', () => {
  const state = runningGame({ player: player(1, 15, 'left'), chasers: [chaserAt('ember', 2, 15, 'left', 'chase')], roundTick: 80 });
  assert.deepEqual(tickMaze(state, { random: ALWAYS_FIRST }).events, ['life-lost']);
});

test('a player and a chaser that swap cells meet', () => {
  const state = runningGame({ player: player(5, 3, 'right'), chasers: [chaserAt('ember', 6, 3, 'left', 'scatter')] });
  assert.equal(tickMaze(state, { random: ALWAYS_FIRST }).lives, 2);
});

test('chasers at home or on their way home never touch the player', () => {
  const state = runningGame({ player: player(5, 3, 'right'), chasers: [chaserAt('ember', 6, 3, 'left', 'eaten'), chaserAt('tide', 6, 3, null, 'home')] });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(next.lives, 3);
  assert.deepEqual(next.events, []);
});

test('losing the last life ends the game and an over game no longer ticks', () => {
  const state = runningGame({ lives: 1, player: player(5, 3, 'right'), chasers: [chaserAt('ember', 6, 3, 'left', 'chase')] });
  const over = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(over.status, 'over');
  assert.equal(over.lives, 0);
  assert.deepEqual(over.events, ['life-lost', 'game-over']);
  assert.deepEqual([over.player.x, over.player.y], [6, 3]);
  assert.equal(tickMaze(over, { random: ALWAYS_FIRST }), over);
});

test('eating the last pellet clears the level: pellets come back, positions reset and the game pauses', () => {
  const state = runningGame({ player: player(10, 15, 'left'), pellets: onePellet({ x: 9, y: 15 }), score: 500 });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.deepEqual(next.events, ['pellet', 'level-cleared']);
  assert.equal(next.level, 2);
  assert.equal(next.score, 510);
  assert.deepEqual(next.pellets, [...START_PELLETS]);
  assert.equal(next.pauseTicks, PAUSE_TICKS);
  assert.deepEqual([next.player.x, next.player.y], [PLAYER_START.x, PLAYER_START.y]);
});

test('chasers leave the house through the door at their release tick', () => {
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('tide', 9, 9, null, 'home'), chaserAt('moss', 10, 9, null, 'home')], roundTick: 10 });
  const path = [];
  let next = state;
  for (let index = 0; index < 3; index += 1) {
    next = tickMaze(next, { random: ALWAYS_FIRST });
    path.push([next.chasers[0].x, next.chasers[0].y, next.chasers[0].mode]);
  }
  assert.deepEqual(path, [
    [10, 9, 'home'],
    [10, 8, 'home'],
    [10, 7, 'scatter'],
  ]);
  assert.deepEqual([next.chasers[1].x, next.chasers[1].y], [10, 9], 'moss waits for round tick 30');
});

test('an eaten chaser runs home through the door and comes back out', () => {
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 8, 7, 'right', 'eaten')] });
  const path = [];
  let next = state;
  for (let index = 0; index < 6; index += 1) {
    next = tickMaze(next, { random: ALWAYS_FIRST });
    path.push([next.chasers[0].x, next.chasers[0].y, next.chasers[0].mode]);
  }
  assert.deepEqual(path, [
    [9, 7, 'eaten'],
    [HOUSE_EXIT.x, HOUSE_EXIT.y, 'eaten'],
    [10, 8, 'eaten'],
    [10, 9, 'home'],
    [10, 8, 'home'],
    [HOUSE_EXIT.x, HOUSE_EXIT.y, 'scatter'],
  ]);
});

test('frightened chasers move on even ticks only and turn at random', () => {
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 9, 7, 'right', 'frightened')], frightenedTicks: 20 });
  const odd = tickMaze(state, { random: ALWAYS_FIRST });
  assert.deepEqual([odd.chasers[0].x, odd.chasers[0].y], [9, 7]);
  const first = tickMaze(odd, { random: ALWAYS_FIRST });
  assert.deepEqual([first.chasers[0].x, first.chasers[0].y, first.chasers[0].direction], [9, 6, 'up']);
  const last = tickMaze(odd, { random: ALWAYS_LAST });
  assert.deepEqual([last.chasers[0].x, last.chasers[0].y, last.chasers[0].direction], [10, 7, 'right']);
});

test('when the frightened time runs out the chasers hunt again by the schedule', () => {
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 9, 7, 'right', 'frightened')], frightenedTicks: 1, roundTick: 40 });
  const next = tickMaze(state, { random: ALWAYS_FIRST });
  assert.equal(next.frightenedTicks, 0);
  assert.equal(next.chasers[0].mode, 'chase');
  assert.equal(next.roundTick, 40, 'the round clock stands still while frightened');
});

test('the schedule switches hunting chasers between scatter and chase by round tick', () => {
  const modeAfter = (roundTick) => tickMaze(runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 9, 7, 'right', 'scatter')], roundTick }), { random: ALWAYS_FIRST }).chasers[0].mode;
  assert.deepEqual([modeAfter(33), modeAfter(34), modeAfter(133), modeAfter(134), modeAfter(168), modeAfter(169)], ['scatter', 'chase', 'chase', 'scatter', 'scatter', 'chase']);
});

test('hunting chasers skip one tick in 4 at level 1, in 6 at level 2 and in 10 from level 3', () => {
  const movesOn = (level, tick) => {
    const next = tickMaze(runningGame({ level, tick, player: player(1, 15, null), chasers: [chaserAt('ember', 9, 7, 'right', 'scatter')] }), { random: ALWAYS_FIRST });
    return next.chasers[0].x !== 9 || next.chasers[0].y !== 7;
  };
  assert.deepEqual([movesOn(1, 2), movesOn(1, 3), movesOn(2, 4), movesOn(2, 6), movesOn(3, 8), movesOn(3, 10)], [false, true, false, true, false, true]);
});

function turnOf(id, playerCell, mode = 'chase') {
  const state = runningGame({ player: playerCell, chasers: [chaserAt(id, 9, 7, 'right', mode)], roundTick: mode === 'chase' ? 50 : 0 });
  return tickMaze(state, { random: ALWAYS_FIRST }).chasers[0].direction;
}

test('each chaser picks the open way closest to its own target', () => {
  assert.equal(turnOf('ember', player(9, 1, null)), 'up', 'ember heads for the player');
  assert.equal(turnOf('ember', player(19, 13, null)), 'right');
  assert.equal(turnOf('moss', player(9, 1, null)), 'right', 'moss near the player heads for its corner');
  assert.equal(turnOf('moss', player(1, 1, null)), 'up', 'moss far from the player heads for it');
  assert.equal(turnOf('tide', player(15, 3, 'left')), 'up', 'tide heads four cells ahead of the player');
  assert.equal(turnOf('ember', player(15, 3, 'left')), 'right');
  assert.equal(turnOf('ember', player(9, 1, null), 'scatter'), 'right', 'in scatter ember heads for its corner');
});

test('dusk wanders: it turns at random even while chasing', () => {
  assert.equal(turnOf('dusk', player(1, 15, null)), 'up');
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('dusk', 9, 7, 'right', 'chase')], roundTick: 50 });
  assert.equal(tickMaze(state, { random: ALWAYS_LAST }).chasers[0].direction, 'right');
});

test('a chaser does not turn back unless the way ahead is closed', () => {
  const state = runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 9, 7, 'right', 'chase')], roundTick: 50 });
  const next = tickMaze({ ...state, player: player(8, 7, null) }, { random: ALWAYS_FIRST });
  assert.notEqual(next.chasers[0].direction, 'left');
});

test('an eaten chaser below the house finds its way home along open cells', () => {
  let next = runningGame({ player: player(1, 15, null), chasers: [chaserAt('ember', 10, 13, 'left', 'eaten')] });
  const cells = [];
  for (let index = 0; index < 60 && next.chasers[0].mode === 'eaten'; index += 1) {
    next = tickMaze(next, { random: ALWAYS_FIRST });
    cells.push({ x: next.chasers[0].x, y: next.chasers[0].y });
  }
  assert.equal(next.chasers[0].mode, 'home');
  assert.deepEqual(cells.at(-1), HOUSE_CENTER);
  assert.ok(cells.every((cell) => isOpen(cell) || isDoor(cell) || sameCell(cell, HOUSE_CENTER)), JSON.stringify(cells));
});

test('a hit on the tick that eats the last pellet costs the life first; the level clears after the pause', () => {
  const state = runningGame({ player: player(5, 3, 'right'), pellets: onePellet({ x: 6, y: 3 }), chasers: [chaserAt('ember', 6, 3, 'left', 'chase')], roundTick: 80 });
  const hit = tickMaze(state, { random: ALWAYS_FIRST });
  assert.deepEqual(hit.events, ['pellet', 'life-lost']);
  assert.deepEqual([hit.level, hit.lives, countPellets(hit.pellets)], [1, 2, 0]);
  const resumed = tickTimes(hit, PAUSE_TICKS + 1);
  assert.deepEqual(resumed.events, ['level-cleared']);
  assert.deepEqual([resumed.level, resumed.lives, countPellets(resumed.pellets)], [2, 2, countPellets(START_PELLETS)]);

  const over = tickMaze({ ...state, lives: 1 }, { random: ALWAYS_FIRST });
  assert.deepEqual([over.status, over.level, over.events], ['over', 1, ['pellet', 'life-lost', 'game-over']]);
});
