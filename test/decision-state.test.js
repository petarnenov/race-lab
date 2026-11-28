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

test('the state holds grid, coordinate text, snake length, snake parts, direction, mouse, score, mouse offset and moves', () => {
  const state = buildDecisionState(
    snakeFrame({ segments: CENTRE_SNAKE, direction: 'right', score: 7 }),
    mouseFrame({ x: 2, y: 5 }),
  );

  assert.deepEqual(state, {
    grid: { width: GRID_SIZE, height: GRID_SIZE },
    coordinates: `x grows to the right, y grows downwards; x and y run from 0 to ${GRID_SIZE - 1}`,
    snakeLength: 3,
    snakeParts: ['10,10 0,0', '9,10 -1,0', '8,10 -2,0'],
    direction: 'right',
    mouse: { x: 2, y: 5 },
    score: 7,
    mouseFromHead: { dx: -8, dy: -5, text: 'from the head, the mouse is 5 cells up and 8 cells left' },
    poison: null,
    poisonFromHead: null,
    moves: {
      up: { result: 'free', distanceToMouse: 12, closer: true, reachableCells: 398 },
      down: { result: 'free', distanceToMouse: 14, closer: false, reachableCells: 398 },
      left: { result: 'reverse', distanceToMouse: null, closer: false, reachableCells: null },
      right: { result: 'free', distanceToMouse: 14, closer: false, reachableCells: 398 },
    },
  });
});

