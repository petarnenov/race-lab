import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';

import { createMazeApp } from '../src/maze/maze-app.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };

function manualClock() {
  const clock = {
    ms: null,
    cleared: false,
    setInterval(fn, ms) {
      clock.ms = ms;
      return 'handle';
    },
    clearInterval() {
      clock.cleared = true;
    },
  };
  return clock;
}

function memoryStore() {
  const store = { saved: [], settledCalls: 0, save: (value) => store.saved.push(value), settled: async () => { store.settledCalls += 1; } };
  return store;
}

function stubRunner() {
  const runner = {
    running: false,
    stopCalls: 0,
    startResult: null,
    start() {
      if (runner.startResult) return runner.startResult;
      if (runner.running) return { ok: false, reason: 'agent-running' };
      runner.running = true;
      return { ok: true, run: 1 };
    },
    async stop() {
      runner.stopCalls += 1;
      if (!runner.running) return { ok: false, reason: 'agent-not-running' };
      runner.running = false;
      return { ok: true, run: 1 };
    },
  };
  return runner;
}

async function startApp(t, options = {}) {
  const clock = manualClock();
  const store = memoryStore();
  const app = createMazeApp({
    tickMs: 200,
    boardDirectory: joinPath(tmpdir(), 'race-lab-no-maze-board'),
    clock,
    random: () => 0,
    bestScoreStore: store,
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
  async function request(method, path, body) {
    const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body });
    return { status: response.status, body: await response.json() };
  }
  const post = (path, body) => request('POST', `/api/maze${path}`, typeof body === 'string' || body === undefined ? body : JSON.stringify(body));
  const get = (path) => request('GET', `/api/maze${path}`);
  return { app, clock, store, base, post, get };
}

