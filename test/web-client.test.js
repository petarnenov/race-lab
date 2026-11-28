import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createGameApp } from '../src/game-app.js';
import {
  applyMouse,
  applySnake,
  cellsToDraw,
  createControls,
  describeView,
  directionForKey,
  initialView,
  parseMouseData,
  parseSnakeData,
} from '../public/snake-view.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const MOUSE_AT_13_7 = 153.5 / 397;
const TICKS_UNTIL_RIGHT_WALL = 10;
const FRAMES_PER_BROADCAST = 2;
const START_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];
const MOUSE_CELL = { kind: 'mouse', x: 260, y: 140, size: 20 };

function manualClock() {
  const clock = {
    intervals: [],
    cleared: [],
    setInterval(fn, ms) {
      clock.intervals.push({ fn, ms });
      return `handle-${clock.intervals.length}`;
    },
    clearInterval(handle) {
      clock.cleared.push(handle);
    },
    tick() {
      clock.intervals[0].fn();
    },
  };
  return clock;
}

function scriptedRandom(values) {
  const random = () => {
    const value = values[random.calls];
    random.calls += 1;
    return value;
  };
  random.calls = 0;
  return random;
}

function tickTimes(clock, count) {
  for (let turn = 0; turn < count; turn += 1) {
    clock.tick();
  }
}

function parseRawFrame(block) {
  const lines = block.split('\n');
  const eventLine = lines.find((line) => line.startsWith('event: '));
  const dataLine = lines.find((line) => line.startsWith('data: '));
  return { event: eventLine.slice('event: '.length), dataText: dataLine.slice('data: '.length) };
}

function createFrameReader(request, response) {
  const frames = [];
  let waiters = [];
  let buffer = '';
  let isClosed = false;

  function settleWaiters() {
    const pending = waiters;
    waiters = [];
    for (const waiter of pending) {
      if (frames.length >= waiter.count) {
        waiter.resolve(frames.slice(0, waiter.count));
      } else if (isClosed) {
        waiter.reject(new Error(`stream closed after ${frames.length} of ${waiter.count} frames`));
      } else {
        waiters.push(waiter);
      }
    }
  }

  response.setEncoding('utf8');
  response.on('data', (chunk) => {
    buffer += chunk;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop();
    frames.push(...blocks.map(parseRawFrame));
    settleWaiters();
  });
  response.on('error', () => {});
  response.on('close', () => {
    isClosed = true;
    settleWaiters();
  });

  return {
    waitForFrames: (count) =>
      new Promise((resolve, reject) => {
        waiters.push({ count, resolve, reject });
        settleWaiters();
      }),
    destroy: () => request.destroy(),
  };
}

function openStream(port) {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: HOST, port, path: '/api/events', agent: false });
    request.on('error', reject);
    request.on('response', (response) => resolve(createFrameReader(request, response)));
  });
}

function requestText(port, { method = 'GET', path, body }) {
  return new Promise((resolve, reject) => {
    const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
    const request = http.request({ host: HOST, port, method, path, headers, agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        text += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode, body: text }));
      response.on('error', reject);
    });
    request.end(body);
  });
}

function viewFromFrames(frames) {
  let view = initialView();
  for (const frame of frames) {
    if (frame.event === 'snake') {
      const parsed = parseSnakeData(frame.dataText);
      assert.equal(parsed.ok, true, `snake frame ${frame.dataText}`);
      view = applySnake(view, parsed.frame);
    } else {
      assert.equal(frame.event, 'mouse');
      const parsed = parseMouseData(frame.dataText);
      assert.equal(parsed.ok, true, `mouse frame ${frame.dataText}`);
      view = applyMouse(view, parsed.frame);
    }
  }
  return view;
}

function maxTickSeen(frames) {
  return Math.max(...frames.filter((frame) => frame.event === 'snake').map((frame) => JSON.parse(frame.dataText).tick));
}

async function startFixture(t) {
  const clock = manualClock();
  const random = scriptedRandom([0, MOUSE_AT_13_7, MOUSE_AT_13_7]);
  const app = createGameApp({ tickMs: 150, random, clock });
  const clients = [];
  const sockets = new Set();
  app.server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  t.after(async () => {
    clients.forEach((client) => client.destroy());
    sockets.forEach((socket) => socket.destroy());
    await app.close();
  });
  const { port } = app.server.address();
  const fixture = { app, clock, port, expectedFrames: 0 };
  fixture.stream = await openStream(port);
  clients.push(fixture.stream);
  fixture.expectedFrames = FRAMES_PER_BROADCAST;
  fixture.frames = await fixture.stream.waitForFrames(fixture.expectedFrames);
  // Reads the stream after `broadcasts` more broadcasts and returns every frame received so far.
  fixture.framesAfter = async (broadcasts) => {
    fixture.expectedFrames += broadcasts * FRAMES_PER_BROADCAST;
    fixture.frames = await fixture.stream.waitForFrames(fixture.expectedFrames);
    return fixture.frames;
  };
  return fixture;
}

