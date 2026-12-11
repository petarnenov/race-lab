import {
  DELTAS,
  DIRECTIONS,
  HOUSE_CENTER,
  HOUSE_EXIT,
  MAZE_HEIGHT,
  MAZE_WIDTH,
  OPPOSITE,
  PLAYER_START,
  START_PELLETS,
  isDoor,
  isOpen,
  sameCell,
  step,
} from './maze-layout.js';

export const START_LIVES = 3;
export const PAUSE_TICKS = 10;
export const CHASER_IDS = Object.freeze(['ember', 'tide', 'moss', 'dusk']);
const PELLET_POINTS = 10;
const POWER_POINTS = 50;
const FIRST_CHASER_POINTS = 200;
const LAST_CHAIN_STEP = 3;
const TIDE_LEAD_CELLS = 4;
const MOSS_SHY_DISTANCE = 8;

const RELEASE_TICKS = Object.freeze({ ember: 0, tide: 10, moss: 30, dusk: 50 });
const SCATTER_CORNERS = Object.freeze({
  ember: { x: MAZE_WIDTH - 1, y: -2 },
  tide: { x: MAZE_WIDTH - 1, y: MAZE_HEIGHT + 1 },
  moss: { x: 0, y: MAZE_HEIGHT + 1 },
  dusk: { x: 0, y: -2 },
});
// Round ticks at which each scheduled mode ends; after the last one the chasers chase for good.
const SCHEDULE = Object.freeze([
  { mode: 'scatter', until: 35 },
  { mode: 'chase', until: 135 },
  { mode: 'scatter', until: 170 },
]);
const HUNTING_MODES = Object.freeze(['scatter', 'chase']);

function isHunting(chaser) {
  return HUNTING_MODES.includes(chaser.mode);
}

function scheduledMode(roundTick) {
  return SCHEDULE.find((phase) => roundTick < phase.until)?.mode ?? 'chase';
}

function frightenedTicksFor(level) {
  return Math.max(30 - 5 * (level - 1), 10);
}

// A chaser on the hunt skips one tick in every this many, so the player can outrun it; less with each level.
function skipIntervalFor(level) {
  if (level === 1) return 4;
  if (level === 2) return 6;
  return 10;
}

function startPlayer() {
  return { ...PLAYER_START, direction: 'left', queuedDirection: null };
}

function startChasers() {
  return [
    { id: 'ember', ...HOUSE_EXIT, direction: 'left', mode: 'scatter' },
    { id: 'tide', x: HOUSE_CENTER.x - 1, y: HOUSE_CENTER.y, direction: null, mode: 'home' },
    { id: 'moss', ...HOUSE_CENTER, direction: null, mode: 'home' },
    { id: 'dusk', x: HOUSE_CENTER.x + 1, y: HOUSE_CENTER.y, direction: null, mode: 'home' },
  ];
}

function startRound() {
  return { pauseTicks: 0, frightenedTicks: 0, roundTick: 0, eatChain: 0, player: startPlayer(), chasers: startChasers() };
}

function copyState(state) {
  return {
    ...state,
    player: { ...state.player },
    chasers: state.chasers.map((chaser) => ({ ...chaser })),
    pellets: [...state.pellets],
    events: [],
  };
}

export function createMazeGame() {
  return { status: 'ready', tick: 0, level: 1, lives: START_LIVES, score: 0, pellets: [...START_PELLETS], events: [], ...startRound() };
}

export function startMazeGame() {
  return { ...createMazeGame(), status: 'running' };
}

// Only remembers the direction; the player turns there on the first tick that the way is open.
export function queueDirection(state, direction) {
  if (!DIRECTIONS.includes(direction)) return { ok: false, reason: 'invalid-direction' };
  if (state.status !== 'running') return { ok: false, reason: 'not-running' };
  return { ok: true, state: { ...state, player: { ...state.player, queuedDirection: direction } } };
}

export function countPellets(pellets) {
  return pellets.reduce((count, row) => count + row.replaceAll(' ', '').length, 0);
}

function addEvent(next, event) {
  if (!next.events.includes(event)) next.events.push(event);
}

function movePlayer(player) {
  const { queuedDirection } = player;
  if (queuedDirection !== null && isOpen(step(player, queuedDirection))) {
    player.direction = queuedDirection;
    player.queuedDirection = null;
  } else if (player.direction === null || !isOpen(step(player, player.direction))) {
    return;
  }
  Object.assign(player, step(player, player.direction));
}

function frightenChasers(next) {
  next.frightenedTicks = frightenedTicksFor(next.level);
  next.eatChain = 0;
  for (const chaser of next.chasers.filter(isHunting)) {
    chaser.mode = 'frightened';
    chaser.direction = OPPOSITE[chaser.direction];
  }
}

function eatPellet(next) {
  const { x, y } = next.player;
  const pellet = next.pellets[y][x];
  if (pellet === ' ') return;
  next.pellets[y] = next.pellets[y].slice(0, x) + ' ' + next.pellets[y].slice(x + 1);
  if (pellet === '.') {
    next.score += PELLET_POINTS;
    addEvent(next, 'pellet');
  } else {
    next.score += POWER_POINTS;
    addEvent(next, 'power');
    frightenChasers(next);
  }
}

function eatChaser(next, chaser) {
  next.score += FIRST_CHASER_POINTS * 2 ** Math.min(next.eatChain, LAST_CHAIN_STEP);
  next.eatChain += 1;
  chaser.mode = 'eaten';
  addEvent(next, 'chaser-eaten');
}

function resetRound(next) {
  Object.assign(next, startRound(), { pauseTicks: PAUSE_TICKS });
}

