import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';

import { createGameApp } from '../src/game-app.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const NOT_FOUND_BODY = '{"error":"not-found"}';
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const MAX_YIELD_TURNS = 1000;
const START_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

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
  let resolveClosed;
  const closed = new Promise((resolve) => {
    resolveClosed = resolve;
  });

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
    resolveClosed();
    settleWaiters();
  });

  return {
    response,
    frames,
    closed,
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

function requestText(port, { method = 'GET', path }) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: HOST, port, method, path, agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      response.on('error', reject);
    });
    request.end();
  });
}

async function getState(port, path = '/api/state') {
  const reply = await requestText(port, { path });
  assert.equal(reply.status, 200);
  return JSON.parse(reply.body);
}

function rawExchange(port, requestText_) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: HOST, port });
    let received = '';
    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('connect', () => socket.write(requestText_));
    socket.on('data', (chunk) => {
      received += chunk;
      const headEnd = received.indexOf('\r\n\r\n');
      if (headEnd === -1) {
        return;
      }
      const head = received.slice(0, headEnd);
      const length = Number(/content-length: (\d+)/i.exec(head)?.[1]);
      const body = received.slice(headEnd + 4);
      if (body.length >= length) {
        socket.destroy();
        resolve({ status: Number(head.split(' ')[1]), body });
      }
    });
    socket.on('close', () => reject(new Error('socket closed before a complete reply')));
  });
}

async function untilClientCount(app, expected) {
  for (let turn = 0; turn < MAX_YIELD_TURNS; turn += 1) {
    if (app.streamClientCount() === expected) {
      return;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`stream client count did not reach ${expected} in ${MAX_YIELD_TURNS} turns`);
}

async function startFixture(t, { random = () => 0, poisonRandom, tickMs = 150, initialBestScore, bestScoreStore } = {}) {
  const clock = manualClock();
  const app = createGameApp({ tickMs, random, poisonRandom, clock, initialBestScore, bestScoreStore });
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
  return {
    app,
    clock,
    port,
    async connect() {
      const client = await openStream(port);
      clients.push(client);
      return client;
    },
  };
}

function snakeFrame(tick, status, score, segments, bestScore) {
  return { event: 'snake', data: { tick, status, score, direction: 'right', segments, bestScore } };
}

function mouseFrame(tick, x, y, poison = null) {
  return { event: 'mouse', data: { tick, x, y, poison } };
}

test('GET /api/state returns the current game as the contract\'s JSON', TEST_OPTIONS, async (t) => {
  const { port, app } = await startFixture(t);

  const reply = await requestText(port, { path: '/api/state' });

  assert.equal(reply.status, 200);
  assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE);
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body));
  assert.deepEqual(JSON.parse(reply.body), {
    status: 'ready',
    tick: 0,
    score: 0,
    direction: 'right',
    snake: START_SNAKE,
    mouse: { x: 0, y: 0 },
  });

  app.startNewGame();
  const running = await getState(port);
  const { poison, ...stateWithoutPoison } = app.getState();
  assert.equal(running.status, 'running');
  assert.equal(poison, null);
  assert.deepEqual(running, stateWithoutPoison);
});

test('GET /api/state ignores a query string', TEST_OPTIONS, async (t) => {
  const { port } = await startFixture(t);

  const plain = await requestText(port, { path: '/api/state' });
  const withQuery = await requestText(port, { path: '/api/state?verbose=1&x=%' });

  assert.equal(withQuery.status, 200);
  assert.equal(withQuery.body, plain.body);
});

test('GET /api/events answers 200 text/event-stream and sends a snake and a mouse event on connect', TEST_OPTIONS, async (t) => {
  const { connect } = await startFixture(t);

  const client = await connect();
  const frames = await client.waitForFrames(2);

  assert.equal(client.response.statusCode, 200);
  assert.equal(client.response.headers['content-type'], 'text/event-stream');
  assert.deepEqual(frames, [snakeFrame(0, 'ready', 0, START_SNAKE, 0), mouseFrame(0, 0, 0)]);
});

