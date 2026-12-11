// What Jev sees of the maze before it picks a way: the next cell ahead where the player must choose and,
// for every way out of it, what lies along the corridor that way enters, up to the next junction.
import { DIRECTIONS, OPPOSITE, isOpen, step } from '../src/maze/maze-layout.js';
import { countPellets } from '../src/maze/maze-game.js';

export const CORRIDOR_LIMIT = 30;

export function openDirections(cell) {
  return DIRECTIONS.filter((direction) => isOpen(step(cell, direction)));
}

function forwardDirections(cell, heading) {
  return openDirections(cell).filter((direction) => direction !== OPPOSITE[heading]);
}

function isBlocked(player) {
  return player.direction === null || !isOpen(step(player, player.direction));
}

// The one way on where the player's way is blocked at a corner, or null anywhere else.
export function cornerTurn(player) {
  const ways = forwardDirections(player, player.direction);
  return isBlocked(player) && ways.length === 1 ? ways[0] : null;
}

// Jev chooses at a junction with more than one way on, and at a dead end where only the way back is open.
export function needsChoice(player) {
  const ways = forwardDirections(player, player.direction);
  return ways.length > 1 || (isBlocked(player) && ways.length === 0);
}

// The next cell where the player must choose, looking along its way and taking plain corners:
// { cell, heading, path } with heading the way the player arrives there and path the cells from the
// player's own to that cell, both included; null when none lies within CORRIDOR_LIMIT cells.
export function nextDecisionCell(player) {
  const here = { x: player.x, y: player.y };
  if (needsChoice(player)) return { cell: here, heading: player.direction, path: [here] };
  const path = [here];
  let heading = cornerTurn(player) ?? player.direction;
  while (path.length <= CORRIDOR_LIMIT) {
    const cell = step(path.at(-1), heading);
    path.push(cell);
    const ways = forwardDirections(cell, heading);
    if (ways.length !== 1) return { cell, heading, path };
    [heading] = ways;
  }
  return null;
}

// The ways out of a decision cell for a player arriving with heading; at a dead end only the way back.
export function exitsOf(cell, heading) {
  const ways = forwardDirections(cell, heading);
  return ways.length > 0 ? ways : openDirections(cell);
}

// The cells from start along direction, following the bends, up to and including the next junction.
export function walkCorridor(start, direction) {
  const cells = [];
  let cell = start;
  let heading = direction;
  let tunnel = false;
  while (cells.length < CORRIDOR_LIMIT) {
    const next = step(cell, heading);
    if (Math.abs(next.x - cell.x) > 1) tunnel = true;
    cells.push(next);
    cell = next;
    const ways = forwardDirections(cell, heading);
    if (ways.length !== 1) break;
    [heading] = ways;
  }
  return { cells, tunnel };
}

function countAlong(cells, pellets, symbol) {
  return cells.filter(({ x, y }) => pellets[y][x] === symbol).length;
}

function nearestChaserAlong(cells, chasers) {
  for (const [index, cell] of cells.entries()) {
    const chaser = chasers.find((each) => each.mode !== 'home' && each.x === cell.x && each.y === cell.y);
    if (chaser !== undefined) return { distance: index + 1, mode: chaser.mode };
  }
  return null;
}

function describeWay(mazeState, from, direction) {
  const { cells, tunnel } = walkCorridor(from, direction);
  return {
    length: cells.length,
    pellets: countAlong(cells, mazeState.pellets, '.'),
    powerPellets: countAlong(cells, mazeState.pellets, 'o'),
    nearestChaser: nearestChaserAlong(cells, mazeState.chasers),
    tunnel,
  };
}

// mazeState is the game state of the maze app and decisionCell what nextDecisionCell answered for its
// player. Answers the state for Jev and the directions it may choose at the decision cell.
export function buildMazeDecision(mazeState, decisionCell) {
  const { player } = mazeState;
  const { cell, heading, path } = decisionCell;
  const directions = exitsOf(cell, heading);
  const state = {
    score: mazeState.score,
    lives: mazeState.lives,
    level: mazeState.level,
    pelletsLeft: countPellets(mazeState.pellets),
    frightenedTicks: mazeState.frightenedTicks,
    player: { x: player.x, y: player.y, direction: player.direction },
    decisionCell: { x: cell.x, y: cell.y, cellsAway: path.length - 1 },
    options: Object.fromEntries(directions.map((direction) => [direction, describeWay(mazeState, cell, direction)])),
  };
  return { state, directions };
}