function prefixedFetch(port) {
  const calls = [];
  const fetchStub = async (path, init) => {
    calls.push({ path, method: init.method, contentType: init.headers?.['Content-Type'], body: init.body });
    const response = await globalThis.fetch(`http://${HOST}:${port}${path}`, init);
    await response.arrayBuffer();
    return response;
  };
  return { fetch: fetchStub, calls };
}

test('the page controls steer and restart a real game through the API (restart after at least one tick; the view shows the new tick-0 game)', TEST_OPTIONS, async (t) => {
  const { app, clock, port, framesAfter, frames: connectFrames } = await startFixture(t);
  const { fetch, calls } = prefixedFetch(port);
  const controls = createControls({ fetch });
  assert.equal(viewFromFrames(connectFrames).status, 'ready');

  const beforeStart = await controls.sendDirection(directionForKey('ArrowUp'));
  assert.deepEqual(beforeStart, { ok: false, notice: null });
  assert.equal(app.getState().status, 'ready');

  assert.deepEqual(await controls.startGame(), { ok: true });
  const started = viewFromFrames(await framesAfter(1));
  assert.equal(started.status, 'running');
  assert.equal(started.tick, 0);

  tickTimes(clock, 2);
  const afterTwoTicks = viewFromFrames(await framesAfter(2));
  assert.equal(afterTwoTicks.tick, 2);
  assert.deepEqual(afterTwoTicks.segments[0], { x: 12, y: 10 });

  assert.deepEqual(await controls.sendDirection(directionForKey('s')), { ok: true });
  assert.equal(app.getState().direction, 'down');
  clock.tick();
  const steered = viewFromFrames(await framesAfter(1));
  assert.equal(steered.tick, 3);
  assert.deepEqual(steered.segments[0], { x: 12, y: 11 });
  assert.deepEqual(describeView(steered), { scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Running' });

  assert.deepEqual(await controls.startGame(), { ok: true });
  const restartFrames = await framesAfter(1);
  const restarted = viewFromFrames(restartFrames);

  assert.ok(maxTickSeen(restartFrames) >= 3);
  assert.equal(restarted.tick, 0);
  assert.equal(restarted.score, 0);
  assert.equal(restarted.status, 'running');
  assert.deepEqual(restarted.segments, START_SNAKE);
  assert.deepEqual(cellsToDraw(restarted)[0], MOUSE_CELL);
  assert.equal(cellsToDraw(restarted).length, 4);
  assert.deepEqual(app.getState().snake, START_SNAKE);
  assert.equal(app.getState().tick, 0);
  const json = 'application/json';
  assert.deepEqual(calls, [
    { path: '/api/direction', method: 'POST', contentType: json, body: '{"direction":"up"}' },
    { path: '/api/game', method: 'POST', contentType: undefined, body: undefined },
    { path: '/api/direction', method: 'POST', contentType: json, body: '{"direction":"down"}' },
    { path: '/api/game', method: 'POST', contentType: undefined, body: undefined },
  ]);
});

test('a game steered by another API client is shown live in the page view (including a restart by that client) — view model in S6; live display in a browser pending S7', TEST_OPTIONS, async (t) => {
  const { clock, port, framesAfter } = await startFixture(t);
  const postGame = () => requestText(port, { method: 'POST', path: '/api/game' });
  const postDirection = (direction) =>
    requestText(port, { method: 'POST', path: '/api/direction', body: JSON.stringify({ direction }) });
  assert.equal(viewFromFrames(await framesAfter(0)).status, 'ready');

  assert.equal((await postGame()).status, 200);
  const started = viewFromFrames(await framesAfter(1));
  assert.deepEqual(describeView(started), { scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Running' });
  assert.deepEqual(cellsToDraw(started), [
    MOUSE_CELL,
    { kind: 'head', x: 200, y: 200, size: 20 },
    { kind: 'body', x: 180, y: 200, size: 20 },
    { kind: 'body', x: 160, y: 200, size: 20 },
  ]);

  assert.equal((await postDirection('up')).status, 200);
  tickTimes(clock, 2);
  const climbing = viewFromFrames(await framesAfter(2));
  assert.equal(climbing.tick, 2);
  assert.deepEqual(climbing.segments, [{ x: 10, y: 8 }, { x: 10, y: 9 }, { x: 10, y: 10 }]);
  assert.deepEqual(cellsToDraw(climbing)[1], { kind: 'head', x: 200, y: 160, size: 20 });

  assert.equal((await postGame()).status, 200);
  const restartFrames = await framesAfter(1);
  const restarted = viewFromFrames(restartFrames);
  assert.ok(maxTickSeen(restartFrames) >= 2);
  assert.equal(restarted.tick, 0);
  assert.deepEqual(restarted.segments, START_SNAKE);
  assert.deepEqual(restarted.mouse, { x: 13, y: 7 });

  tickTimes(clock, TICKS_UNTIL_RIGHT_WALL);
  const over = viewFromFrames(await framesAfter(TICKS_UNTIL_RIGHT_WALL));
  assert.equal(over.tick, TICKS_UNTIL_RIGHT_WALL);
  assert.deepEqual(describeView(over), { scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Game over' });
});