test('every tick of a running game sends one snake and one mouse event with the contract\'s fields', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  for (let tickNumber = 1; tickNumber <= 3; tickNumber += 1) {
    clock.tick();
    const frames = await client.waitForFrames(2 * (tickNumber + 1));
    const [snake, mouse] = frames.slice(-2);
    assert.deepEqual(Object.keys(snake.data), ['tick', 'status', 'score', 'direction', 'segments', 'bestScore']);
    assert.deepEqual(Object.keys(mouse.data), ['tick', 'x', 'y', 'poison']);
    assert.equal(mouse.data.poison, null);
    assert.equal(snake.event, 'snake');
    assert.equal(mouse.event, 'mouse');
    assert.equal(snake.data.tick, tickNumber);
    assert.equal(snake.data.status, 'running');
    assert.equal(snake.data.segments[0].x, 10 + tickNumber);
    assert.equal(mouse.data.tick, tickNumber);
  }
  assert.equal(client.frames.length, 8);
});

test('the tick loop does not start a ready game and sends nothing while ready', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  const client = await connect();
  await client.waitForFrames(2);

  clock.tick();
  clock.tick();
  clock.tick();

  assert.equal(app.getState().status, 'ready');
  assert.equal(app.getState().tick, 0);
  app.startNewGame();
  const frames = await client.waitForFrames(4);
  assert.deepEqual(frames.slice(2), [snakeFrame(0, 'running', 0, START_SNAKE, 0), mouseFrame(0, 0, 0)]);
});

test('a finished game sends its final tick once and then nothing', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  app.startNewGame();
  const client = await connect();
  for (let tickNumber = 1; tickNumber <= 10; tickNumber += 1) {
    clock.tick();
  }
  await client.waitForFrames(22);
  assert.equal(app.getState().status, 'over');

  clock.tick();
  clock.tick();
  clock.tick();
  app.startNewGame();
  const frames = await client.waitForFrames(24);

  const overFrames = frames.filter((frame) => frame.event === 'snake' && frame.data.status === 'over');
  assert.equal(overFrames.length, 1);
  assert.equal(overFrames[0].data.tick, 10);
  assert.deepEqual(frames.slice(22), [snakeFrame(0, 'running', 0, START_SNAKE, 0), mouseFrame(0, 0, 0)]);
});

test('stream positions equal /api/state for every tick of a scripted game that eats a mouse', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([0, 209.5 / 397, 0]);
  const { app, clock, connect, port } = await startFixture(t, { random });
  app.startNewGame();
  const client = await connect();
  const lastTick = 10;

  for (let tickNumber = 0; tickNumber <= lastTick; tickNumber += 1) {
    if (tickNumber > 0) {
      clock.tick();
    }
    const frames = await client.waitForFrames(2 * (tickNumber + 1));
    const [snake, mouse] = frames.slice(-2);
    const state = await getState(port);

    assert.equal(snake.event, 'snake');
    assert.equal(mouse.event, 'mouse');
    assert.equal(snake.data.tick, state.tick);
    assert.equal(mouse.data.tick, state.tick);
    assert.equal(snake.data.status, state.status);
    assert.equal(snake.data.score, state.score);
    assert.equal(snake.data.direction, state.direction);
    assert.deepEqual(snake.data.segments, state.snake);
    assert.deepEqual({ x: mouse.data.x, y: mouse.data.y }, state.mouse);
    assert.equal(state.tick, tickNumber);
    if (tickNumber >= 1 && tickNumber <= 9) {
      assert.equal(state.snake[0].x, 10 + tickNumber);
    }
    if (tickNumber === 1) {
      assert.deepEqual(state.mouse, { x: 12, y: 10 });
    }
    if (tickNumber >= 2 && tickNumber <= 9) {
      assert.equal(state.score, 1);
      assert.equal(state.snake.length, 4);
      assert.deepEqual(state.mouse, { x: 0, y: 0 });
    }
  }

  const final = await getState(port);
  assert.equal(final.status, 'over');
  assert.equal(final.tick, lastTick);
  assert.equal(final.score, 1);
  assert.equal(final.snake.length, 4);
  assert.equal(random.calls, 3);
});

