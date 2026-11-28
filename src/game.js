export const GRID_SIZE = 20;
export const POISON_CHANCE = 0.05;
export const POISON_LIFETIME = 30;
const POISON_MIN_DISTANCE = 3;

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

function copyPoison(poison) {
  return poison ? { ...poison } : null;
}

function copyState(state) {
  return {
    ...state,
    snake: copyCells(state.snake),
    mouse: { ...state.mouse },
    poison: copyPoison(state.poison),
  };
}

function cellsOutside(occupied) {
  const cells = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if (!occupied.some((cell) => sameCell(cell, { x, y }))) {
        cells.push({ x, y });
      }
    }
  }
  return cells;
}

function readUnitInterval(source, name) {
  const value = source();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError(`${name} must return a finite number in [0, 1)`);
  }
  return value;
}

function pickByValue(cells, value) {
  return cells.length === 0 ? null : cells[Math.floor(value * cells.length)];
}

// Returns a free cell chosen by `random`, or null when `occupied` covers the grid.
function drawFreeCell(occupied, random) {
  return pickByValue(cellsOutside(occupied), readUnitInterval(random, 'random'));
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
    poison: null,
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
  const occupied = state.poison ? [...snake, state.poison] : snake;
  const mouse = drawFreeCell(occupied, random);
  return {
    ...copyState(state),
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

function advance(state, random) {
  const newHead = moveCell(state.snake[0], state.direction);
  if (!isInsideGrid(newHead)) {
    return endGame(state);
  }
  if (state.poison && sameCell(newHead, state.poison)) {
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

function chebyshevDistance(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function poisonCandidates(state) {
  const head = state.snake[0];
  return cellsOutside([...state.snake, state.mouse]).filter(
    (cell) => chebyshevDistance(cell, head) >= POISON_MIN_DISTANCE,
  );
}

function spawnPoison(state, poisonRandom) {
  if (typeof poisonRandom !== 'function') {
    return state;
  }
  if (readUnitInterval(poisonRandom, 'poisonRandom') >= POISON_CHANCE) {
    return state;
  }
  const cell = pickByValue(poisonCandidates(state), readUnitInterval(poisonRandom, 'poisonRandom'));
  return cell === null ? state : { ...state, poison: { ...cell, ticksLeft: POISON_LIFETIME } };
}

function agePoison(state) {
  const ticksLeft = state.poison.ticksLeft - 1;
  return { ...state, poison: ticksLeft > 0 ? { ...state.poison, ticksLeft } : null };
}

function updatePoison(previous, next, poisonRandom) {
  if (next.status !== 'running') {
    return next;
  }
  return previous.poison ? agePoison(next) : spawnPoison(next, poisonRandom);
}

export function tick(state, { random, poisonRandom } = {}) {
  requireRandom(random);
  if (state.status !== 'running') {
    return copyState(state);
  }
  return updatePoison(state, advance(state, random), poisonRandom);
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
