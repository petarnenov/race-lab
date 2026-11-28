import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  GRID_SIZE,
  DIRECTIONS,
  createGame,
  startGame,
  tick,
  changeDirection,
  restartGame,
} from '../src/game.js';

const CONTRACT_KEYS = ['direction', 'mouse', 'score', 'snake', 'status', 'tick'];
const NEAR_ONE = 0.999999;

function fixedRandom(value) {
  const random = () => {
    random.calls += 1;
    return value;
  };
  random.calls = 0;
  return random;
}

function scriptedRandom(values) {
  const random = () => {
    const value = values[random.calls];
    random.calls += 1;
    return value;
  };
  random.calls = 0;
  return random;
}

function stateWith(overrides) {
  return {
    status: 'running',
    tick: 0,
    score: 0,
    direction: 'right',
    snake: [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ],
    mouse: { x: 0, y: 0 },
    ...overrides,
  };
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function isOnSnake(snake, cell) {
  return snake.some((segment) => segment.x === cell.x && segment.y === cell.y);
}

// Per direction: a length-3 snake with its head at (10, 10) heading that way.
const STRAIGHT_SNAKES = {
  up: [{ x: 10, y: 10 }, { x: 10, y: 11 }, { x: 10, y: 12 }],
  down: [{ x: 10, y: 10 }, { x: 10, y: 9 }, { x: 10, y: 8 }],
  left: [{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }],
  right: [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }],
};
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

test('createGame returns a ready game with a length-3 snake inside the grid and a mouse on a free cell', () => {
  for (const value of [0, 0.5, NEAR_ONE]) {
    const game = createGame({ random: fixedRandom(value) });

    assert.equal(game.status, 'ready');
    assert.equal(game.score, 0);
    assert.equal(game.tick, 0);
    assert.equal(game.direction, 'right');
    assert.deepEqual(game.snake, [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ]);
    for (const { x, y } of game.snake) {
      assert.ok(x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE);
    }
    assert.ok(game.mouse.x >= 0 && game.mouse.x < GRID_SIZE);
    assert.ok(game.mouse.y >= 0 && game.mouse.y < GRID_SIZE);
    assert.equal(isOnSnake(game.snake, game.mouse), false);
  }
  assert.equal(GRID_SIZE, 20);
  assert.deepEqual(createGame({ random: fixedRandom(0) }).mouse, { x: 0, y: 0 });
  assert.deepEqual(createGame({ random: fixedRandom(NEAR_ONE) }).mouse, { x: 19, y: 19 });
});

test('tick moves the head one cell in each direction and keeps the length', () => {
  const expectedHead = {
    up: { x: 10, y: 9 },
    down: { x: 10, y: 11 },
    left: { x: 9, y: 10 },
    right: { x: 11, y: 10 },
  };
  for (const direction of DIRECTIONS) {
    const snake = STRAIGHT_SNAKES[direction];
    const state = stateWith({ direction, snake, tick: 4 });
    const random = fixedRandom(0);

    const next = tick(state, { random });

    assert.equal(next.status, 'running');
    assert.equal(next.tick, 5);
    assert.equal(next.score, 0);
    assert.equal(next.snake.length, 3);
    assert.deepEqual(next.snake[0], expectedHead[direction]);
    assert.deepEqual(next.snake.slice(1), snake.slice(0, 2));
    assert.deepEqual(next.mouse, { x: 0, y: 0 });
    assert.equal(random.calls, 0);
  }
});

test('startGame turns a ready game into a running game without moving the snake', () => {
  const ready = createGame({ random: fixedRandom(0) });

  const started = startGame(ready);

  assert.equal(started.status, 'running');
  assert.deepEqual(started, { ...ready, status: 'running' });
  assert.equal(ready.status, 'ready');
});

test('tick on a ready game changes nothing', () => {
  const ready = createGame({ random: fixedRandom(0) });
  const random = fixedRandom(0);

  const next = tick(ready, { random });

  assert.deepEqual(next, ready);
  assert.equal(next.status, 'ready');
  assert.equal(random.calls, 0);
});

test('startGame on a running or finished game changes nothing', () => {
  for (const status of ['running', 'over']) {
    const state = stateWith({ status, tick: 7, score: 2 });

    assert.deepEqual(startGame(state), state);
  }
});