test('several stream clients receive the same events', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  app.startNewGame();
  const clients = [await connect(), await connect(), await connect()];
  await untilClientCount(app, 3);

  clock.tick();
  clock.tick();
  const received = await Promise.all(clients.map((client) => client.waitForFrames(6)));

  assert.equal(received[0].length, 6);
  assert.deepEqual(received[0].filter((frame) => frame.event === 'snake').map((frame) => frame.data.tick), [0, 1, 2]);
  assert.deepEqual(received[1], received[0]);
  assert.deepEqual(received[2], received[0]);
});

test('a disconnected client is dropped and the others and the game continue', TEST_OPTIONS, async (t) => {
  const { app, clock, connect, port } = await startFixture(t);
  app.startNewGame();
  const [stays, leaves, alsoStays] = [await connect(), await connect(), await connect()];
  await Promise.all([stays, leaves, alsoStays].map((client) => client.waitForFrames(2)));
  assert.equal(app.streamClientCount(), 3);

  leaves.destroy();
  await untilClientCount(app, 2);
  clock.tick();

  const [first, second] = await Promise.all([stays, alsoStays].map((client) => client.waitForFrames(4)));
  assert.equal(first[2].data.tick, 1);
  assert.deepEqual(second, first);
  assert.equal(leaves.frames.length, 2);
  assert.equal(app.getState().tick, 1);
  assert.equal((await getState(port)).status, 'running');
});

test('a malformed request target answers 404 with a fixed body and the game and stream keep running', TEST_OPTIONS, async (t) => {
  const { app, clock, connect, port } = await startFixture(t);
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  const reply = await rawExchange(port, 'GET //[ HTTP/1.1\r\nHost: x\r\n\r\n');

  assert.equal(reply.status, 404);
  assert.equal(reply.body, NOT_FOUND_BODY);
  clock.tick();
  const frames = await client.waitForFrames(4);
  assert.equal(frames[2].data.tick, 1);
  assert.equal(app.streamClientCount(), 1);
  assert.equal(app.getState().tick, 1);
});

test('an unknown route answers 404 with a fixed JSON body', TEST_OPTIONS, async (t) => {
  const { app, port } = await startFixture(t);
  const routes = [
    { method: 'GET', path: '/nope' },
    { method: 'GET', path: '/api/state/' },
    { method: 'GET', path: '/api/events-x' },
    { method: 'POST', path: '/api/state' },
    { method: 'POST', path: '/api/events' },
    { method: 'DELETE', path: '/api/state' },
  ];

  for (const route of routes) {
    const reply = await requestText(port, route);
    const label = `${route.method} ${route.path}`;
    assert.equal(reply.status, 404, label);
    assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE, label);
    assert.equal(reply.body, NOT_FOUND_BODY, label);
  }

  assert.equal(app.getState().status, 'ready');
  assert.equal(app.getState().tick, 0);
  assert.equal(app.streamClientCount(), 0);
});

test('startNewGame starts a running game at tick 0 and broadcasts it, also as a restart', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([0, 0, 209.5 / 397]);
  const { app, clock, connect } = await startFixture(t, { random });
  const client = await connect();
  await client.waitForFrames(2);

  const started = app.startNewGame();

  assert.equal(started.status, 'running');
  assert.equal(started.tick, 0);
  assert.equal(started.score, 0);
  assert.deepEqual(app.getState(), started);
  let frames = await client.waitForFrames(4);
  assert.deepEqual(frames.slice(2), [snakeFrame(0, 'running', 0, START_SNAKE, 0), mouseFrame(0, 0, 0)]);

  clock.tick();
  clock.tick();
  assert.equal(app.getState().tick, 2);
  const restarted = app.startNewGame();

  assert.equal(restarted.tick, 0);
  assert.equal(restarted.status, 'running');
  assert.deepEqual(restarted.snake, START_SNAKE);
  frames = await client.waitForFrames(10);
  assert.deepEqual(frames.slice(8), [snakeFrame(0, 'running', 0, START_SNAKE, 0), mouseFrame(0, 12, 10)]);
  assert.equal(random.calls, 3);
});

