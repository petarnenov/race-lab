import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_RADIUS,
  FOOD_TARGET,
  SEGMENT_SPACING,
  createWorld,
  distanceToSegment,
  lengthOf,
  sampleBody,
  turnBetween,
  widthOf,
} from '../src/slither/world.js';

// A repeatable random source, so every run plays the same arena.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function newWorld(seed = 7) {
  return createWorld({ random: seeded(seed), tickMs: 250 });
}

test('turnBetween answers the shortest signed turn', () => {
  assert.equal(turnBetween(0, Math.PI / 2), Math.PI / 2);
  assert.ok(Math.abs(turnBetween(0.1, 2 * Math.PI - 0.1) - -0.2) < 1e-9);
  assert.ok(Math.abs(turnBetween(-3, 3) - (6 - 2 * Math.PI)) < 1e-9);
});

test('a snake grows longer and thicker with its score', () => {
  assert.ok(lengthOf(10) > lengthOf(0));
  assert.ok(widthOf(100) > widthOf(0));
  assert.equal(widthOf(10_000), widthOf(500));
});

test('distanceToSegment measures to the closest point of the segment', () => {
  assert.equal(distanceToSegment({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 }), 1);
  assert.equal(distanceToSegment({ x: 5, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 }), 3);
  assert.equal(distanceToSegment({ x: 0, y: 2 }, { x: 0, y: 0 }, { x: 0, y: 0 }), 2);
});

test('sampleBody places points SEGMENT_SPACING apart along the trail up to the length', () => {
  const trail = [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: -1, y: -3 }];
  const points = sampleBody(trail, 2);
  assert.deepEqual(points, [{ x: 0, y: 0 }, { x: -0.5, y: 0 }, { x: -1, y: 0 }, { x: -1, y: -0.5 }, { x: -1, y: -1 }]);
  assert.equal(points.length, 2 / SEGMENT_SPACING + 1);
});

test('the world refuses a tick shorter than 250 ms', () => {
  assert.throws(() => createWorld({ tickMs: 249 }), RangeError);
  assert.throws(() => createWorld({ tickMs: 100 }), RangeError);
  assert.doesNotThrow(() => createWorld({ tickMs: 250 }));
});

test('a new world is filled with food and a spawned snake has the start length inside the arena', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 2 });
  const { snakes, food, radius, tickMs } = world.snapshot();
  assert.equal(radius, ARENA_RADIUS);
  assert.equal(tickMs, 250);
  assert.equal(food.length, FOOD_TARGET);
  assert.equal(snakes.length, 1);
  const [snake] = snakes;
  assert.deepEqual([snake.id, snake.name, snake.hue, snake.score], ['a', 'Ana', 2, 0]);
  assert.ok(Math.hypot(snake.body[0].x, snake.body[0].y) < ARENA_RADIUS * 0.7 + 1e-9);
  assert.ok(world.has('a'));
});

test('a snake moves toward the angle it is steered to at the turn rate', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  const before = world.snapshot().snakes[0];
  assert.equal(world.steer('a', before.heading + Math.PI / 2, false), true);
  world.step();
  const after = world.snapshot().snakes[0];
  assert.ok(Math.abs(turnBetween(before.heading, after.heading) - 3.5 * 0.25) < 1e-9);
  assert.equal(world.steer('nobody', 0, false), false);
});

test('a snake that eats food scores its value and the food is replaced', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  let score = 0;
  for (let tick = 0; tick < 400 && score === 0; tick += 1) {
    const { snakes, food } = world.snapshot();
    const head = snakes[0].body[0];
    const nearest = food.reduce((best, item) => (Math.hypot(item.x - head.x, item.y - head.y) < Math.hypot(best.x - head.x, best.y - head.y) ? item : best));
    world.steer('a', Math.atan2(nearest.y - head.y, nearest.x - head.x), false);
    world.step();
    score = world.snapshot().snakes[0]?.score ?? 0;
  }
  assert.ok(score > 0);
  assert.equal(world.snapshot().food.length, FOOD_TARGET);
});

test('a snake that leaves the arena dies and becomes food', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  const head = world.snapshot().snakes[0].body[0];
  let dead = [];
  for (let tick = 0; tick < 200 && dead.length === 0; tick += 1) {
    world.steer('a', Math.atan2(head.y, head.x), false);
    dead = world.step();
  }
  assert.deepEqual(dead.map(({ id, name }) => [id, name]), [['a', 'Ana']]);
  assert.equal(world.has('a'), false);
  assert.ok(world.snapshot().food.length > FOOD_TARGET);
});

test('a head that runs into another snake dies and the other lives', () => {
  const world = newWorld();
  world.spawn('wall', { name: 'Wall', hue: 0 });
  world.spawn('runner', { name: 'Runner', hue: 1 });
  let dead = [];
  for (let tick = 0; tick < 300 && dead.length === 0; tick += 1) {
    const { snakes } = world.snapshot();
    const wall = snakes.find((snake) => snake.id === 'wall');
    const runner = snakes.find((snake) => snake.id === 'runner');
    const middle = wall.body[Math.floor(wall.body.length / 2)];
    world.steer('runner', Math.atan2(middle.y - runner.body[0].y, middle.x - runner.body[0].x), false);
    world.steer('wall', Math.atan2(-wall.body[0].y, -wall.body[0].x) + Math.PI / 2, false);
    dead = world.step();
  }
  assert.deepEqual(dead.map((snake) => snake.id), ['runner']);
  assert.ok(world.has('wall'));
});

test('boosting does nothing below a score of 10', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  world.steer('a', world.snapshot().snakes[0].heading, true);
  world.step();
  assert.equal(world.snapshot().snakes[0].boost, false);
});

test('reset empties the arena and lays out the food afresh', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  world.spawn('b', { name: 'Bo', hue: 1 });
  const foodBefore = world.snapshot().food;
  world.reset();
  const { snakes, food } = world.snapshot();
  assert.deepEqual(snakes, []);
  assert.equal(food.length, FOOD_TARGET);
  assert.notDeepEqual(food, foodBefore);
});

test('remove takes the snake out of the arena', () => {
  const world = newWorld();
  world.spawn('a', { name: 'Ana', hue: 0 });
  world.remove('a');
  assert.equal(world.snapshot().snakes.length, 0);
});
