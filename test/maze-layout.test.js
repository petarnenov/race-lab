import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIRECTIONS,
  HOUSE_CENTER,
  HOUSE_DOOR,
  HOUSE_EXIT,
  isDoor,
  isOpen,
  MAZE_HEIGHT,
  MAZE_WALLS,
  MAZE_WIDTH,
  PLAYER_START,
  START_PELLETS,
  step,
} from '../src/maze/maze-layout.js';
import { toLayoutFrame } from '../src/maze/maze-wire.js';

function cellsWhere(rows, symbols) {
  const cells = [];
  rows.forEach((row, y) => [...row].forEach((symbol, x) => symbols.includes(symbol) && cells.push({ x, y })));
  return cells;
}

function key({ x, y }) {
  return `${x},${y}`;
}

function reachableFrom(start) {
  const seen = new Set([key(start)]);
  const queue = [start];
  while (queue.length > 0) {
    const cell = queue.shift();
    for (const next of DIRECTIONS.map((direction) => step(cell, direction)).filter(isOpen)) {
      if (!seen.has(key(next))) {
        seen.add(key(next));
        queue.push(next);
      }
    }
  }
  return seen;
}

test('the maze is 21 by 23 cells of walls, one door and open floor, and mirrors left to right', () => {
  assert.deepEqual([MAZE_WIDTH, MAZE_HEIGHT], [21, 23]);
  assert.equal(MAZE_WALLS.length, MAZE_HEIGHT);
  for (const row of MAZE_WALLS) {
    assert.match(row, /^[# =]{21}$/);
    assert.equal(row, [...row].reverse().join(''));
  }
  assert.equal(cellsWhere(MAZE_WALLS, '=').length, 1);
  assert.equal(isDoor(HOUSE_DOOR), true);
  assert.deepEqual([HOUSE_EXIT, HOUSE_CENTER], [{ x: 10, y: 7 }, { x: 10, y: 9 }]);
});

test('every pellet can be reached from the player start and none lies on a wall or in the house', () => {
  const reachable = reachableFrom(PLAYER_START);
  const pellets = cellsWhere(START_PELLETS, '.o');
  assert.ok(pellets.length > 150);
  assert.ok(pellets.every((cell) => reachable.has(key(cell))));
  assert.equal(reachable.has(key(HOUSE_CENTER)), false);
  assert.equal(START_PELLETS[PLAYER_START.y][PLAYER_START.x], ' ');
});

test('four power pellets lie near the corners', () => {
  const power = cellsWhere(START_PELLETS, 'o');
  assert.equal(power.length, 4);
  assert.ok(power.every(({ x, y }) => Math.min(x, MAZE_WIDTH - 1 - x) <= 2 && Math.min(y, MAZE_HEIGHT - 1 - y) <= 2));
});

test('outside the house no open cell is a dead end, so a chaser never has to turn back', () => {
  const deadEnds = cellsWhere(MAZE_WALLS, ' ')
    .filter((cell) => cell.y !== HOUSE_CENTER.y || Math.abs(cell.x - HOUSE_CENTER.x) > 2)
    .filter((cell) => DIRECTIONS.filter((direction) => isOpen(step(cell, direction))).length < 2);
  assert.deepEqual(deadEnds, []);
});

test('the tunnel row joins its two ends and walls stay closed beyond the edges', () => {
  const tunnelRows = MAZE_WALLS.flatMap((row, y) => (row[0] === ' ' ? [y] : []));
  assert.deepEqual(tunnelRows, [9]);
  assert.deepEqual(step({ x: 0, y: 9 }, 'left'), { x: 20, y: 9 });
  assert.deepEqual(step({ x: 20, y: 9 }, 'right'), { x: 0, y: 9 });
  assert.equal(isOpen({ x: 1, y: -1 }), false);
  assert.equal(isOpen(HOUSE_DOOR), false);
});

test('the layout frame carries the size, the tick and the walls', () => {
  assert.deepEqual(toLayoutFrame(200), { width: 21, height: 23, tickMs: 200, walls: [...MAZE_WALLS] });
});