test('close stops the tick, ends the stream clients and closes the server', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  await app.close();

  assert.deepEqual(clock.cleared, ['handle-1']);
  await client.closed;
  assert.equal(app.server.listening, false);
  assert.equal(app.streamClientCount(), 0);
  await app.close();
});

test('the app schedules its tick with the configured interval', () => {
  for (const tickMs of [40, 150, 2500]) {
    const clock = manualClock();

    const app = createGameApp({ tickMs, random: () => 0, clock });

    assert.equal(clock.intervals.length, 1);
    assert.equal(clock.intervals[0].ms, tickMs);
    assert.equal(app.getState().status, 'ready');
  }
});

// ================================================================ B4: Max Score (bestScore)

const MOUSE_AT_12_10 = 209.5 / 397;
const MOUSE_AT_11_10 = 208.5 / 397;
const MOUSE_AT_12_10_AFTER_ONE_EAT = 208.5 / 396;
const FIRST_FREE_CELL = 0;

function bestScoreOf(frame) {
  return frame.data.bestScore;
}

function snakeFramesOf(frames) {
  return frames.filter((frame) => frame.event === 'snake');
}

// Random script: app creation, first game's mouse at (12,10), the mouse drawn after the first eat.
async function startFixtureWithOneMouseEaten(t, extraRandomValues = []) {
  const random = scriptedRandom([FIRST_FREE_CELL, MOUSE_AT_12_10, FIRST_FREE_CELL, ...extraRandomValues]);
  const fixture = await startFixture(t, { random });
  fixture.app.startNewGame();
  fixture.clock.tick();
  fixture.clock.tick();
  assert.equal(fixture.app.getState().score, 1);
  return fixture;
}

test('the snake frame of the tick that eats the mouse already carries the new score as bestScore', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([FIRST_FREE_CELL, MOUSE_AT_12_10, FIRST_FREE_CELL]);
  const { app, clock, connect } = await startFixture(t, { random });
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  clock.tick();
  clock.tick();
  const frames = await client.waitForFrames(6);

  const snakes = snakeFramesOf(frames);
  assert.deepEqual(snakes.map((frame) => [frame.data.tick, frame.data.score, bestScoreOf(frame)]), [
    [0, 0, 0],
    [1, 0, 0],
    [2, 1, 1],
  ]);
});

test('startNewGame after a scored game keeps bestScore in the frame while score is 0', TEST_OPTIONS, async (t) => {
  const { app, connect } = await startFixtureWithOneMouseEaten(t, [FIRST_FREE_CELL]);
  const client = await connect();
  await client.waitForFrames(2);

  app.startNewGame();
  const frames = await client.waitForFrames(4);

  const restart = snakeFramesOf(frames).at(-1);
  assert.equal(restart.data.tick, 0);
  assert.equal(restart.data.score, 0);
  assert.equal(bestScoreOf(restart), 1);
});

test('POST /api/game after a scored game keeps bestScore in the frame while score is 0', TEST_OPTIONS, async (t) => {
  const { port, connect } = await startFixtureWithOneMouseEaten(t, [FIRST_FREE_CELL]);
  const client = await connect();
  await client.waitForFrames(2);

  const reply = await requestText(port, { method: 'POST', path: '/api/game' });
  const frames = await client.waitForFrames(4);

  assert.equal(reply.status, 200);
  const restart = snakeFramesOf(frames).at(-1);
  assert.equal(restart.data.tick, 0);
  assert.equal(restart.data.score, 0);
  assert.equal(bestScoreOf(restart), 1);
});