function loseLife(next) {
  next.lives -= 1;
  addEvent(next, 'life-lost');
  if (next.lives > 0) {
    resetRound(next);
    return;
  }
  next.status = 'over';
  addEvent(next, 'game-over');
}

// Answers true when the player lost a life, which ends the tick.
function resolveCollisions(next) {
  for (const chaser of next.chasers) {
    if (!sameCell(chaser, next.player)) continue;
    if (chaser.mode === 'frightened') {
      eatChaser(next, chaser);
    } else if (isHunting(chaser)) {
      loseLife(next);
      return true;
    }
  }
  return false;
}

function legalTurns(chaser) {
  const open = DIRECTIONS.filter((direction) => isOpen(step(chaser, direction)));
  const forward = open.filter((direction) => direction !== OPPOSITE[chaser.direction]);
  return forward.length > 0 ? forward : open;
}

function squaredDistance(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

// Ties go to the earlier of up, left, down, right.
function turnToward(chaser, target) {
  let best = null;
  for (const direction of legalTurns(chaser)) {
    const distance = squaredDistance(step(chaser, direction), target);
    if (best === null || distance < best.distance) best = { direction, distance };
  }
  return best?.direction ?? null;
}

function randomTurn(chaser, random) {
  const turns = legalTurns(chaser);
  return turns.length === 0 ? null : turns[Math.floor(random() * turns.length)];
}

function aheadOf(player, cells) {
  const delta = DELTAS[player.direction] ?? { x: 0, y: 0 };
  return { x: player.x + delta.x * cells, y: player.y + delta.y * cells };
}

function huntTarget(chaser, player) {
  if (chaser.mode === 'scatter') return SCATTER_CORNERS[chaser.id];
  if (chaser.id === 'tide') return aheadOf(player, TIDE_LEAD_CELLS);
  if (chaser.id === 'moss' && squaredDistance(chaser, player) <= MOSS_SHY_DISTANCE ** 2) return SCATTER_CORNERS.moss;
  return player;
}

function huntTurn(next, chaser, random) {
  return chaser.id === 'dusk' ? randomTurn(chaser, random) : turnToward(chaser, huntTarget(chaser, next.player));
}

// Out of the house: sideways to the door column, then up through the door.
function leaveHouseTurn(chaser) {
  if (chaser.x < HOUSE_CENTER.x) return 'right';
  if (chaser.x > HOUSE_CENTER.x) return 'left';
  return 'up';
}

// Back home: along open cells to the cell above the door, then straight down through the door.
function goHomeTurn(chaser) {
  return sameCell(chaser, HOUSE_EXIT) || isDoor(chaser) ? 'down' : turnToward(chaser, HOUSE_EXIT);
}

function movesThisTick(next, chaser) {
  if (chaser.mode === 'home') return next.roundTick >= RELEASE_TICKS[chaser.id];
  if (chaser.mode === 'eaten') return true;
  if (chaser.mode === 'frightened') return next.tick % 2 === 0;
  const skipInterval = skipIntervalFor(next.level);
  return next.tick % skipInterval !== skipInterval - 1;
}

function chooseTurn(next, chaser, random) {
  if (chaser.mode === 'home') return leaveHouseTurn(chaser);
  if (chaser.mode === 'eaten') return goHomeTurn(chaser);
  if (chaser.mode === 'frightened') return randomTurn(chaser, random);
  return huntTurn(next, chaser, random);
}

function settleArrival(next, chaser) {
  if (chaser.mode === 'home' && sameCell(chaser, HOUSE_EXIT)) chaser.mode = scheduledMode(next.roundTick);
  if (chaser.mode === 'eaten' && sameCell(chaser, HOUSE_CENTER)) chaser.mode = 'home';
}

function moveChaser(next, chaser, random) {
  if (!movesThisTick(next, chaser)) return;
  const direction = chooseTurn(next, chaser, random);
  if (direction === null) return;
  Object.assign(chaser, step(chaser, direction), { direction });
  settleArrival(next, chaser);
}

function followSchedule(next) {
  const mode = scheduledMode(next.roundTick);
  for (const chaser of next.chasers.filter(isHunting)) chaser.mode = mode;
}

function calmChasers(next) {
  const mode = scheduledMode(next.roundTick);
  for (const chaser of next.chasers.filter((each) => each.mode === 'frightened')) chaser.mode = mode;
}

// The round clock stands still while the chasers are frightened.
function advanceTimers(next) {
  if (next.frightenedTicks === 0) {
    next.roundTick += 1;
    followSchedule(next);
    return;
  }
  next.frightenedTicks -= 1;
  if (next.frightenedTicks === 0) calmChasers(next);
}

function clearLevel(next) {
  addEvent(next, 'level-cleared');
  next.level += 1;
  next.pellets = [...START_PELLETS];
  resetRound(next);
}

// A player and a chaser that swap cells meet in the first collision check, before the chaser moves.
function playTick(next, random) {
  movePlayer(next.player);
  eatPellet(next);
  if (resolveCollisions(next)) return;
  for (const chaser of next.chasers) moveChaser(next, chaser, random);
  if (resolveCollisions(next)) return;
  advanceTimers(next);
  if (countPellets(next.pellets) === 0) clearLevel(next);
}

// One step of a running game; random picks the turns of frightened chasers and of dusk.
export function tickMaze(state, { random }) {
  if (state.status !== 'running') return state;
  const next = copyState(state);
  next.tick += 1;
  if (next.pauseTicks > 0) {
    next.pauseTicks -= 1;
    return next;
  }
  playTick(next, random);
  return next;
}
