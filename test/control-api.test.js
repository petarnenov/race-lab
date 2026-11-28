import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';

import { createGameApp } from '../src/game-app.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const MAX_YIELD_TURNS = 1000;
const SETTLE_TURNS = 20;
const TICKS_UNTIL_RIGHT_WALL = 10;
const START_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];
const MOUSE_AT_11_10 = 208.5 / 397;
const MOUSE_AT_13_7 = 153.5 / 397;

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

function parseFrame(block) {
  const lines = block.split('\n');
  const eventLine = lines.find((line) => line.startsWith('event: '));
  const dataLine = lines.find((line) => line.startsWith('data: '));
  return { event: eventLine.slice('event: '.length), data: JSON.parse(dataLine.slice('data: '.length)) };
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
    frames.push(...blocks.map(parseFrame));
    settleWaiters();
  });
  response.on('error', () => {});
  response.on('close', () => {
    isClosed = true;
    settleWaiters();
  });

  return {
    frames,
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
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text }));
      response.on('error', reject);
    });
    request.end(body);
  });
}

function postDirection(port, direction, path = '/api/direction') {
  return requestText(port, { method: 'POST', path, body: JSON.stringify({ direction }) });
}

function postGame(port) {
  return requestText(port, { method: 'POST', path: '/api/game' });
}

async function getState(port) {
  const reply = await requestText(port, { path: '/api/state' });
  assert.equal(reply.status, 200);
  return JSON.parse(reply.body);
}

function yieldTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function yieldTurns(count) {
  for (let turn = 0; turn < count; turn += 1) {
    await yieldTurn();
  }
}

async function untilSet(set, expected) {
  for (let turn = 0; turn < MAX_YIELD_TURNS; turn += 1) {
    if (set.size === expected) {
      return;
    }
    await yieldTurn();
  }
  assert.fail(`socket count did not reach ${expected} in ${MAX_YIELD_TURNS} turns`);
}

async function startFixture(t, { random = () => 0, tickMs = 150 } = {}) {
  const clock = manualClock();
  const app = createGameApp({ tickMs, random, clock });
  const clients = [];
  const sockets = new Set();
  const requestSeen = [];
  app.server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  app.server.on('request', (request) => requestSeen.push(request.url));
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  t.after(async () => {
    clients.forEach((client) => client.destroy());
    sockets.forEach((socket) => socket.destroy());
    await app.close();
  });
  return {
    app,
    clock,
    sockets,
    requestSeen,
    port: app.server.address().port,
    async connect() {
      const client = await openStream(app.server.address().port);
      clients.push(client);
      return client;
    },
  };
}

async function startRunningGame(t, options) {
  const fixture = await startFixture(t, options);
  assert.equal((await postGame(fixture.port)).status, 200);
  return fixture;
}

function tickTimes(clock, count) {
  for (let turn = 0; turn < count; turn += 1) {
    clock.tick();
  }
}

function assertFixedJsonReply(reply, status, body) {
  assert.equal(reply.status, status);
  assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE);
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body));
  assert.equal(reply.body, body);
}

test('POST /api/game starts a ready game and answers 200 with the running state at tick 0', TEST_OPTIONS, async (t) => {
  const { port } = await startFixture(t);

  const reply = await postGame(port);

  assert.equal(reply.status, 200);
  assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE);
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body));
  const expected = { status: 'running', tick: 0, score: 0, direction: 'right', snake: START_SNAKE, mouse: { x: 0, y: 0 } };
  assert.deepEqual(JSON.parse(reply.body), expected);
  assert.deepEqual(await getState(port), expected);
});

test('POST /api/game restarts a running game and resets tick and score', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([0, MOUSE_AT_11_10, 0, 0]);
  const { port, clock } = await startFixture(t, { random });
  await postGame(port);
  clock.tick();
  const eaten = await getState(port);
  assert.equal(eaten.score, 1);
  assert.equal(eaten.tick, 1);

  const reply = await postGame(port);

  assert.equal(reply.status, 200);
  const expected = { status: 'running', tick: 0, score: 0, direction: 'right', snake: START_SNAKE, mouse: { x: 0, y: 0 } };
  assert.deepEqual(JSON.parse(reply.body), expected);
  assert.deepEqual(await getState(port), expected);
});

