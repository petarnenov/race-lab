import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildSlitherDecision, castRay, SLITHER_OPTIONS } from '../agent/slither-decision-state.js';
import { playSlither, SLITHER_QUESTION } from '../agent/slither-player.js';
import { readSlitherPlayerConfig } from '../agent/slither-player-config.js';
import { createSlitherAgentRunner } from '../src/slither/slither-agent-runner.js';

function snakeAt(x, y, { heading = 0, width = 0.5, score = 0, id = 'me' } = {}) {
  const body = [];
  for (let index = 0; index < 8; index += 1) body.push({ x: x - Math.cos(heading) * index * 0.5, y: y - Math.sin(heading) * index * 0.5 });
  return { id, name: id, hue: 0, score, width, heading, boost: false, body };
}

function wallOfSnake(x, fromY, toY) {
  const body = [];
  for (let y = fromY; y <= toY; y += 0.5) body.push({ x, y });
  return { id: 'other', name: 'other', hue: 1, score: 0, width: 0.5, heading: 0, boost: false, body };
}

test('castRay finds the wall and other snakes along a heading', () => {
  const self = snakeAt(45, 0);
  assert.deepEqual(castRay({ self, snakes: [], radius: 50 }, 0), { distance: 5, obstacle: 'wall' });
  const free = snakeAt(0, 0);
  assert.deepEqual(castRay({ self: free, snakes: [], radius: 50 }, 0), { distance: 15, obstacle: null });
  assert.equal(castRay({ self: free, snakes: [wallOfSnake(5, -5, 5)], radius: 50 }, 0).obstacle, 'snake');
});

test('buildSlitherDecision marks dangerous options and counts the food ahead of each', () => {
  const self = snakeAt(0, 0);
  const view = { self, snakes: [wallOfSnake(4, -2, 2)], food: [{ x: 3, y: 3, value: 2, hue: 0 }, { x: 0, y: 8, value: 1, hue: 0 }], radius: 50 };
  const { state, angles } = buildSlitherDecision(view);

  assert.deepEqual(Object.keys(state.options), Object.keys(SLITHER_OPTIONS));
  assert.equal(state.options.ahead.result, 'snake');
  assert.equal(state.options['hard-left'].result, 'free');
  assert.equal(state.options.left.food, 2);
  assert.equal(state.options['hard-left'].food, 1);
  assert.equal(state.options['hard-left'].nearestFood, 8);
  assert.equal(state.options.right.nearestFood, null);
  assert.equal(state.distanceToWall, 50);
  assert.equal(state.nearbySnakes, 1);
  assert.ok(Math.abs(angles.left - (35 * Math.PI) / 180) < 1e-9);
});

function stubJev(answers) {
  const asked = [];
  return {
    asked,
    chooseOption: async (state, question) => {
      asked.push({ state, question });
      return answers.shift() ?? { ok: false, reason: 'timeout' };
    },
  };
}

test('playSlither respawns a dead snake, steers to the chosen heading and counts the outcomes', async () => {
  const controller = new AbortController();
  const steered = [];
  let alive = false;
  let respawns = 0;
  const game = {
    view: () => (alive ? { self: snakeAt(0, 0), snakes: [], food: [], radius: 50 } : null),
    respawn: () => {
      respawns += 1;
      alive = true;
    },
    steer: (angle) => {
      steered.push(angle);
      return steered.length < 2;
    },
  };
  const jev = stubJev([{ ok: true, choice: 'left', confidence: 0.9 }, { ok: true, choice: 'ahead', confidence: 0.5 }, { ok: false, reason: 'timeout' }]);
  const decisions = [];
  let sleeps = 0;
  const tally = await playSlither({
    game,
    jev,
    signal: controller.signal,
    now: () => 0,
    onDecision: (decision) => decisions.push(decision),
    sleep: async () => {
      sleeps += 1;
      if (sleeps === 4) controller.abort();
    },
  });

  assert.equal(respawns, 1);
  assert.equal(jev.asked[0].question, SLITHER_QUESTION);
  assert.deepEqual(tally, { decisions: 3, applied: 1, failures: 2 });
  assert.deepEqual(decisions.map((decision) => [decision.seq, decision.choice, decision.outcome]), [
    [1, 'left', 'applied'],
    [2, 'ahead', 'late'],
    [3, null, 'timeout'],
  ]);
  assert.equal(decisions[0].confidence, 0.9);
  assert.equal(decisions[0].latencyMs, 0);
});

