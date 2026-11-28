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

function describeMove(segments, direction) {
  const head = nextHead(segments[0], direction);
  if (sameCell(head, segments[1])) return 'reverse';
  if (!isInsideGrid(head)) return 'wall';
  if (segments.slice(0, -1).some((segment) => sameCell(segment, head))) return 'body';
  return 'free';
}

function describeMoves(segments) {
  return Object.fromEntries(
    DIRECTIONS.map((direction) => [direction, describeMove(segments, direction)]),
  );
}

export function buildDecisionState(snakeFrame, mouseFrame) {
  const { segments, direction, score } = snakeFrame;
  return {
    grid: { width: GRID_SIZE, height: GRID_SIZE },
    coordinates: `x grows to the right, y grows downwards; x and y run from 0 to ${GRID_SIZE - 1}`,
    snake: segments.map(({ x, y }) => ({ x, y })),
    direction,
    mouse: { x: mouseFrame.x, y: mouseFrame.y },
    score,
    moves: describeMoves(segments),
  };
}