test('POST /api/game restarts a finished game', TEST_OPTIONS, async (t) => {
  const { port, clock } = await startRunningGame(t);
  tickTimes(clock, TICKS_UNTIL_RIGHT_WALL);
  assert.equal((await getState(port)).status, 'over');

  const reply = await postGame(port);

  assert.equal(reply.status, 200);
  const restarted = JSON.parse(reply.body);
  assert.equal(restarted.status, 'running');
  assert.equal(restarted.tick, 0);
  assert.equal(restarted.score, 0);
  assert.deepEqual(await getState(port), restarted);
});

test('POST /api/game sends the new game on the stream at tick 0', TEST_OPTIONS, async (t) => {
  const { port, connect } = await startFixture(t);
  const client = await connect();
  await client.waitForFrames(2);

  await postGame(port);
  const frames = await client.waitForFrames(4);

  assert.deepEqual(frames.slice(2), [
    { event: 'snake', data: { tick: 0, status: 'running', score: 0, direction: 'right', segments: START_SNAKE, bestScore: 0 } },
    { event: 'mouse', data: { tick: 0, x: 0, y: 0, poison: null } },
  ]);
});

test('POST /api/direction changes the direction of a running game in the response and in /api/state', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);

  const reply = await postDirection(port, 'up');

  assert.equal(reply.status, 200);
  assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE);
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body));
  const answered = JSON.parse(reply.body);
  assert.equal(answered.direction, 'up');
  assert.equal(answered.status, 'running');
  assert.deepEqual(await getState(port), answered);
});

test('a direction change appears in the next snake event and moves the head that way', TEST_OPTIONS, async (t) => {
  const { port, clock, connect } = await startRunningGame(t);
  const client = await connect();
  await client.waitForFrames(2);

  await postDirection(port, 'up');
  clock.tick();
  const frames = await client.waitForFrames(4);

  assert.deepEqual(frames[2], {
    event: 'snake',
    data: {
      tick: 1,
      status: 'running',
      score: 0,
      direction: 'up',
      segments: [{ x: 10, y: 9 }, { x: 10, y: 10 }, { x: 9, y: 10 }],
      bestScore: 0,
    },
  });
  assert.deepEqual(frames[3], { event: 'mouse', data: { tick: 1, x: 0, y: 0, poison: null } });
});

test('POST /api/direction ignores a query string', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);

  const reply = await postDirection(port, 'down', '/api/direction?source=test&x=%');

  assert.equal(reply.status, 200);
  assert.equal(JSON.parse(reply.body).direction, 'down');
  assert.equal((await getState(port)).direction, 'down');
});

test('an unknown direction answers 400 with a fixed body and leaves the game unchanged', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);
  const before = await getState(port);

  for (const direction of ['sideways', 'UP', 'Up', '', 'north']) {
    const reply = await postDirection(port, direction);

    assertFixedJsonReply(reply, 400, '{"error":"invalid-direction"}');
  }

  assert.deepEqual(await getState(port), before);
});

test('a direction sent while the game is ready or over answers 409 with a fixed body', TEST_OPTIONS, async (t) => {
  const { port, clock } = await startFixture(t);
  const ready = await getState(port);

  assertFixedJsonReply(await postDirection(port, 'up'), 409, '{"error":"not-running"}');
  assert.deepEqual(await getState(port), ready);

  await postGame(port);
  tickTimes(clock, TICKS_UNTIL_RIGHT_WALL);
  const over = await getState(port);
  assert.equal(over.status, 'over');

  assertFixedJsonReply(await postDirection(port, 'up'), 409, '{"error":"not-running"}');
  assert.deepEqual(await getState(port), over);
});

test('a reversal onto the neck answers 200 with the direction unchanged', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);
  const before = await getState(port);

  const reply = await postDirection(port, 'left');

  assert.equal(reply.status, 200);
  assert.deepEqual(JSON.parse(reply.body), before);
  assert.equal(JSON.parse(reply.body).direction, 'right');
  assert.deepEqual(await getState(port), before);
});

