import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';

import { createSlitherApp, IDLE_MS, isAdminRequest } from '../src/slither/slither-app.js';
import { createPlayers } from '../src/slither/players.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };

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

function manualClock() {
  const clock = {
    tick: null,
    cleared: false,
    setInterval(fn, ms) {
      clock.tick = fn;
      clock.ms = ms;
      return 'handle';
    },
    clearInterval() {
      clock.cleared = true;
    },
  };
  return clock;
}

function stubRunner() {
  const running = new Set();
  return {
    result: { ok: true, run: 1 },
    start(player) {
      if (this.result.ok) running.add(player.id);
      return this.result;
    },
    async stop(id) {
      if (!running.delete(id)) return { ok: false, reason: 'agent-not-running' };
      return { ok: true, run: 1 };
    },
    isRunning: (id) => running.has(id),
    stopAll: async () => running.clear(),
    settled: async () => {},
  };
}

async function startApp(t, options = {}) {
  const clock = manualClock();
  const saved = [];
  const rankingStore = { save: (value) => saved.push(value), settled: async () => {} };
  const app = createSlitherApp({
    tickMs: 250,
    boardDirectory: joinPath(tmpdir(), 'race-lab-no-slither-board'),
    clock,
    random: seeded(11),
    rankingStore,
    agent: stubRunner(),
    ...options,
  });
  const server = http.createServer((request, response) => {
    const path = request.url.split('?')[0];
    if (app.handles(path)) app.handle(request, response, path);
    else response.writeHead(418).end();
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(async () => {
    await app.close();
    await new Promise((resolve) => server.close(resolve));
  });
  const base = `http://${HOST}:${server.address().port}`;
  async function post(path, body) {
    const response = await fetch(`${base}/api/slither${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  async function join(name = 'Ana') {
    const { body } = await post('/join', { name });
    return { playerId: body.playerId, token: body.token };
  }
  return { app, clock, base, post, join, saved };
}

async function readFrames(base, count) {
  const controller = new AbortController();
  const response = await fetch(`${base}/api/slither/events`, { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const frames = [];
  const next = async () => {
    while (frames.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const blocks = text.split('\n\n');
      text = blocks.pop();
      for (const block of blocks) {
        const event = block.match(/^event: (.*)$/m)[1];
        frames.push({ event, data: JSON.parse(block.match(/^data: (.*)$/m)[1]) });
      }
    }
    return frames.slice(0, count);
  };
  return { next, close: () => controller.abort() };
}

test('a player joins, spawns, steers and leaves with id and token', TEST_OPTIONS, async (t) => {
  const { post, join, clock } = await startApp(t);
  assert.equal(clock.ms, 250);
  const joined = await post('/join', { name: '  Ana ' });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.name, 'Ana');
  const player = { playerId: joined.body.playerId, token: joined.body.token };

  assert.deepEqual(await post('/steer', { ...player, angle: 1, boost: false }), { status: 409, body: { error: 'not-playing' } });
  assert.deepEqual(await post('/spawn', player), { status: 200, body: { playerId: player.playerId, status: 'playing' } });
  assert.deepEqual(await post('/spawn', player), { status: 409, body: { error: 'already-playing' } });
  assert.deepEqual(await post('/steer', { ...player, angle: 1, boost: true }), { status: 200, body: { status: 'steered' } });
  assert.deepEqual(await post('/steer', { ...player, angle: 'left', boost: true }), { status: 400, body: { error: 'invalid-steer' } });
  assert.deepEqual(await post('/steer', { ...player, token: 'nope', angle: 1, boost: true }), { status: 403, body: { error: 'bad-token' } });
  assert.deepEqual(await post('/leave', player), { status: 200, body: { status: 'left' } });
  assert.deepEqual(await post('/spawn', player), { status: 404, body: { error: 'unknown-player' } });
  assert.notEqual((await join('Bo')).playerId, player.playerId);
});

test('bad requests are refused with their reason', TEST_OPTIONS, async (t) => {
  const { post, base } = await startApp(t);
  assert.deepEqual(await post('/join', { name: '' }), { status: 400, body: { error: 'invalid-name' } });
  assert.deepEqual(await post('/join', '{oops'), { status: 400, body: { error: 'invalid-body' } });
  assert.deepEqual(await post('/join', '[1]'), { status: 400, body: { error: 'invalid-body' } });
  assert.deepEqual(await post('/join', JSON.stringify({ name: 'x'.repeat(2000) })), { status: 413, body: { error: 'body-too-large' } });
  assert.deepEqual(await post('/nothing', {}), { status: 404, body: { error: 'not-found' } });
  const board = await fetch(`${base}/slither/`);
  assert.equal(board.status, 404);
  assert.deepEqual(await board.json(), { error: 'slither-board-not-built' });
  assert.equal((await fetch(`${base}/slither/`, { method: 'POST' })).status, 404);
  const ranking = await fetch(`${base}/api/slither/ranking`);
  assert.deepEqual(await ranking.json(), { entries: [] });
});

test('the event stream sends the ranking and then the arena after every tick', TEST_OPTIONS, async (t) => {
  const { app, base, post, join } = await startApp(t, {
    initialRanking: [{ name: 'Old', driver: 'jev', best: 40, games: 2 }],
  });
  const player = await join();
  await post('/spawn', player);
  const stream = await readFrames(base, 3);
  t.after(stream.close);
  while (app.streamClientCount() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  app.step();
  const [ranking, first, second] = await stream.next();

  assert.deepEqual(ranking, { event: 'slither-ranking', data: { entries: [{ rank: 1, name: 'Old', driver: 'jev', best: 40, games: 2 }] } });
  assert.equal(first.event, 'world');
  assert.equal(second.data.tick, first.data.tick + 1);
  assert.equal(second.data.tickMs, 250);
  const [snake] = second.data.snakes;
  assert.equal(snake.name, 'Ana');
  assert.equal(snake.driver, 'human');
  assert.equal(snake.points.length % 2, 0);
  assert.equal(second.data.food.length % 4, 0);
});

test('a death goes into the ranking, which is saved and sent to every client', TEST_OPTIONS, async (t) => {
  const { app, base, post, join, saved } = await startApp(t);
  const player = await join('Ana');
  await post('/spawn', player);
  const stream = await readFrames(base, 4);
  t.after(stream.close);
  while (app.streamClientCount() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  await post('/steer', { ...player, angle: 0, boost: false });
  for (let tick = 0; tick < 200 && saved.length === 0; tick += 1) app.step();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].entries[0].name, 'Ana');
  const response = await fetch(`${base}/api/slither/ranking`);
  assert.deepEqual((await response.json()).entries.map((entry) => [entry.rank, entry.name, entry.driver, entry.games]), [[1, 'Ana', 'human', 1]]);
});

test('Jev plays for a player until stopped; meanwhile the player cannot steer or spawn', TEST_OPTIONS, async (t) => {
  const runner = stubRunner();
  const { post, join } = await startApp(t, { agent: runner });
  const player = await join();
  await post('/spawn', player);

  assert.deepEqual(await post('/agent', player), { status: 202, body: { run: 1, playerId: player.playerId, status: 'started' } });
  assert.deepEqual(await post('/agent', player), { status: 409, body: { error: 'agent-running' } });
  assert.deepEqual(await post('/steer', { ...player, angle: 0, boost: false }), { status: 409, body: { error: 'agent-driving' } });
  assert.deepEqual(await post('/spawn', player), { status: 409, body: { error: 'agent-driving' } });
  assert.deepEqual(await post('/agent/stop', player), { status: 200, body: { run: 1, playerId: player.playerId, status: 'stopped' } });
  assert.deepEqual(await post('/agent/stop', player), { status: 409, body: { error: 'agent-not-running' } });
  assert.equal((await post('/spawn', player)).status, 200);

  runner.result = { ok: false, reason: 'missing-key' };
  assert.deepEqual(await post('/agent', player), { status: 503, body: { error: 'missing-key' } });
  assert.equal((await post('/steer', { ...player, angle: 0, boost: false })).status, 409);
});

test('the snake Jev plays answers views, respawns and steers through gameFor', TEST_OPTIONS, async (t) => {
  let gameFor;
  const { post, join, app } = await startApp(t, {
    agent: (collaborators) => {
      gameFor = collaborators.gameFor;
      return stubRunner();
    },
  });
  const player = await join();
  const game = gameFor(player.playerId);
  assert.equal(game.view(), null);
  game.respawn();
  const view = game.view();
  assert.equal(view.self.name, 'Ana');
  assert.deepEqual(view.snakes, []);
  assert.equal(view.radius, 50);
  assert.equal(game.steer(1), true);
  app.step();
  assert.equal(gameFor('nobody').steer(1), false);
  gameFor('nobody').respawn();
  assert.equal(gameFor('nobody').view(), null);
  assert.equal((await post('/spawn', player)).status, 409);
});

test('people who send nothing for a minute leave the arena', TEST_OPTIONS, async (t) => {
  let time = 0;
  const players = createPlayers({ now: () => time });
  const { app, post, join } = await startApp(t, { players });
  const player = await join();
  await post('/spawn', player);
  time = IDLE_MS + 1;
  app.step();
  assert.deepEqual(await post('/spawn', player), { status: 404, body: { error: 'unknown-player' } });
});

test('bots play in the arena as drivers of their own and stay out of the ranking', TEST_OPTIONS, async (t) => {
  const { app, base, saved } = await startApp(t, { botCount: 4 });
  for (let tick = 0; tick < 400; tick += 1) app.step();
  const stream = await readFrames(base, 2);
  t.after(stream.close);
  const [, world] = await stream.next();
  assert.ok(world.data.snakes.length > 0);
  assert.ok(world.data.snakes.every((snake) => snake.driver === 'bot'));
  assert.deepEqual(saved, []);
  assert.deepEqual(await (await fetch(`${base}/api/slither/ranking`)).json(), { entries: [] });
});

test('the admin on the server machine resets the arena for everyone', TEST_OPTIONS, async (t) => {
  const { app, base, post, join } = await startApp(t, { botCount: 2 });
  const player = await join();
  await post('/spawn', player);
  for (let tick = 0; tick < 10; tick += 1) app.step();
  assert.deepEqual(await (await fetch(`${base}/api/slither/admin`)).json(), { admin: true });
  const stream = await readFrames(base, 4);
  t.after(stream.close);
  while (app.streamClientCount() === 0) await new Promise((resolve) => setTimeout(resolve, 5));

  assert.deepEqual(await post('/reset', {}), { status: 200, body: { status: 'reset' } });
  const [, before, reset, after] = await stream.next();

  assert.ok(before.data.snakes.length > 0);
  assert.deepEqual(reset, { event: 'slither-reset', data: {} });
  assert.deepEqual(after.data.snakes, []);
  assert.equal(after.data.food.length, 400 * 4);
  assert.equal((await post('/spawn', player)).status, 200);
});

test('nobody but the admin may reset the arena', TEST_OPTIONS, async (t) => {
  const { base, post } = await startApp(t, { isAdmin: () => false });
  assert.deepEqual(await (await fetch(`${base}/api/slither/admin`)).json(), { admin: false });
  assert.deepEqual(await post('/reset', {}), { status: 403, body: { error: 'not-admin' } });
});

test('isAdminRequest takes loopback addresses only', () => {
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(isAdminRequest({ socket: { remoteAddress: address } }), true, address);
  for (const address of ['192.168.1.5', '::ffff:192.168.1.5', undefined]) assert.equal(isAdminRequest({ socket: { remoteAddress: address } }), false, String(address));
});

test('closing the app stops the tick', TEST_OPTIONS, async (t) => {
  const { app, clock } = await startApp(t);
  await app.close();
  assert.equal(clock.cleared, true);
});