test('eating the mouse grows the snake, adds a point and places a new mouse on a free cell', () => {
  const cases = [
    {
      name: 'open field, first free cell',
      state: stateWith({ mouse: { x: 11, y: 10 }, tick: 2, score: 5 }),
      value: 0,
      head: { x: 11, y: 10 },
      mouse: { x: 0, y: 0 },
    },
    {
      name: 'snake covers the first free cells, so the draw skips them',
      state: stateWith({
        snake: [{ x: 2, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }],
        mouse: { x: 3, y: 0 },
      }),
      value: 0,
      head: { x: 3, y: 0 },
      mouse: { x: 4, y: 0 },
    },
    {
      name: 'mouse on the wall cell, last free cell',
      state: stateWith({
        snake: [{ x: 18, y: 5 }, { x: 17, y: 5 }, { x: 16, y: 5 }],
        mouse: { x: 19, y: 5 },
      }),
      value: NEAR_ONE,
      head: { x: 19, y: 5 },
      mouse: { x: 19, y: 19 },
    },
  ];
  for (const { name, state, value, head, mouse } of cases) {
    const random = fixedRandom(value);

    const next = tick(state, { random });

    assert.equal(next.status, 'running', name);
    assert.equal(next.snake.length, state.snake.length + 1, name);
    assert.deepEqual(next.snake, [head, ...state.snake], name);
    assert.equal(next.score, state.score + 1, name);
    assert.equal(next.tick, state.tick + 1, name);
    assert.deepEqual(next.mouse, mouse, name);
    assert.equal(isOnSnake(next.snake, next.mouse), false, name);
    assert.equal(random.calls, 1, name);
  }
});

test('filling the whole grid ends the game and keeps the mouse on a cell', () => {
  const path = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let step = 0; step < GRID_SIZE; step += 1) {
      path.push({ x: y % 2 === 0 ? step : GRID_SIZE - 1 - step, y });
    }
  }
  const lastFreeCell = path[GRID_SIZE * GRID_SIZE - 1];
  const snake = path.slice(0, GRID_SIZE * GRID_SIZE - 1).reverse();
  const state = stateWith({ direction: 'left', snake, mouse: lastFreeCell });
  assert.equal(snake.length, 399);
  assert.deepEqual(snake[0], { x: 1, y: 19 });
  assert.deepEqual(lastFreeCell, { x: 0, y: 19 });

  const next = tick(state, { random: fixedRandom(0) });

  assert.equal(next.status, 'over');
  assert.equal(next.score, 1);
  assert.equal(next.snake.length, 400);
  assert.deepEqual(next.snake[0], lastFreeCell);
  assert.deepEqual(next.mouse, lastFreeCell);
  const distinctCells = new Set(next.snake.map(({ x, y }) => `${x},${y}`));
  assert.equal(distinctCells.size, 400);
});

test('hitting a wall ends the game', () => {
  const cases = [
    { direction: 'up', snake: [{ x: 5, y: 0 }, { x: 5, y: 1 }, { x: 5, y: 2 }] },
    { direction: 'down', snake: [{ x: 5, y: 19 }, { x: 5, y: 18 }, { x: 5, y: 17 }] },
    { direction: 'left', snake: [{ x: 0, y: 5 }, { x: 1, y: 5 }, { x: 2, y: 5 }] },
    { direction: 'right', snake: [{ x: 19, y: 5 }, { x: 18, y: 5 }, { x: 17, y: 5 }] },
  ];
  for (const { direction, snake } of cases) {
    const state = stateWith({ direction, snake, mouse: { x: 10, y: 10 }, tick: 4, score: 3 });
    const random = fixedRandom(0);

    const next = tick(state, { random });

    assert.equal(next.status, 'over', direction);
    assert.deepEqual(next.snake, snake, direction);
    assert.equal(next.score, 3, direction);
    assert.deepEqual(next.mouse, { x: 10, y: 10 }, direction);
    assert.equal(next.tick, 5, direction);
    assert.equal(random.calls, 0, direction);
  }
});

test('hitting the body ends the game', () => {
  const snake = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }, { x: 6, y: 4 }];
  const state = stateWith({ direction: 'right', snake, score: 2 });

  const next = tick(state, { random: fixedRandom(0) });

  assert.equal(next.status, 'over');
  assert.deepEqual(next.snake, snake);
  assert.equal(next.score, 2);
  assert.equal(next.tick, state.tick + 1);
  assert.deepEqual(next.mouse, { x: 0, y: 0 });
});