test('a later game that scores 1 while bestScore is 2 keeps bestScore 2', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([
    FIRST_FREE_CELL,
    MOUSE_AT_11_10,
    MOUSE_AT_12_10_AFTER_ONE_EAT,
    FIRST_FREE_CELL,
    MOUSE_AT_11_10,
    FIRST_FREE_CELL,
  ]);
  const { app, clock, connect } = await startFixture(t, { random });
  const client = await connect();
  await client.waitForFrames(2);
  app.startNewGame();
  clock.tick();
  clock.tick();
  assert.equal(app.getState().score, 2);

  app.startNewGame();
  clock.tick();
  assert.equal(app.getState().score, 1);
  const frames = await client.waitForFrames(2 * 6);

  const snakes = snakeFramesOf(frames);
  assert.equal(snakes.at(-1).data.score, 1);
  assert.deepEqual(snakes.map(bestScoreOf), [0, 0, 1, 2, 2, 2]);
});

test('two stream clients receive the same bestScore', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([FIRST_FREE_CELL, MOUSE_AT_12_10, FIRST_FREE_CELL]);
  const { app, clock, connect } = await startFixture(t, { random });
  app.startNewGame();
  const clients = [await connect(), await connect()];
  await untilClientCount(app, 2);

  clock.tick();
  clock.tick();
  const [first, second] = await Promise.all(clients.map((client) => client.waitForFrames(6)));

  assert.equal(bestScoreOf(snakeFramesOf(first).at(-1)), 1);
  assert.deepEqual(snakeFramesOf(second).map(bestScoreOf), snakeFramesOf(first).map(bestScoreOf));
});

test('a client that connects after scoring gets the current bestScore in its first frame', TEST_OPTIONS, async (t) => {
  const { app, connect } = await startFixtureWithOneMouseEaten(t, [FIRST_FREE_CELL]);
  app.startNewGame();

  const client = await connect();
  const [first] = await client.waitForFrames(2);

  assert.equal(first.event, 'snake');
  assert.equal(first.data.score, 0);
  assert.equal(bestScoreOf(first), 1);
});

test('the first frame of a fresh app has bestScore 0', TEST_OPTIONS, async (t) => {
  const { connect } = await startFixture(t);

  const client = await connect();
  const [first] = await client.waitForFrames(2);

  assert.equal(first.event, 'snake');
  assert.equal(bestScoreOf(first), 0);
});

test('each app instance starts its bestScore at 0, so no module state is shared', TEST_OPTIONS, async (t) => {
  const scored = await startFixtureWithOneMouseEaten(t);
  const fresh = await startFixture(t);

  const scoredClient = await scored.connect();
  const freshClient = await fresh.connect();
  const [scoredFirst] = await scoredClient.waitForFrames(2);
  const [freshFirst] = await freshClient.waitForFrames(2);

  assert.equal(bestScoreOf(scoredFirst), 1);
  assert.equal(bestScoreOf(freshFirst), 0);
});

test('GET /api/state carries no bestScore key after a game has scored', TEST_OPTIONS, async (t) => {
  const { port } = await startFixtureWithOneMouseEaten(t);

  const state = await getState(port);

  assert.equal(state.score, 1);
  assert.equal(Object.hasOwn(state, 'bestScore'), false);
});

test('the POST /api/game answer carries no bestScore key after a game has scored', TEST_OPTIONS, async (t) => {
  const { port } = await startFixtureWithOneMouseEaten(t, [FIRST_FREE_CELL]);

  const reply = await requestText(port, { method: 'POST', path: '/api/game' });

  assert.equal(reply.status, 200);
  const answered = JSON.parse(reply.body);
  assert.equal(answered.score, 0);
  assert.equal(Object.hasOwn(answered, 'bestScore'), false);
});

