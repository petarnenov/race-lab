import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildDecisionState } from '../agent/decision-state.js';
import { GRID_SIZE } from '../src/game.js';

const LAST = GRID_SIZE - 1;

function snakeFrame({ segments, direction = 'right', score = 0, tick = 4 }) {
  return { tick, status: 'running', score, direction, segments };
}

function mouseFrame({ x = 3, y = 4, tick = 4 } = {}) {
  return { tick, x, y };
}

function movesOf(segments, direction = 'right') {
  const { moves } = buildDecisionState(snakeFrame({ segments, direction }), mouseFrame());
  return Object.fromEntries(Object.entries(moves).map(([name, move]) => [name, move.result]));
}

const CENTRE_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

test('the state holds grid, coordinate text, snake head first, direction, mouse, score, head, mouse offset and moves', () => {
  const state = buildDecisionState(
    snakeFrame({ segments: CENTRE_SNAKE, direction: 'right', score: 7 }),
    mouseFrame({ x: 2, y: 5 }),
  );

  assert.deepEqual(state, {
    grid: { width: GRID_SIZE, height: GRID_SIZE },
    coordinates: `x grows to the right, y grows downwards; x and y run from 0 to ${GRID_SIZE - 1}`,
    snake: CENTRE_SNAKE,
    direction: 'right',
    mouse: { x: 2, y: 5 },
    score: 7,
    head: { x: 10, y: 10 },
    mouseFromHead: { dx: -8, dy: -5, text: 'from the head, the mouse is 5 cells up and 8 cells left' },
    moves: {
      up: { result: 'free', distanceToMouse: 12, closer: true },
      down: { result: 'free', distanceToMouse: 14, closer: false },
      left: { result: 'reverse', distanceToMouse: null, closer: false },
      right: { result: 'free', distanceToMouse: 14, closer: false },
    },
  });
});

test('the state is a copy that shares nothing with the frames and carries no extra fields', () => {
  const snake = snakeFrame({ segments: CENTRE_SNAKE.map((cell) => ({ ...cell, extra: 1 })) });
  const mouse = { ...mouseFrame(), extra: 2 };

  const state = buildDecisionState(snake, mouse);
  state.snake[0].x = 99;
  state.mouse.x = 99;
  state.head.x = 99;

  assert.equal(snake.segments[0].x, 10);
  assert.equal(mouse.x, 3);
  assert.deepEqual(Object.keys(state).sort(), [
    'coordinates', 'direction', 'grid', 'head', 'mouse', 'mouseFromHead', 'moves', 'score', 'snake',
  ]);
  assert.deepEqual(Object.keys(buildDecisionState(snake, mouse).snake[0]).sort(), ['x', 'y']);
  assert.deepEqual(Object.keys(buildDecisionState(snake, mouse).mouse).sort(), ['x', 'y']);
});

test('the four moves are listed under up, down, left and right', () => {
  assert.deepEqual(Object.keys(movesOf(CENTRE_SNAKE)).sort(), ['down', 'left', 'right', 'up']);
});

const WALL_CASES = [
  ['up at the top edge', { x: 5, y: 0 }, { x: 5, y: 1 }, 'up'],
  ['down at the bottom edge', { x: 5, y: LAST }, { x: 5, y: LAST - 1 }, 'down'],
  ['left at the left edge', { x: 0, y: 5 }, { x: 1, y: 5 }, 'left'],
  ['right at the right edge', { x: LAST, y: 5 }, { x: LAST - 1, y: 5 }, 'right'],
];

for (const [name, head, neck, direction] of WALL_CASES) {
  test(`a move that leaves the grid is a wall: ${name}`, () => {
    const moves = movesOf([head, neck, { x: neck.x + (neck.x - head.x), y: neck.y + (neck.y - head.y) }], direction);

    assert.equal(moves[direction], 'wall');
  });
}

test('the cells just inside every edge are free to enter', () => {
  const nearCorner = movesOf([
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
  ]);
  const farCorner = movesOf([
    { x: LAST - 1, y: LAST - 1 },
    { x: LAST - 2, y: LAST - 1 },
    { x: LAST - 3, y: LAST - 1 },
  ]);

  assert.equal(nearCorner.up, 'free');
  assert.equal(nearCorner.left, 'free');
  assert.equal(farCorner.down, 'free');
  assert.equal(farCorner.right, 'free');
});

test('a corner reports a wall for both outward moves', () => {
  const moves = movesOf([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ]);

  assert.deepEqual(moves, { up: 'wall', down: 'free', left: 'wall', right: 'reverse' });
});