test('a second change before a tick is checked against the current neck', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);

  const first = await postDirection(port, 'up');
  const reversal = await postDirection(port, 'left');
  const opposite = await postDirection(port, 'down');

  assert.equal(JSON.parse(first.body).direction, 'up');
  assert.equal(reversal.status, 200);
  assert.equal(JSON.parse(reversal.body).direction, 'up');
  assert.equal(opposite.status, 200);
  assert.equal(JSON.parse(opposite.body).direction, 'down');
  assert.equal((await getState(port)).direction, 'down');
});

test('an unknown direction on a game that is not running answers 400', TEST_OPTIONS, async (t) => {
  const { port, clock } = await startFixture(t);

  assertFixedJsonReply(await postDirection(port, 'sideways'), 400, '{"error":"invalid-direction"}');

  await postGame(port);
  tickTimes(clock, TICKS_UNTIL_RIGHT_WALL);
  assert.equal((await getState(port)).status, 'over');

  assertFixedJsonReply(await postDirection(port, 'sideways'), 400, '{"error":"invalid-direction"}');
});

test('a complete game played through the API alone eats a mouse and ends at a wall with the score in /api/state and the stream', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([0, MOUSE_AT_13_7, 0]);
  const { port, clock, connect } = await startFixture(t, { random });
  const client = await connect();
  await client.waitForFrames(2);

  assert.equal((await postGame(port)).status, 200);
  assert.equal((await postDirection(port, 'up')).status, 200);
  tickTimes(clock, 3);
  assert.equal((await postDirection(port, 'right')).status, 200);
  tickTimes(clock, 3);
  const afterEating = await getState(port);
  assert.equal(afterEating.score, 1);
  assert.equal(afterEating.snake.length, 4);
  assert.equal(afterEating.status, 'running');
  tickTimes(clock, 7);

  const finalState = await getState(port);
  const frames = await client.waitForFrames(30);
  const lastSnake = frames[28];
  assert.equal(finalState.status, 'over');
  assert.equal(finalState.tick, 13);
  assert.equal(finalState.score, 1);
  assert.equal(finalState.snake.length, 4);
  assert.equal(lastSnake.event, 'snake');
  assert.deepEqual(lastSnake.data, {
    tick: 13,
    status: 'over',
    score: 1,
    direction: 'right',
    segments: finalState.snake,
    bestScore: 1,
  });
  assert.deepEqual(frames[29], { event: 'mouse', data: { tick: 13, x: 0, y: 0, poison: null } });
  assert.equal(random.calls, 3);
});

const BODY_TABLE = [
  { name: 'malformed JSON', body: '{"direction":', error: 'invalid-body' },
  { name: 'JSON null', body: 'null', error: 'invalid-body' },
  { name: 'a number', body: '1', error: 'invalid-body' },
  { name: 'a string', body: '"up"', error: 'invalid-body' },
  { name: 'a boolean', body: 'true', error: 'invalid-body' },
  { name: 'an array', body: '[]', error: 'invalid-body' },
  { name: 'an empty object', body: '{}', error: 'invalid-direction' },
  { name: 'a numeric direction', body: '{"direction":1}', error: 'invalid-direction' },
];

test('bodies that are not a valid direction object answer a fixed 400 and the game keeps running', TEST_OPTIONS, async (t) => {
  const { port, clock } = await startRunningGame(t);
  let expectedTick = 0;

  for (const { name, body, error } of BODY_TABLE) {
    const reply = await requestText(port, { method: 'POST', path: '/api/direction', body });

    assertFixedJsonReply(reply, 400, JSON.stringify({ error }));
    assert.doesNotMatch(reply.body, /unexpected|position|token|undefined|SyntaxError/i, name);
    clock.tick();
    expectedTick += 1;
    const state = await getState(port);
    assert.equal(state.tick, expectedTick, name);
    assert.equal(state.direction, 'right', name);
    assert.equal(state.status, 'running', name);
  }
});

