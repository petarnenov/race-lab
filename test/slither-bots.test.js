import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOT_NAMES, MAX_BOTS, RESPAWN_TICKS, botId, chooseBotOption, createBots } from '../src/slither/bots.js';
import { createWorld } from '../src/slither/world.js';
import { readSlitherConfig } from '../src/slither/slither-config.js';

function option(result, clearance, food = 0, nearestFood = null) {
  return { turnDegrees: 0, result, clearance, food, nearestFood };
}

function state(options, distanceToWall = 40) {
  return {
    score: 0,
    distanceToWall,
    nearbySnakes: 0,
    options: {
      'hard-left': option('free', 15),
      left: option('free', 15),
      ahead: option('free', 15),
      right: option('free', 15),
      'hard-right': option('free', 15),
      ...options,
    },
  };
}

test('a bot goes for the most food, then the nearest, on a free heading', () => {
  assert.equal(chooseBotOption(state({ left: option('free', 15, 3, 8), right: option('free', 15, 2, 2) })), 'left');
  assert.equal(chooseBotOption(state({ left: option('free', 15, 3, 8), right: option('free', 15, 3, 4) })), 'right');
  assert.equal(chooseBotOption(state({ left: option('snake', 3, 9, 2), right: option('free', 15, 1, 4) })), 'right');
});

test('a bot near the wall or an obstacle turns to the most open free heading', () => {
  assert.equal(chooseBotOption(state({ right: option('free', 15, 5, 3), left: option('free', 14) }, 5), () => 0), 'hard-left');
  assert.equal(chooseBotOption(state({ ahead: option('free', 8), 'hard-right': option('free', 15) }), () => 0), 'hard-left');
});

test('a bot with no free heading takes the largest clearance, and wanders when no food is ahead', () => {
  const trapped = state({
    'hard-left': option('wall', 2),
    left: option('snake', 4),
    ahead: option('wall', 1),
    right: option('snake', 5),
    'hard-right': option('wall', 3),
  });
  assert.equal(chooseBotOption(trapped), 'right');
  assert.equal(chooseBotOption(state({}), () => 0.1), 'ahead');
  assert.equal(chooseBotOption(state({}), () => 0.9), 'hard-right');
});

test('bots enter the arena, steer and are born again after RESPAWN_TICKS', () => {
  const world = createWorld({ tickMs: 250, random: () => 0.3 });
  const bots = createBots({ world, count: 3, random: () => 0.3 });
  assert.equal(bots.has(botId(0)), true);
  assert.equal(bots.has('someone'), false);
  for (let tick = 0; tick <= RESPAWN_TICKS; tick += 1) bots.play();
  assert.deepEqual(world.snapshot().snakes.map((snake) => snake.name), BOT_NAMES.slice(0, 3));

  world.remove(botId(1));
  for (let tick = 0; tick < RESPAWN_TICKS; tick += 1) {
    bots.play();
    assert.equal(world.has(botId(1)), false);
  }
  bots.play();
  assert.equal(world.has(botId(1)), true);
});

test('createBots refuses a count it cannot name', () => {
  const world = createWorld({ tickMs: 250 });
  assert.throws(() => createBots({ world, count: MAX_BOTS + 1 }), RangeError);
  assert.throws(() => createBots({ world, count: -1 }), RangeError);
  assert.doesNotThrow(() => createBots({ world, count: 0 }));
});

test('SLITHER_BOTS sets the count of bots, 6 by default and at most 15', () => {
  assert.equal(readSlitherConfig({}).config.botCount, 6);
  assert.equal(readSlitherConfig({ SLITHER_BOTS: '0' }).config.botCount, 0);
  assert.equal(readSlitherConfig({ SLITHER_BOTS: '15' }).config.botCount, 15);
  for (const value of ['16', '-1', 'x', '01']) {
    assert.deepEqual(readSlitherConfig({ SLITHER_BOTS: value }), { ok: false, reason: 'invalid-slither-bots' });
  }
});