// ================================================================ B6: poisonous mouse

const CHANCE_HIT = 0;
// Index of (14, 10) among the valid poison cells after the first tick of the default game (mouse on (0, 0)).
const POISON_AT_14_10 = 198.5 / 374;
const FIRST_VALID_POISON_CELL = { x: 1, y: 0 };

function mouseFramesOf(frames) {
  return frames.filter((frame) => frame.event === 'mouse');
}

function postDirection(port, direction) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ direction });
    const request = http.request({
      host: HOST,
      port,
      method: 'POST',
      path: '/api/direction',
      agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    });
    request.on('error', reject);
    request.on('response', (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        text += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode, body: text }));
    });
    request.end(body);
  });
}

test('the mouse event carries the poison as {x, y} without ticksLeft once a poison spawns', TEST_OPTIONS, async (t) => {
  const poisonRandom = scriptedRandom([CHANCE_HIT, 0]);
  const { app, clock, connect } = await startFixture(t, { poisonRandom });
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  clock.tick();
  const frames = await client.waitForFrames(4);

  assert.deepEqual(frames[1], mouseFrame(0, 0, 0, null));
  assert.deepEqual(frames[3], mouseFrame(1, 0, 0, FIRST_VALID_POISON_CELL));
  assert.deepEqual(Object.keys(frames[3].data.poison), ['x', 'y']);
  assert.equal(app.getState().poison.ticksLeft, 30);
  assert.equal(poisonRandom.calls, 2);
});

test('the over frame after a poison death is sent once with the poison still shown', TEST_OPTIONS, async (t) => {
  const poisonRandom = scriptedRandom([CHANCE_HIT, POISON_AT_14_10]);
  const { app, clock, connect } = await startFixture(t, { poisonRandom });
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  for (let tickNumber = 1; tickNumber <= 4; tickNumber += 1) {
    clock.tick();
  }
  assert.deepEqual(app.getState().poison, { x: 14, y: 10, ticksLeft: 28 });
  clock.tick();
  clock.tick();
  app.startNewGame();
  const frames = await client.waitForFrames(12);

  const overFrames = snakeFramesOf(frames).filter((frame) => frame.data.status === 'over');
  assert.equal(overFrames.length, 1);
  assert.equal(overFrames[0].data.tick, 4);
  assert.equal(overFrames[0].data.score, 0);
  assert.deepEqual(overFrames[0].data.segments[0], { x: 13, y: 10 });
  const mouseFrames = mouseFramesOf(frames);
  assert.deepEqual(mouseFrames[4], mouseFrame(4, 0, 0, { x: 14, y: 10 }));
  assert.deepEqual(frames.slice(10), [snakeFrame(0, 'running', 0, START_SNAKE, 0), mouseFrame(0, 0, 0, null)]);
});

test('GET /api/state, POST /api/direction and POST /api/game answers have no poison key while a poison exists', TEST_OPTIONS, async (t) => {
  const poisonRandom = scriptedRandom([CHANCE_HIT, 0]);
  const { app, clock, port } = await startFixture(t, { poisonRandom });
  app.startNewGame();
  clock.tick();
  assert.notEqual(app.getState().poison, null);

  const state = await getState(port);
  const direction = await postDirection(port, 'up');
  const restart = await requestText(port, { method: 'POST', path: '/api/game' });

  assert.equal(Object.hasOwn(state, 'poison'), false);
  assert.deepEqual(Object.keys(state), ['status', 'tick', 'score', 'direction', 'snake', 'mouse']);
  assert.equal(direction.status, 200);
  assert.equal(Object.hasOwn(JSON.parse(direction.body), 'poison'), false);
  assert.equal(JSON.parse(direction.body).direction, 'up');
  assert.equal(restart.status, 200);
  assert.equal(Object.hasOwn(JSON.parse(restart.body), 'poison'), false);
  assert.deepEqual(Object.keys(JSON.parse(restart.body)), ['status', 'tick', 'score', 'direction', 'snake', 'mouse']);
});