async function openStream(t, app, base) {
  const controller = new AbortController();
  const response = await fetch(`${base}/api/maze/events`, { signal: controller.signal });
  t.after(() => controller.abort());
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const frames = [];
  let text = '';
  while (app.streamClientCount() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  async function next(count) {
    while (frames.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const blocks = text.split('\n\n');
      text = blocks.pop();
      for (const block of blocks) frames.push({ event: block.match(/^event: (.*)$/m)[1], data: JSON.parse(block.match(/^data: (.*)$/m)[1]) });
    }
    return frames.slice(0, count);
  }
  return { response, next, frames };
}

test('GET state and layout answer the ready game and the maze; the tick runs every tickMs', TEST_OPTIONS, async (t) => {
  const { get, clock } = await startApp(t);
  assert.equal(clock.ms, 200);
  const state = await get('/state');
  assert.equal(state.status, 200);
  assert.equal(state.body.status, 'ready');
  assert.deepEqual(state.body.player, { x: 10, y: 15, direction: 'left', queuedDirection: null });
  assert.deepEqual(Object.keys(state.body), ['tick', 'status', 'level', 'lives', 'score', 'bestScore', 'pauseTicks', 'frightenedTicks', 'player', 'chasers', 'pellets', 'events']);
  const layout = await get('/layout');
  assert.deepEqual([layout.status, layout.body.width, layout.body.height, layout.body.tickMs, layout.body.walls.length], [200, 21, 23, 200, 23]);
});

test('the event stream sends the layout and the game on connect, then one maze event per running tick', TEST_OPTIONS, async (t) => {
  const { app, base, post } = await startApp(t);
  const stream = await openStream(t, app, base);
  assert.equal(stream.response.headers.get('content-type'), 'text/event-stream');
  app.step();
  const [layout, ready] = await stream.next(2);
  assert.equal(layout.event, 'maze-layout');
  assert.deepEqual([ready.event, ready.data.status], ['maze', 'ready']);
  assert.equal(ready.data.player.queuedDirection, undefined);

  const started = await post('/game');
  assert.deepEqual([started.status, started.body.status, started.body.tick], [200, 'running', 0]);
  assert.deepEqual((await post('/direction', { direction: 'up' })).body.player.queuedDirection, 'up');
  app.step();
  const [, , running, ticked] = await stream.next(4);
  assert.deepEqual([running.data.status, running.data.tick], ['running', 0]);
  assert.deepEqual([ticked.event, ticked.data.tick, ticked.data.score, ticked.data.events], ['maze', 1, 10, ['pellet']]);
  assert.equal(stream.frames.length, 4, 'the direction request sent nothing');
});

test('POST direction refuses bad bodies, unknown directions and a game that is not running', TEST_OPTIONS, async (t) => {
  const { post } = await startApp(t);
  assert.deepEqual(await post('/direction', { direction: 'up' }), { status: 409, body: { error: 'not-running' } });
  await post('/game');
  assert.deepEqual(await post('/direction', '{oops'), { status: 400, body: { error: 'invalid-body' } });
  assert.deepEqual(await post('/direction', '[1]'), { status: 400, body: { error: 'invalid-body' } });
  assert.deepEqual(await post('/direction', { direction: 'north' }), { status: 400, body: { error: 'invalid-direction' } });
  assert.deepEqual(await post('/direction', { direction: 'x'.repeat(2000) }), { status: 413, body: { error: 'body-too-large' } });
  assert.equal((await post('/direction', { direction: 'down' })).status, 200);
});

test('unknown routes answer not-found and the board answers maze-board-not-built without a build', TEST_OPTIONS, async (t) => {
  const { base, post, get, app } = await startApp(t);
  assert.deepEqual(await get('/nothing'), { status: 404, body: { error: 'not-found' } });
  assert.deepEqual(await get('/game'), { status: 404, body: { error: 'not-found' } });
  assert.deepEqual(await post('/state'), { status: 404, body: { error: 'not-found' } });
  assert.deepEqual(await post('/agent'), { status: 404, body: { error: 'not-found' } }, 'no agent, no agent routes');
  const board = await fetch(`${base}/maze/`);
  assert.deepEqual([board.status, await board.json()], [404, { error: 'maze-board-not-built' }]);
  assert.equal((await fetch(`${base}/maze/`, { method: 'POST' })).status, 404);
  assert.equal(app.handles('/maze-view.js'), false);
});

test('a ready game does not tick and sends nothing', TEST_OPTIONS, async (t) => {
  const { app, base } = await startApp(t);
  const stream = await openStream(t, app, base);
  await stream.next(2);
  app.step();
  assert.equal(app.getState().tick, 0);
  assert.equal(stream.frames.length, 2);
});

test('the best score rises with the score, is saved and comes from initialBestScore', TEST_OPTIONS, async (t) => {
  const { app, post, store, get } = await startApp(t, { initialBestScore: 15 });
  assert.equal((await get('/state')).body.bestScore, 15);
  await post('/game');
  app.step();
  assert.deepEqual(store.saved, []);
  app.step();
  assert.deepEqual(store.saved, [20]);
  assert.deepEqual([(await get('/state')).body.score, (await get('/state')).body.bestScore], [20, 20]);
  await post('/game');
  assert.equal((await get('/state')).body.bestScore, 20);
});

test('the agent routes start and stop the runner and report its refusals', TEST_OPTIONS, async (t) => {
  const runner = stubRunner();
  const { post } = await startApp(t, { agent: () => runner });
  assert.deepEqual(await post('/agent'), { status: 202, body: { run: 1, status: 'started' } });
  assert.deepEqual(await post('/agent'), { status: 409, body: { error: 'agent-running' } });
  assert.deepEqual(await post('/agent/stop'), { status: 200, body: { run: 1, status: 'stopped' } });
  assert.deepEqual(await post('/agent/stop'), { status: 409, body: { error: 'agent-not-running' } });
  runner.startResult = { ok: false, reason: 'missing-key' };
  assert.deepEqual(await post('/agent'), { status: 503, body: { error: 'missing-key' } });
  runner.stop = async () => {
    throw new Error('boom');
  };
  assert.deepEqual(await post('/agent/stop'), { status: 500, body: { error: 'internal-error' } });
  runner.stop = async () => ({ ok: false, reason: 'agent-not-running' });
});

test('the agent plays through the game it is given and its events reach the stream', TEST_OPTIONS, async (t) => {
  let collaborators;
  const runner = stubRunner();
  const { app, base, get } = await startApp(t, {
    agent: (given) => {
      collaborators = given;
      return runner;
    },
  });
  const { game, broadcastEvent } = collaborators;
  const seen = [];
  const unsubscribe = game.subscribe((state) => seen.push([state.status, state.tick]));
  assert.equal(game.state().status, 'ready');
  game.startNewGame();
  assert.deepEqual(game.queueDirection('up').ok, true);
  assert.equal((await get('/state')).body.player.queuedDirection, 'up');
  app.step();
  unsubscribe();
  app.step();
  assert.deepEqual(seen, [
    ['running', 0],
    ['running', 1],
  ]);
  const stream = await openStream(t, app, base);
  broadcastEvent('maze-agent', { run: 1, status: 'started' });
  const [, , agentEvent] = await stream.next(3);
  assert.deepEqual(agentEvent, { event: 'maze-agent', data: { run: 1, status: 'started' } });
});

test('closing the app stops the tick, the agent and the stream and settles the store', TEST_OPTIONS, async (t) => {
  const runner = stubRunner();
  const { app, clock, store, base } = await startApp(t, { agent: () => runner });
  const stream = await openStream(t, app, base);
  await app.close();
  assert.equal(clock.cleared, true);
  assert.equal(runner.stopCalls, 1);
  assert.equal(store.settledCalls, 1);
  assert.equal(app.streamClientCount(), 0);
  await stream.next(10);
  assert.equal(stream.frames.length, 2);
});
