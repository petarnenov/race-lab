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

function distanceBetween(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function describeMoveToward(segments, mouse, direction) {
  const result = describeMove(segments, direction);
  if (result !== 'free') return { result, distanceToMouse: null, closer: false };
  const distanceToMouse = distanceBetween(nextHead(segments[0], direction), mouse);
  return { result, distanceToMouse, closer: distanceToMouse < distanceBetween(segments[0], mouse) };
}

function describeMoves(segments, mouse) {
  return Object.fromEntries(
    DIRECTIONS.map((direction) => [direction, describeMoveToward(segments, mouse, direction)]),
  );
}

function cellCount(count) {
  return count === 1 ? '1 cell' : `${count} cells`;
}

function offsetPart(delta, negativeWord, positiveWord) {
  if (delta === 0) return null;
  return `${cellCount(Math.abs(delta))} ${delta < 0 ? negativeWord : positiveWord}`;
}

function describeOffset(dx, dy) {
  const parts = [offsetPart(dy, 'up', 'down'), offsetPart(dx, 'left', 'right')].filter(Boolean);
  if (parts.length === 0) return 'the mouse is on the head';
  return `from the head, the mouse is ${parts.join(' and ')}`;
}

function mouseFromHead(head, mouse) {
  const dx = mouse.x - head.x;
  const dy = mouse.y - head.y;
  return { dx, dy, text: describeOffset(dx, dy) };
}

export function buildDecisionState(snakeFrame, mouseFrame) {
  const { segments, direction, score } = snakeFrame;
  const head = { x: segments[0].x, y: segments[0].y };
  const mouse = { x: mouseFrame.x, y: mouseFrame.y };
  return {
    grid: { width: GRID_SIZE, height: GRID_SIZE },
    coordinates: `x grows to the right, y grows downwards; x and y run from 0 to ${GRID_SIZE - 1}`,
    snake: segments.map(({ x, y }) => ({ x, y })),
    direction,
    mouse,
    score,
    head,
    mouseFromHead: mouseFromHead(head, mouse),
    moves: describeMoves(segments, mouse),
  };
}