test('without poisonRandom the app never shows a poison on the stream or in its state', TEST_OPTIONS, async (t) => {
  const { app, clock, connect } = await startFixture(t);
  app.startNewGame();
  const client = await connect();
  await client.waitForFrames(2);

  for (let tickNumber = 1; tickNumber <= 5; tickNumber += 1) {
    clock.tick();
  }
  const frames = await client.waitForFrames(12);

  assert.equal(mouseFramesOf(frames).length, 6);
  assert.deepEqual(mouseFramesOf(frames).map((frame) => frame.data.poison), [null, null, null, null, null, null]);
  assert.equal(app.getState().poison, null);
});

// ================================================================ B7: persisted best score

function recordingBestScoreStore() {
  const store = { saved: [], settledCalls: 0 };
  store.save = (bestScore) => store.saved.push(bestScore);
  store.settled = async () => {
    store.settledCalls += 1;
  };
  return store;
}

test('the first frame carries initialBestScore and a lower game score keeps it without a save', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([FIRST_FREE_CELL, MOUSE_AT_12_10, FIRST_FREE_CELL]);
  const bestScoreStore = recordingBestScoreStore();
  const { app, clock, connect } = await startFixture(t, { random, initialBestScore: 5, bestScoreStore });
  const client = await connect();
  const [firstSnake] = snakeFramesOf(await client.waitForFrames(2));
  assert.equal(bestScoreOf(firstSnake), 5);

  app.startNewGame();
  clock.tick();
  clock.tick();
  const frames = await client.waitForFrames(4 * 2);

  assert.equal(app.getState().score, 1);
  assert.deepEqual(snakeFramesOf(frames).map(bestScoreOf), [5, 5, 5, 5]);
  assert.deepEqual(bestScoreStore.saved, []);
});

test('the store saves only when the best score rises, never for repeated or lower scores', TEST_OPTIONS, async (t) => {
  const random = scriptedRandom([
    FIRST_FREE_CELL,
    MOUSE_AT_11_10,
    MOUSE_AT_12_10_AFTER_ONE_EAT,
    FIRST_FREE_CELL,
    MOUSE_AT_11_10,
    FIRST_FREE_CELL,
  ]);
  const bestScoreStore = recordingBestScoreStore();
  const { app, clock } = await startFixture(t, { random, bestScoreStore });
  app.startNewGame();
  clock.tick();
  clock.tick();
  assert.equal(app.getState().score, 2);

  app.startNewGame();
  clock.tick();
  assert.equal(app.getState().score, 1);

  assert.deepEqual(bestScoreStore.saved, [1, 2]);
});

test('close waits for the best score store to settle', TEST_OPTIONS, async () => {
  const bestScoreStore = recordingBestScoreStore();
  const app = createGameApp({ tickMs: 150, random: () => 0, clock: manualClock(), bestScoreStore });
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));

  await app.close();

  assert.equal(bestScoreStore.settledCalls, 1);
});

test('requests the maze app handles go to it, and closing the game app closes it', TEST_OPTIONS, async () => {
  const handled = [];
  const maze = {
    closed: false,
    handles: (path) => path.startsWith('/api/maze/'),
    handle: (request, response, path) => {
      handled.push([request.method, path]);
      response.writeHead(204).end();
    },
    close: async () => {
      maze.closed = true;
    },
  };
  const app = createGameApp({ tickMs: 150, random: () => 0, clock: manualClock(), maze });
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  const { port } = app.server.address();

  const reply = await requestText(port, { method: 'POST', path: '/api/maze/game?x=1' });
  const other = await requestText(port, { path: '/api/nothing' });
  await app.close();

  assert.equal(reply.status, 204);
  assert.deepEqual(handled, [['POST', '/api/maze/game']]);
  assert.equal(other.status, 404);
  assert.equal(maze.closed, true);
});