test('a garbage body while the game is ready answers 400 and not 409', TEST_OPTIONS, async (t) => {
  const { port } = await startFixture(t);

  const reply = await requestText(port, { method: 'POST', path: '/api/direction', body: '{"direction":' });

  assertFixedJsonReply(reply, 400, '{"error":"invalid-body"}');
  assert.equal((await getState(port)).status, 'ready');
});

test('a body over 1024 bytes answers 413 body-too-large and the game keeps running', TEST_OPTIONS, async (t) => {
  const { port, clock } = await startRunningGame(t);
  const oversized = JSON.stringify({ direction: 'up', padding: 'x'.repeat(2000) });

  const reply = await requestText(port, { method: 'POST', path: '/api/direction', body: oversized });

  assertFixedJsonReply(reply, 413, '{"error":"body-too-large"}');
  clock.tick();
  const state = await getState(port);
  assert.equal(state.tick, 1);
  assert.equal(state.direction, 'right');
  assert.equal(state.status, 'running');
});

test('an aborted direction upload leaves the game, the stream and later requests working', TEST_OPTIONS, async (t) => {
  const { port, clock, sockets, requestSeen, connect } = await startRunningGame(t);
  const client = await connect();
  await client.waitForFrames(2);
  const socket = net.connect({ host: HOST, port });
  t.after(() => socket.destroy());
  await new Promise((resolve, reject) => {
    socket.on('error', reject);
    socket.on('connect', () => {
      socket.write('POST /api/direction HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"direction":"u', resolve);
    });
  });
  const requestsBeforeUpload = requestSeen.length;
  for (let turn = 0; turn < MAX_YIELD_TURNS && requestSeen.length === requestsBeforeUpload; turn += 1) {
    await yieldTurn();
  }
  assert.equal(requestSeen.at(-1), '/api/direction');

  await untilSet(sockets, 2);
  socket.destroy();
  await untilSet(sockets, 1);
  await yieldTurns(SETTLE_TURNS);

  clock.tick();
  const frames = await client.waitForFrames(4);
  assert.equal(frames[2].data.tick, 1);
  const state = await getState(port);
  assert.equal(state.tick, 1);
  assert.equal(state.direction, 'right');
  assert.equal(state.status, 'running');
  const later = await postDirection(port, 'up');
  assert.equal(later.status, 200);
  assert.equal(JSON.parse(later.body).direction, 'up');
});

test('other methods on the control paths answer 404', TEST_OPTIONS, async (t) => {
  const { port } = await startRunningGame(t);
  const before = await getState(port);
  const routes = [
    { method: 'GET', path: '/api/game' },
    { method: 'PUT', path: '/api/game' },
    { method: 'DELETE', path: '/api/game' },
    { method: 'GET', path: '/api/direction' },
    { method: 'PUT', path: '/api/direction', body: '{"direction":"up"}' },
    { method: 'DELETE', path: '/api/direction' },
    { method: 'POST', path: '/api/game/' },
    { method: 'POST', path: '/api/direction/' },
  ];

  for (const route of routes) {
    const reply = await requestText(port, route);

    assertFixedJsonReply(reply, 404, '{"error":"not-found"}');
  }

  assert.deepEqual(await getState(port), before);
});

test('a direction change sends no stream frame of its own', TEST_OPTIONS, async (t) => {
  const { port, clock, connect } = await startFixture(t);
  const client = await connect();
  await client.waitForFrames(2);
  await postGame(port);
  clock.tick();
  await client.waitForFrames(6);

  const reply = await postDirection(port, 'up');
  clock.tick();
  const frames = await client.waitForFrames(8);

  assert.equal(reply.status, 200);
  assert.equal(frames.length, 8);
  assert.equal(client.frames.length, 8);
  assert.equal(frames[6].event, 'snake');
  assert.equal(frames[6].data.tick, 2);
  assert.equal(frames[6].data.direction, 'up');
  assert.deepEqual(frames[7], { event: 'mouse', data: { tick: 2, x: 0, y: 0, poison: null } });
});