test('a move onto a body segment other than the tail is body', () => {
  const curled = [
    { x: 5, y: 5 },
    { x: 6, y: 5 },
    { x: 6, y: 6 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
    { x: 4, y: 4 },
  ];

  const moves = movesOf(curled, 'left');

  assert.deepEqual(moves, { up: 'free', down: 'body', left: 'body', right: 'reverse' });
});

test('the tail cell is free because the tail moves away on the same tick', () => {
  const loop = [
    { x: 5, y: 5 },
    { x: 6, y: 5 },
    { x: 6, y: 6 },
    { x: 5, y: 6 },
  ];

  assert.equal(movesOf(loop, 'left').down, 'free');
});

test('a move onto the segment right behind the head is reverse, never body', () => {
  const moves = movesOf(
    [
      { x: 5, y: 5 },
      { x: 5, y: 4 },
      { x: 5, y: 3 },
    ],
    'down',
  );

  assert.equal(moves.up, 'reverse');
});

test('a reverse takes precedence over a wall', () => {
  const moves = movesOf(
    [
      { x: 0, y: 5 },
      { x: -1, y: 5 },
      { x: -2, y: 5 },
    ],
    'right',
  );

  assert.equal(moves.left, 'reverse');
});

test('a cell inside the grid on the body is body while a cell outside the grid is wall', () => {
  const moves = movesOf([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ]);

  assert.equal(moves.right, 'body');
  assert.equal(moves.up, 'wall');
});

test('the mouse cell is free and the mouse position is copied as streamed', () => {
  const state = buildDecisionState(
    snakeFrame({ segments: CENTRE_SNAKE }),
    mouseFrame({ x: 11, y: 10 }),
  );

  assert.deepEqual(state.moves.right, { result: 'free', distanceToMouse: 0, closer: true });
  assert.deepEqual(state.mouse, { x: 11, y: 10 });
});

test('the current direction does not change which outcomes are listed, only the segments do', () => {
  const asRight = movesOf(CENTRE_SNAKE, 'right');
  const asUp = movesOf(CENTRE_SNAKE, 'up');

  assert.deepEqual(asRight, asUp);
});

test('the same input gives the same state', () => {
  const snake = snakeFrame({ segments: CENTRE_SNAKE });

  assert.deepEqual(buildDecisionState(snake, mouseFrame()), buildDecisionState(snake, mouseFrame()));
});

// A6: the mouse relative to the head and per move

function stateWithMouse(mouse, segments = CENTRE_SNAKE) {
  return buildDecisionState(snakeFrame({ segments }), mouseFrame(mouse));
}

const OFFSET_TEXT_CASES = [
  ['down and right', { x: 14, y: 17 }, 4, 7, 'from the head, the mouse is 7 cells down and 4 cells right'],
  ['straight up by one', { x: 10, y: 9 }, 0, -1, 'from the head, the mouse is 1 cell up'],
  ['left only', { x: 3, y: 10 }, -7, 0, 'from the head, the mouse is 7 cells left'],
  ['up and right by one', { x: 11, y: 9 }, 1, -1, 'from the head, the mouse is 1 cell up and 1 cell right'],
];

for (const [name, mouse, dx, dy, text] of OFFSET_TEXT_CASES) {
  test(`mouseFromHead gives the column and row offset from the head and a plain text: ${name}`, () => {
    assert.deepEqual(stateWithMouse(mouse).mouseFromHead, { dx, dy, text });
  });
}

test('mouseFromHead says the mouse is on the head when both offsets are zero', () => {
  assert.deepEqual(stateWithMouse({ x: 10, y: 10 }).mouseFromHead, {
    dx: 0,
    dy: 0,
    text: 'the mouse is on the head',
  });
});

test('the move toward a mouse straight behind the tail is not closer for any free move but the side moves keep the distance known', () => {
  const { moves } = stateWithMouse({ x: 4, y: 10 });

  assert.deepEqual(moves.up, { result: 'free', distanceToMouse: 7, closer: false });
  assert.deepEqual(moves.down, { result: 'free', distanceToMouse: 7, closer: false });
  assert.deepEqual(moves.right, { result: 'free', distanceToMouse: 7, closer: false });
});

test('a wall or body move has no distance and is never closer, even when it points at the mouse', () => {
  const corner = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ];
  const curled = [
    { x: 5, y: 5 },
    { x: 6, y: 5 },
    { x: 6, y: 6 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
    { x: 4, y: 4 },
  ];

  assert.deepEqual(stateWithMouse({ x: 0, y: 5 }, corner).moves.left, {
    result: 'wall',
    distanceToMouse: null,
    closer: false,
  });
  assert.deepEqual(stateWithMouse({ x: 5, y: 9 }, curled).moves.down, {
    result: 'body',
    distanceToMouse: null,
    closer: false,
  });
});

test('closer marks exactly the free moves that reduce the distance to the mouse', () => {
  const { moves } = stateWithMouse({ x: 15, y: 17 });

  assert.deepEqual(
    Object.entries(moves).filter(([, move]) => move.closer).map(([name]) => name).sort(),
    ['down', 'right'],
  );
  assert.equal(moves.down.distanceToMouse, 11);
  assert.equal(moves.right.distanceToMouse, 11);
});