test('the question tells Jev the rules of the arena and offers every heading', () => {
  assert.deepEqual(Object.keys(SLITHER_QUESTION.criteria), Object.keys(SLITHER_OPTIONS));
  for (const rule of ['radius 50', '5 units per second', '201 degrees per second', 'both die', 'Your own body is harmless', 'How to win', 'never choose wall or snake']) {
    assert.ok(SLITHER_QUESTION.instructions.includes(rule), rule);
  }
});

test('readSlitherPlayerConfig reads the Jev settings with a short default timeout', () => {
  assert.deepEqual(readSlitherPlayerConfig({}).config.jevTimeoutMs, 1500);
  assert.equal(readSlitherPlayerConfig({ SLITHER_JEV_TIMEOUT_MS: '900' }).config.jevTimeoutMs, 900);
  assert.deepEqual(readSlitherPlayerConfig({ SLITHER_JEV_TIMEOUT_MS: 'x' }), { ok: false, reason: 'invalid-slither-jev-timeout-ms' });
  assert.deepEqual(readSlitherPlayerConfig({ JEV_BASE_URL: 'http://example.com' }), { ok: false, reason: 'invalid-jev-base-url' });
});

function runnerWith(overrides = {}) {
  const events = [];
  const runner = createSlitherAgentRunner({
    env: { JEV_MAF_LAB: 'key' },
    gameFor: () => ({}),
    broadcastEvent: (name, data) => events.push({ name, data }),
    createJevClient: () => ({}),
    playSlither: ({ signal, onDecision }) =>
      new Promise((resolve) => {
        onDecision({ seq: 1, choice: 'ahead', confidence: 1, latencyMs: 5, outcome: 'applied' });
        signal.addEventListener('abort', () => resolve({ decisions: 1, applied: 1, failures: 0 }));
      }),
    ...overrides,
  });
  return { runner, events };
}

test('the agent runner plays one run per player and reports its start, decisions and end', async () => {
  const { runner, events } = runnerWith();
  const player = { id: 'p1', name: 'Ana' };
  assert.deepEqual(runner.start(player), { ok: true, run: 1 });
  assert.deepEqual(runner.start(player), { ok: false, reason: 'agent-running' });
  assert.equal(runner.isRunning('p1'), true);
  assert.deepEqual(await runner.stop('p1'), { ok: true, run: 1 });
  assert.deepEqual(await runner.stop('p1'), { ok: false, reason: 'agent-not-running' });
  assert.deepEqual(events.map((event) => [event.name, event.data.status ?? event.data.outcome]), [
    ['slither-agent', 'started'],
    ['slither-decision', 'applied'],
    ['slither-agent', 'ended'],
  ]);
  assert.deepEqual(events[2].data, { run: 1, playerId: 'p1', name: 'Ana', status: 'ended', ok: true, decisions: 1, applied: 1, failures: 0 });
});

test('the agent runner refuses to start without a key or with a bad configuration', async () => {
  assert.deepEqual(runnerWith({ env: {} }).runner.start({ id: 'p', name: 'A' }), { ok: false, reason: 'missing-key' });
  const bad = runnerWith({ readConfig: () => ({ ok: false, reason: 'invalid-jev-base-url' }) });
  assert.deepEqual(bad.runner.start({ id: 'p', name: 'A' }), { ok: false, reason: 'invalid-jev-base-url' });
});

test('a run that fails ends with internal-error, and stopAll stops every run', async () => {
  const failing = runnerWith({ playSlither: async () => { throw new Error('boom'); } });
  failing.runner.start({ id: 'p', name: 'A' });
  await failing.runner.settled();
  assert.deepEqual(failing.events.at(-1).data, { run: 1, playerId: 'p', name: 'A', status: 'ended', ok: false, reason: 'internal-error' });

  const { runner } = runnerWith();
  runner.start({ id: 'a', name: 'A' });
  runner.start({ id: 'b', name: 'B' });
  await runner.stopAll();
  assert.equal(runner.isRunning('a') || runner.isRunning('b'), false);
});