test('the state is a copy that shares nothing with the frames and carries no extra fields', () => {
  const snake = snakeFrame({ segments: CENTRE_SNAKE.map((cell) => ({ ...cell, extra: 1 })) });
  const mouse = { ...mouseFrame(), extra: 2 };

  const state = buildDecisionState(snake, mouse);
  state.mouse.x = 99;

  assert.equal(snake.segments[0].x, 10);
  assert.equal(mouse.x, 3);
  assert.deepEqual(Object.keys(state).sort(), [
    'coordinates', 'direction', 'grid', 'mouse', 'mouseFromHead', 'moves', 'poison', 'poisonFromHead', 'score',
    'snakeLength', 'snakeParts',
  ]);
  assert.deepEqual(buildDecisionState(snake, mouse).snakeParts, ['10,10 0,0', '9,10 -1,0', '8,10 -2,0']);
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

  assert.deepEqual(state.moves.right, {
    result: 'free',
    distanceToMouse: 0,
    closer: true,
    reachableCells: 397,
  });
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

function towardMouse({ result, distanceToMouse, closer }) {
  return { result, distanceToMouse, closer };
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

  for (const name of ['up', 'down', 'right']) {
    assert.deepEqual(towardMouse(moves[name]), { result: 'free', distanceToMouse: 7, closer: false });
  }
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
    reachableCells: null,
  });
  assert.deepEqual(stateWithMouse({ x: 5, y: 9 }, curled).moves.down, {
    result: 'body',
    distanceToMouse: null,
    closer: false,
    reachableCells: null,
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

// A9: every snake part and the look-ahead for areas closed by the body

const CELL_COUNT = GRID_SIZE * GRID_SIZE;

function cellsOf(points) {
  return points.map(([x, y]) => ({ x, y }));
}

function oracleReachableCells(start, blockedCells) {
  const blocked = new Set(blockedCells.map(({ x, y }) => `${x},${y}`));
  const reached = new Set([`${start.x},${start.y}`]);
  const pending = [start];
  while (pending.length > 0) {
    const { x, y } = pending.shift();
    for (const [nx, ny] of [[x, y - 1], [x, y + 1], [x - 1, y], [x + 1, y]]) {
      const key = `${nx},${ny}`;
      const inside = nx >= 0 && ny >= 0 && nx < GRID_SIZE && ny < GRID_SIZE;
      if (inside && !blocked.has(key) && !reached.has(key)) {
        reached.add(key);
        pending.push({ x: nx, y: ny });
      }
    }
  }
  return reached.size;
}

const STEP = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function oracleMoves(segments, mouse) {
  const head = segments[0];
  const distance = (a) => Math.abs(a.x - mouse.x) + Math.abs(a.y - mouse.y);
  const moves = {};
  for (const [name, [dx, dy]] of Object.entries(STEP)) {
    const next = { x: head.x + dx, y: head.y + dy };
    const onBody = segments.slice(0, -1).some(({ x, y }) => x === next.x && y === next.y);
    const inside = next.x >= 0 && next.y >= 0 && next.x < GRID_SIZE && next.y < GRID_SIZE;
    if (next.x === segments[1].x && next.y === segments[1].y) moves[name] = { result: 'reverse', reachableCells: null };
    else if (!inside) moves[name] = { result: 'wall', reachableCells: null };
    else if (onBody) moves[name] = { result: 'body', reachableCells: null };
    else {
      const eats = distance(next) === 0;
      const reachableCells = oracleReachableCells(next, eats ? segments : segments.slice(0, -1));
      moves[name] = { result: 'free', reachableCells, closer: distance(next) < distance(head) };
    }
  }
  const free = Object.keys(moves).filter((name) => moves[name].result === 'free');
  const enclosed = free.filter((name) => moves[name].reachableCells < segments.length);
  let spared = null;
  if (enclosed.length > 0 && enclosed.length === free.length) {
    spared = enclosed.reduce((best, name) => (moves[name].reachableCells > moves[best].reachableCells ? name : best));
  }
  for (const name of enclosed) if (name !== spared) moves[name] = { ...moves[name], result: 'trap', closer: false };
  return Object.fromEntries(
    Object.entries(moves).map(([name, { result, reachableCells, closer = false }]) => [name, { result, reachableCells, closer }]),
  );
}

// The head at (0,2) is boxed in by the wall and a hook of the body: moving up enters a pocket of four
// cells while the snake is ten parts long; moving down keeps the rest of the grid open.
const POCKET_SNAKE = cellsOf([
  [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0],
]);

test('snakeParts lists every part head first and tail last with the absolute cell and the offset from the head', () => {
  const state = stateWithMouse({ x: 15, y: 15 }, POCKET_SNAKE);

  assert.equal(state.snakeLength, 10);
  assert.deepEqual(state.snakeParts, [
    '0,2 0,0', '1,2 1,0', '2,2 2,0', '2,1 2,-1', '2,0 2,-2',
    '3,0 3,-2', '4,0 4,-2', '5,0 5,-2', '6,0 6,-2', '7,0 7,-2',
  ]);
});

test('a free move into a pocket smaller than the snake is a trap that is never closer, while an open move exists', () => {
  const { moves } = stateWithMouse({ x: 0, y: 0 }, POCKET_SNAKE);

  assert.deepEqual(moves.up, { result: 'trap', distanceToMouse: 1, closer: false, reachableCells: 4 });
  assert.equal(moves.down.result, 'free');
  assert.equal(moves.down.reachableCells, CELL_COUNT - 9 - 4);
});

test('when every free move is enclosed only the one with the most reachable cells stays free', () => {
  // Head (3,1), 15 parts: down enters a dead end of one cell, left a pocket of five cells that the tail
  // at (0,0) leaves on the same tick. Down comes first in the direction order, so keeping left proves
  // that the size decides, not the order.
  const snake = cellsOf([
    [3, 1], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [3, 4], [3, 3], [2, 3], [2, 2], [1, 2], [0, 2], [0, 1], [0, 0],
  ]);

  const { moves } = stateWithMouse({ x: 19, y: 19 }, snake);

  assert.deepEqual(moves.down, { result: 'trap', distanceToMouse: 33, closer: false, reachableCells: 1 });
  assert.deepEqual(moves.left, { result: 'free', distanceToMouse: 35, closer: false, reachableCells: 5 });
  assert.equal(moves.up.result, 'reverse');
  assert.equal(moves.right.result, 'body');
});

test('a pocket closed by the wall and the body counts only its own cells', () => {
  const corner = cellsOf([[0, 1], [1, 1], [1, 0], [2, 0]]);
  const column = cellsOf([[0, 2], [1, 2], [1, 1], [1, 0], [2, 0]]);

  assert.equal(stateWithMouse({ x: 15, y: 15 }, corner).moves.up.reachableCells, 1);
  assert.equal(stateWithMouse({ x: 15, y: 15 }, column).moves.up.reachableCells, 2);
  assert.equal(stateWithMouse({ x: 15, y: 15 }, column).moves.up.result, 'trap');
});

test('the tail does not block the look-ahead because it moves away on the same tick', () => {
  // The tail at (0,0) closes the pocket only if it stayed.
  const curl = cellsOf([[0, 2], [1, 2], [1, 1], [1, 0], [0, 0]]);

  assert.equal(stateWithMouse({ x: 15, y: 15 }, curl).moves.up.reachableCells, 2);
});

test('a move that eats the mouse keeps the tail in place, so the tail cell blocks that look-ahead', () => {
  // The mouse sits at (0,1) in a dead end whose only other exit is the tail cell (0,0).
  const curl = cellsOf([[0, 2], [1, 2], [1, 1], [1, 0], [0, 0]]);

  const eating = stateWithMouse({ x: 0, y: 1 }, curl).moves.up;
  const notEating = stateWithMouse({ x: 15, y: 15 }, curl).moves.up;

  assert.deepEqual(eating, { result: 'trap', distanceToMouse: 0, closer: false, reachableCells: 1 });
  assert.equal(notEating.reachableCells, 2);
});

function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// A self-avoiding walk from the head kept inside a small random box curls around the head, so the
// head often has a pocket of the body beside it.
function randomSnake(random, length) {
  const size = 4 + Math.floor(random() * 9);
  const left = Math.floor(random() * (GRID_SIZE - size + 1));
  const top = Math.floor(random() * (GRID_SIZE - size + 1));
  const inBox = ({ x, y }) => x >= left && y >= top && x < left + size && y < top + size;
  const start = { x: left + Math.floor(random() * size), y: top + Math.floor(random() * size) };
  const segments = [start];
  const taken = new Set([`${start.x},${start.y}`]);
  while (segments.length < length) {
    const tail = segments[segments.length - 1];
    const options = Object.values(STEP)
      .map(([dx, dy]) => ({ x: tail.x + dx, y: tail.y + dy }))
      .filter((cell) => inBox(cell) && !taken.has(`${cell.x},${cell.y}`));
    if (options.length === 0) return segments;
    const next = options[Math.floor(random() * options.length)];
    segments.push(next);
    taken.add(`${next.x},${next.y}`);
  }
  return segments;
}

function freeCellNextToHead(random, segments) {
  const taken = new Set(segments.map(({ x, y }) => `${x},${y}`));
  const options = Object.values(STEP)
    .map(([dx, dy]) => ({ x: segments[0].x + dx, y: segments[0].y + dy }))
    .filter(({ x, y }) => x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !taken.has(`${x},${y}`));
  return options.length === 0 ? null : options[Math.floor(random() * options.length)];
}

test('result, closer and reachableCells equal an independent oracle on generated long snakes, eating moves included', () => {
  const random = seededRandom(9);
  let checked = 0;
  let trapsSeen = 0;
  let eatingSeen = 0;
  for (let index = 0; index < 1000; index += 1) {
    const segments = randomSnake(random, 3 + Math.floor(random() * 120));
    if (segments.length < 2) continue;
    const besideHead = freeCellNextToHead(random, segments);
    const mouse = index % 2 === 0 && besideHead ? besideHead : { x: 19 - segments[0].x, y: 19 - segments[0].y };
    if (segments.some(({ x, y }) => x === mouse.x && y === mouse.y)) continue;
    const { moves } = stateWithMouse(mouse, segments);
    const shown = Object.fromEntries(
      Object.entries(moves).map(([name, { result, reachableCells, closer }]) => [name, { result, reachableCells, closer }]),
    );

    assert.deepEqual(shown, oracleMoves(segments, mouse));
    const values = Object.values(moves);
    checked += 1;
    trapsSeen += values.filter((move) => move.result === 'trap').length;
    eatingSeen += values.filter((move) => move.distanceToMouse === 0).length;
  }

  assert.ok(checked > 500, `checked ${checked}`);
  assert.ok(trapsSeen > 20, `traps ${trapsSeen}`);
  assert.ok(eatingSeen > 50, `eating ${eatingSeen}`);
});

// B8: the poisonous mouse

function stateWithPoison(poison, segments = CENTRE_SNAKE, mouse = { x: 3, y: 4 }) {
  return buildDecisionState(snakeFrame({ segments }), { ...mouseFrame(mouse), poison });
}

const POISON_ABSENT_OR_NULL_CASES = [
  ['absent', mouseFrame()],
  ['undefined', { ...mouseFrame(), poison: undefined }],
  ['null', { ...mouseFrame(), poison: null }],
];

for (const [name, mouse] of POISON_ABSENT_OR_NULL_CASES) {
  test(`B8: a poison that is ${name} gives poison null and poisonFromHead null`, () => {
    const state = buildDecisionState(snakeFrame({ segments: CENTRE_SNAKE }), mouse);

    assert.equal(state.poison, null);
    assert.equal(state.poisonFromHead, null);
  });
}

test('B8: a poison cell is copied into poison without extra fields and shares nothing with the frame', () => {
  const poison = { x: 14, y: 17, extra: 1 };

  const state = stateWithPoison(poison);
  state.poison.x = 99;

  assert.equal(poison.x, 14);
  assert.deepEqual(stateWithPoison(poison).poison, { x: 14, y: 17 });
});

test('B8: the state lists poison and poisonFromHead after mouseFromHead and before moves', () => {
  const keys = Object.keys(stateWithPoison({ x: 14, y: 17 }));

  assert.deepEqual(keys.slice(keys.indexOf('mouseFromHead')), ['mouseFromHead', 'poison', 'poisonFromHead', 'moves']);
});

const POISON_TEXT_CASES = [
  ['down and right', { x: 14, y: 17 }, 4, 7, 'from the head, the poisonous mouse is 7 cells down and 4 cells right'],
  ['up by one', { x: 10, y: 9 }, 0, -1, 'from the head, the poisonous mouse is 1 cell up'],
  ['left only', { x: 3, y: 10 }, -7, 0, 'from the head, the poisonous mouse is 7 cells left'],
  ['on the head', { x: 10, y: 10 }, 0, 0, 'the poisonous mouse is on the head'],
];

for (const [name, poison, dx, dy, text] of POISON_TEXT_CASES) {
  test(`B8: poisonFromHead gives the offset and the poisonous mouse wording: ${name}`, () => {
    const state = stateWithPoison(poison);

    assert.deepEqual(state.poison, poison);
    assert.deepEqual(state.poisonFromHead, { dx, dy, text });
  });
}

test('B8: the poison does not change mouse or mouseFromHead', () => {
  const state = stateWithPoison({ x: 14, y: 17 });

  assert.deepEqual(state.mouse, { x: 3, y: 4 });
  assert.deepEqual(state.mouseFromHead, {
    dx: -7,
    dy: -6,
    text: 'from the head, the mouse is 6 cells up and 7 cells left',
  });
});

const VERTICAL_SNAKE = cellsOf([[10, 10], [10, 11], [10, 12]]);
const POISON_MOVE_CASES = [
  ['up', { x: 10, y: 9 }, CENTRE_SNAKE],
  ['down', { x: 10, y: 11 }, CENTRE_SNAKE],
  ['right', { x: 11, y: 10 }, CENTRE_SNAKE],
  ['left', { x: 9, y: 10 }, VERTICAL_SNAKE],
];

for (const [direction, poison, segments] of POISON_MOVE_CASES) {
  test(`B8: a move into the poison cell is poison without distance, closer or reachable cells: ${direction}`, () => {
    const { moves } = stateWithPoison(poison, segments);

    assert.deepEqual(moves[direction], { result: 'poison', distanceToMouse: null, closer: false, reachableCells: null });
    const others = Object.entries(moves).filter(([name]) => name !== direction);
    assert.equal(others.some(([, move]) => move.result === 'poison'), false);
  });
}

test('B8: a reverse beats the poison on the cell behind the head', () => {
  assert.equal(stateWithPoison({ x: 9, y: 10 }).moves.left.result, 'reverse');
});

test('B8: the poison beats body when the poison sits on a body cell that would be hit', () => {
  const hook = cellsOf([[5, 5], [4, 5], [4, 4], [5, 4], [6, 4]]);

  assert.equal(stateWithPoison(null, hook).moves.up.result, 'body');
  assert.equal(stateWithPoison({ x: 5, y: 4 }, hook).moves.up.result, 'poison');
});

test('B8: the poison cell blocks the look-ahead so reachableCells of a free move drops by one', () => {
  const far = { x: 19, y: 19 };
  const open = stateWithPoison(null, CENTRE_SNAKE, far).moves.up.reachableCells;
  const withPoison = stateWithPoison({ x: 5, y: 5 }, CENTRE_SNAKE, far).moves.up;

  assert.equal(open, 398);
  assert.deepEqual(withPoison, { result: 'free', distanceToMouse: 19, closer: false, reachableCells: 397 });
});

// Head (0,3) with a 9-cell pocket above it (x 0-2, y 0-2) closed by the body; the snake is 9 parts long.
const POISON_POCKET_SNAKE = cellsOf([[0, 3], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [3, 0], [4, 0], [5, 0]]);

test('B8: a poison inside the pocket shrinks it below the snake length and makes the move a trap', () => {
  const far = { x: 19, y: 19 };

  const withoutPoison = stateWithPoison(null, POISON_POCKET_SNAKE, far).moves.up;
  const withPoison = stateWithPoison({ x: 2, y: 0 }, POISON_POCKET_SNAKE, far).moves.up;

  assert.equal(withoutPoison.result, 'free');
  assert.equal(withoutPoison.reachableCells, 9);
  assert.equal(withPoison.result, 'trap');
  assert.equal(withPoison.closer, false);
  assert.equal(withPoison.reachableCells, 8);
});

test('B8: a poison outside the pocket leaves the pocket move free', () => {
  const { moves } = stateWithPoison({ x: 10, y: 10 }, POISON_POCKET_SNAKE, { x: 19, y: 19 });

  assert.equal(moves.up.result, 'free');
  assert.equal(moves.up.reachableCells, 9);
});
