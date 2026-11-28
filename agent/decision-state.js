import { DIRECTIONS, GRID_SIZE } from '../src/game.js';

const DELTAS = Object.freeze({
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
});

function sameCell(a, b) {
  return a.x === b.x && a.y === b.y;
}

function isInsideGrid({ x, y }) {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}

function nextHead(head, direction) {
  const delta = DELTAS[direction];
  return { x: head.x + delta.x, y: head.y + delta.y };
}

function describeMove(segments, poison, direction) {
  const head = nextHead(segments[0], direction);
  if (sameCell(head, segments[1])) return 'reverse';
  if (!isInsideGrid(head)) return 'wall';
  if (poison !== null && sameCell(head, poison)) return 'poison';
  if (segments.slice(0, -1).some((segment) => sameCell(segment, head))) return 'body';
  return 'free';
}

function cellKey({ x, y }) {
  return `${x},${y}`;
}

// The tail leaves its cell on the next tick unless the move eats the mouse and the snake grows.
function standingBody(segments, eatsMouse) {
  return new Set((eatsMouse ? segments : segments.slice(0, -1)).map(cellKey));
}

function blockedCells(segments, poison, eatsMouse) {
  const blocked = standingBody(segments, eatsMouse);
  if (poison !== null) blocked.add(cellKey(poison));
  return blocked;
}

function countReachableCells(start, blocked) {
  const reached = new Set([cellKey(start)]);
  const pending = [start];
  while (pending.length > 0) {
    const cell = pending.pop();
    for (const direction of DIRECTIONS) {
      const neighbour = nextHead(cell, direction);
      const key = cellKey(neighbour);
      if (isInsideGrid(neighbour) && !blocked.has(key) && !reached.has(key)) {
        reached.add(key);
        pending.push(neighbour);
      }
    }
  }
  return reached.size;
}

function distanceBetween(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function describeMoveToward(segments, mouse, poison, direction) {
  const result = describeMove(segments, poison, direction);
  if (result !== 'free') return { result, distanceToMouse: null, closer: false, reachableCells: null };
  const head = nextHead(segments[0], direction);
  const distanceToMouse = distanceBetween(head, mouse);
  return {
    result,
    distanceToMouse,
    closer: distanceToMouse < distanceBetween(segments[0], mouse),
    reachableCells: countReachableCells(head, blockedCells(segments, poison, distanceToMouse === 0)),
  };
}

function isEnclosed(move, snakeLength) {
  return move.result === 'free' && move.reachableCells < snakeLength;
}

function asTrap(move) {
  return { ...move, result: 'trap', closer: false };
}

// A free move into an area smaller than the snake becomes a trap. When every free move is enclosed,
// the one with the most reachable cells stays free so that a free move remains to choose.
function markTraps(moves, snakeLength) {
  const free = Object.entries(moves).filter(([, move]) => move.result === 'free');
  const enclosed = free.filter(([, move]) => isEnclosed(move, snakeLength));
  if (enclosed.length === 0) return moves;
  const spared = enclosed.length === free.length ? widest(enclosed) : null;
  const marked = { ...moves };
  for (const [direction, move] of enclosed) {
    if (direction !== spared) marked[direction] = asTrap(move);
  }
  return marked;
}

function widest(entries) {
  return entries.reduce((best, entry) => (entry[1].reachableCells > best[1].reachableCells ? entry : best))[0];
}

function describeMoves(segments, mouse, poison) {
  const moves = Object.fromEntries(
    DIRECTIONS.map((direction) => [direction, describeMoveToward(segments, mouse, poison, direction)]),
  );
  return markTraps(moves, segments.length);
}

function cellCount(count) {
  return count === 1 ? '1 cell' : `${count} cells`;
}

function offsetPart(delta, negativeWord, positiveWord) {
  if (delta === 0) return null;
  return `${cellCount(Math.abs(delta))} ${delta < 0 ? negativeWord : positiveWord}`;
}

function describeOffset(subject, dx, dy) {
  const parts = [offsetPart(dy, 'up', 'down'), offsetPart(dx, 'left', 'right')].filter(Boolean);
  if (parts.length === 0) return `${subject} is on the head`;
  return `from the head, ${subject} is ${parts.join(' and ')}`;
}

function offsetFromHead(subject, head, cell) {
  const dx = cell.x - head.x;
  const dy = cell.y - head.y;
  return { dx, dy, text: describeOffset(subject, dx, dy) };
}

function readPoison(mouseFrame) {
  const { poison } = mouseFrame;
  return poison === undefined || poison === null ? null : { x: poison.x, y: poison.y };
}

function describeParts(segments, head) {
  return segments.map(({ x, y }) => `${x},${y} ${x - head.x},${y - head.y}`);
}

export function buildDecisionState(snakeFrame, mouseFrame) {
  const { segments, direction, score } = snakeFrame;
  const head = { x: segments[0].x, y: segments[0].y };
  const mouse = { x: mouseFrame.x, y: mouseFrame.y };
  const poison = readPoison(mouseFrame);
  return {
    grid: { width: GRID_SIZE, height: GRID_SIZE },
    coordinates: `x grows to the right, y grows downwards; x and y run from 0 to ${GRID_SIZE - 1}`,
    snakeLength: segments.length,
    snakeParts: describeParts(segments, head),
    direction,
    mouse,
    score,
    mouseFromHead: offsetFromHead('the mouse', head, mouse),
    poison,
    poisonFromHead: poison === null ? null : offsetFromHead('the poisonous mouse', head, poison),
    moves: describeMoves(segments, mouse, poison),
  };
}