test('moving into the tail cell is allowed when the snake does not eat', () => {
  const snake = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
  const state = stateWith({ direction: 'right', snake });

  const next = tick(state, { random: fixedRandom(0) });

  assert.equal(next.status, 'running');
  assert.deepEqual(next.snake, [{ x: 6, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }]);
});

test('ticks after game over change nothing', () => {
  const wallHit = stateWith({ snake: [{ x: 19, y: 5 }, { x: 18, y: 5 }, { x: 17, y: 5 }] });
  const over = tick(wallHit, { random: fixedRandom(0) });
  const random = fixedRandom(0);

  const afterOne = tick(over, { random });
  const afterTwo = tick(afterOne, { random });

  assert.equal(over.status, 'over');
  assert.deepEqual(afterOne, over);
  assert.deepEqual(afterTwo, over);
  assert.equal(random.calls, 0);
});

test('a reversal onto the neck is ignored', () => {
  for (const direction of DIRECTIONS) {
    const state = stateWith({ direction, snake: STRAIGHT_SNAKES[direction] });

    const result = changeDirection(state, OPPOSITE[direction]);

    assert.equal(result.ok, true, direction);
    assert.equal(result.state.direction, direction, direction);
    assert.deepEqual(result.state, state, direction);
  }

  const turned = changeDirection(stateWith({}), 'up');
  const reversedAfterTurn = changeDirection(turned.state, 'left');
  assert.equal(reversedAfterTurn.ok, true);
  assert.equal(reversedAfterTurn.state.direction, 'up');
});

test('a valid direction change applies on the next tick, not immediately', () => {
  const state = stateWith({});

  const result = changeDirection(state, 'up');
  const next = tick(result.state, { random: fixedRandom(0) });

  assert.equal(result.ok, true);
  assert.equal(result.state.direction, 'up');
  assert.deepEqual(result.state.snake, state.snake);
  assert.equal(result.state.tick, state.tick);
  assert.equal(state.direction, 'right');
  assert.deepEqual(next.snake[0], { x: 10, y: 9 });
});

test('an unknown direction is rejected as invalid-direction and leaves the state unchanged', () => {
  const state = stateWith({});
  const snapshot = structuredClone(state);

  for (const direction of ['north', 'UP', '', undefined, null, 3]) {
    const result = changeDirection(state, direction);

    assert.equal(result.ok, false);
    assert.equal(result.reason, 'invalid-direction');
    assert.deepEqual(result.state, snapshot);
  }
  assert.deepEqual(state, snapshot);
});

test('a direction change on a finished game is rejected as not-running and leaves the state unchanged', () => {
  const over = stateWith({ status: 'over', tick: 9 });

  const result = changeDirection(over, 'up');

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not-running');
  assert.deepEqual(result.state, over);
  assert.equal(result.state.direction, 'right');
});

test('a direction change on a ready game is rejected as not-running and leaves the state unchanged', () => {
  const ready = createGame({ random: fixedRandom(0) });

  const result = changeDirection(ready, 'up');

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'not-running');
  assert.deepEqual(result.state, ready);
  assert.equal(result.state.direction, 'right');
});

test('an unknown direction on a finished game is rejected as invalid-direction', () => {
  const over = stateWith({ status: 'over' });

  const result = changeDirection(over, 'north');

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'invalid-direction');
  assert.deepEqual(result.state, over);
});

test('the engine does not mutate its input and the same random sequence gives the same game', () => {
  const frozenStates = [
    deepFreeze(createGame({ random: fixedRandom(0) })),
    deepFreeze(stateWith({})),
    deepFreeze(stateWith({ mouse: { x: 11, y: 10 } })),
    deepFreeze(stateWith({ snake: [{ x: 19, y: 5 }, { x: 18, y: 5 }, { x: 17, y: 5 }] })),
    deepFreeze(stateWith({ status: 'over' })),
  ];
  for (const state of frozenStates) {
    const snapshot = structuredClone(state);

    startGame(state);
    tick(state, { random: fixedRandom(0.3) });
    changeDirection(state, 'up');
    changeDirection(state, 'north');

    assert.deepEqual(state, snapshot);
  }

  const play = (random) => {
    const created = createGame({ random });
    const running = { ...startGame(created), mouse: { x: 11, y: 10 } };
    return tick(tick(running, { random }), { random });
  };
  const sequence = [0.25, 0.75, 0.5];
  const first = play(scriptedRandom(sequence));
  const second = play(scriptedRandom(sequence));
  const other = play(scriptedRandom([0, 0, 0]));
  assert.deepEqual(first, second);
  assert.notDeepEqual(first.mouse, other.mouse);
});

