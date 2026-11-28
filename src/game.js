export const GRID_SIZE = 20;
export const DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);

const DELTAS = Object.freeze({
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
});

const START_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

function requireRandom(random) {
  if (typeof random !== 'function') {
    throw new TypeError('random must be a function');
  }
}

function sameCell(a, b) {
  return a.x === b.x && a.y === b.y;
}

function isInsideGrid({ x, y }) {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}

function moveCell(cell, direction) {
  const delta = DELTAS[direction];
  return { x: cell.x + delta.x, y: cell.y + delta.y };
}

function copyCells(cells) {
  return cells.map((cell) => ({ ...cell }));
}

function copyState(state) {
  return { ...state, snake: copyCells(state.snake), mouse: { ...state.mouse } };
}

function freeCells(snake) {
  const cells = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if (!snake.some((segment) => sameCell(segment, { x, y }))) {
        cells.push({ x, y });
      }
    }
  }
  return cells;
}

// Returns a free cell chosen by `random`, or null when the snake covers the grid.
function drawFreeCell(snake, random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError('random must return a finite number in [0, 1)');
  }
  const free = freeCells(snake);
  return free.length === 0 ? null : free[Math.floor(value * free.length)];
}

export function createGame({ random } = {}) {
  requireRandom(random);
  const snake = copyCells(START_SNAKE);
  return {
    status: 'ready',
    tick: 0,
    score: 0,
    direction: 'right',
    snake,
    mouse: drawFreeCell(snake, random),
  };
}

export function restartGame({ random } = {}) {
  return createGame({ random });
}

export function startGame(state) {
  const next = copyState(state);
  if (state.status === 'ready') {
    next.status = 'running';
  }
  return next;
}

function endGame(state) {
  return { ...copyState(state), status: 'over', tick: state.tick + 1 };
}

function eatMouse(state, newHead, random) {
  const snake = [newHead, ...copyCells(state.snake)];
  const mouse = drawFreeCell(snake, random);
  return {
    ...state,
    tick: state.tick + 1,
    score: state.score + 1,
    snake,
    mouse: mouse ?? { ...newHead },
    status: mouse === null ? 'over' : state.status,
  };
}

function moveSnake(state, newHead) {
  return {
    ...copyState(state),
    tick: state.tick + 1,
    snake: [newHead, ...copyCells(state.snake.slice(0, -1))],
  };
}

export function tick(state, { random } = {}) {
  requireRandom(random);
  if (state.status !== 'running') {
    return copyState(state);
  }
  const newHead = moveCell(state.snake[0], state.direction);
  if (!isInsideGrid(newHead)) {
    return endGame(state);
  }
  if (sameCell(newHead, state.mouse)) {
    return eatMouse(state, newHead, random);
  }
  const bodyAfterMove = state.snake.slice(0, -1);
  if (bodyAfterMove.some((segment) => sameCell(segment, newHead))) {
    return endGame(state);
  }
  return moveSnake(state, newHead);
}

export function changeDirection(state, direction) {
  if (!DIRECTIONS.includes(direction)) {
    return { ok: false, reason: 'invalid-direction', state };
  }
  if (state.status !== 'running') {
    return { ok: false, reason: 'not-running', state };
  }
  const target = moveCell(state.snake[0], direction);
  if (sameCell(target, state.snake[1])) {
    return { ok: true, state };
  }
  return { ok: true, state: { ...state, direction } };
}