test('createGame, tick and restartGame reject a missing random', () => {
  const running = stateWith({});
  const ready = stateWith({ status: 'ready' });
  const over = stateWith({ status: 'over' });

  assert.throws(() => createGame(), TypeError);
  assert.throws(() => createGame({}), TypeError);
  assert.throws(() => createGame({ random: 0.5 }), TypeError);
  assert.throws(() => restartGame(), TypeError);
  assert.throws(() => restartGame({}), TypeError);
  assert.throws(() => restartGame({ random: 'x' }), TypeError);
  for (const state of [running, ready, over]) {
    assert.throws(() => tick(state), TypeError);
    assert.throws(() => tick(state, {}), TypeError);
    assert.throws(() => tick(state, { random: null }), TypeError);
  }
});

test('placement rejects a random value outside [0, 1) with a RangeError', () => {
  const eating = stateWith({ mouse: { x: 11, y: 10 } });

  for (const value of [1, 1.5, -0.1, NaN, Infinity, -Infinity]) {
    assert.throws(() => createGame({ random: fixedRandom(value) }), RangeError);
    assert.throws(() => restartGame({ random: fixedRandom(value) }), RangeError);
    assert.throws(() => tick(eating, { random: fixedRandom(value) }), RangeError);
  }
  assert.doesNotThrow(() => createGame({ random: fixedRandom(0) }));
  assert.doesNotThrow(() => createGame({ random: fixedRandom(NEAR_ONE) }));
});

test('restartGame returns a fresh game equal to createGame', () => {
  for (const value of [0, 0.5, NEAR_ONE]) {
    const restarted = restartGame({ random: fixedRandom(value) });
    const created = createGame({ random: fixedRandom(value) });

    assert.deepEqual(restarted, created);
    assert.equal(restarted.status, 'ready');
  }

  const first = restartGame({ random: fixedRandom(0) });
  const second = restartGame({ random: fixedRandom(0) });
  first.snake[0].x = 0;
  assert.deepEqual(second.snake[0], { x: 10, y: 10 });
});

test('the state has exactly the contract keys and value sets', () => {
  assert.equal(GRID_SIZE, 20);
  assert.deepEqual([...DIRECTIONS], ['up', 'down', 'left', 'right']);
  assert.equal(Object.isFrozen(DIRECTIONS), true);

  const created = createGame({ random: fixedRandom(0.5) });
  const started = startGame(created);
  const moved = tick(started, { random: fixedRandom(0.5) });
  const eaten = tick(stateWith({ mouse: { x: 11, y: 10 } }), { random: fixedRandom(0.5) });
  const crashed = tick(
    stateWith({ snake: [{ x: 19, y: 5 }, { x: 18, y: 5 }, { x: 17, y: 5 }] }),
    { random: fixedRandom(0.5) },
  );
  const turned = changeDirection(started, 'up').state;

  for (const state of [created, started, moved, eaten, crashed, turned]) {
    assert.deepEqual(Object.keys(state).sort(), CONTRACT_KEYS);
    assert.ok(['ready', 'running', 'over'].includes(state.status));
    assert.ok(Number.isInteger(state.tick) && state.tick >= 0);
    assert.ok(Number.isInteger(state.score) && state.score >= 0);
    assert.ok(DIRECTIONS.includes(state.direction));
    assert.ok(state.snake.length >= 3);
    for (const cell of [...state.snake, state.mouse]) {
      assert.deepEqual(Object.keys(cell).sort(), ['x', 'y']);
      assert.ok(Number.isInteger(cell.x) && cell.x >= 0 && cell.x < GRID_SIZE);
      assert.ok(Number.isInteger(cell.y) && cell.y >= 0 && cell.y < GRID_SIZE);
    }
  }
});
