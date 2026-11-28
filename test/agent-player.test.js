import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { playRun, runCli } from '../agent/player.js';
import { createGameApp } from '../src/game-app.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 15_000 };
const FAKE_KEY = 'fake-test-key-not-real';
const KEY_VARIABLE = 'JEV_MAF_LAB';
const FAILURE_REASONS = ['late', 'timeout', 'http-error', 'network-error', 'invalid-answer', 'missing-key', 'invalid-state'];
const CLIENT_REASONS = FAILURE_REASONS.slice(1);
const ZERO_COUNTS_LINE =
  'jev decisions: 0, applied: 0, failures: 0 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 0, invalid-state 0)';
const CONFIG_NAMES = ['GAME_URL', 'JEV_BASE_URL', 'JEV_MODEL', 'JEV_TIMEOUT_MS', 'LIVES'];
const SCRIPT_SCORES = [3, 0, 5, 1, 2, 0, 4, 1, 0, 5];
const SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

// ---------------------------------------------------------------- waiting

function createWaiters() {
  let waiting = [];
  return {
    notify() {
      const pending = waiting;
      waiting = [];
      pending.forEach((check) => check());
    },
    until(predicate) {
      return new Promise((resolve) => {
        const check = () => (predicate() ? resolve() : waiting.push(check));
        check();
      });
    },
  };
}

function trackRequest(request, response, entries, waiters) {
  const entry = {
    method: request.method,
    path: request.url,
    headers: request.headers,
    body: '',
    finished: false,
    closed: false,
  };
  entries.push(entry);
  response.on('finish', () => {
    entry.finished = true;
    waiters.notify();
  });
  response.on('close', () => {
    entry.closed = true;
    waiters.notify();
  });
  waiters.notify();
  return entry;
}

function closeServerAfter(t, server) {
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, HOST, resolve));
}

function sendJson(response, status, body = '{}', onDone) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(body, onDone);
}

// ---------------------------------------------------------------- frames

function frameText(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function snakeData(overrides = {}) {
  return { tick: 0, status: 'running', score: 0, direction: 'right', segments: SNAKE, ...overrides };
}

function mouseData(overrides = {}) {
  return { tick: 0, x: 3, y: 4, ...overrides };
}

function tickText(tick, { mouse = {}, ...snake } = {}) {
  return frameText('snake', snakeData({ tick, ...snake })) + frameText('mouse', mouseData({ tick, ...mouse }));
}

const overText = (tick, score) => tickText(tick, { status: 'over', score });

// ---------------------------------------------------------------- fake game server

function openStreamWith(initialText) {
  return ({ fake, response }) => {
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.flushHeaders();
    response.on('error', () => {});
    fake.stream = response;
    if (initialText !== '') response.write(initialText);
  };
}

const openStream = openStreamWith(tickText(0, { status: 'ready' }));
const answerOk = ({ response }) => sendJson(response, 200);

async function startFakeGame(t, overrides = {}) {
  const entries = [];
  const waiters = createWaiters();
  const handlers = { events: openStream, game: answerOk, direction: answerOk, ...overrides };
  const routes = { 'GET /api/events': 'events', 'POST /api/game': 'game', 'POST /api/direction': 'direction' };
  const fake = {
    entries,
    held: [],
    stream: null,
    until: waiters.until,
    write: (text) => new Promise((resolve) => fake.stream.write(text, () => resolve())),
    endStream: () => fake.stream.end(),
    count: (request) => entries.filter((entry) => `${entry.method} ${entry.path}` === request).length,
    directions: () =>
      entries
        .filter((entry) => entry.path === '/api/direction' && entry.bodyDone)
        .map((entry) => JSON.parse(entry.body).direction),
  };
  const server = http.createServer((request, response) => {
    const entry = trackRequest(request, response, entries, waiters);
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      entry.body += chunk;
    });
    request.on('end', () => {
      entry.bodyDone = true;
      waiters.notify();
      const route = routes[`${entry.method} ${entry.path}`];
      if (route === undefined) sendJson(response, 404, '{"error":"not-found"}');
      else handlers[route]({ fake, entry, response });
    });
  });
  closeServerAfter(t, server);
  await listen(server);
  fake.url = `http://${HOST}:${server.address().port}`;
  return fake;
}

// A game whose POST /api/game broadcasts tick 0 first and answers afterwards, like the real server.
function startManualGame(t, overrides = {}) {
  return startFakeGame(t, {
    game: ({ fake, response }) => {
      fake.write(tickText(0));
      sendJson(response, 200);
    },
    ...overrides,
  });
}

// A game with known scores, paced on the direction answer: the next frame follows each answered POST.
async function startScriptedGame(t, { scores = SCRIPT_SCORES, runningTicks = 2, overrides = {} } = {}) {
  let life = -1;
  let cursor = 0;
  let fake;
  const framesOf = (score) => [
    ...Array.from({ length: runningTicks }, (_, tick) => tickText(tick)),
    overText(runningTicks, score),
  ];
  const advance = () => {
    const frames = framesOf(scores[life]);
    return cursor < frames.length ? fake.write(frames[cursor++]) : undefined;
  };
  fake = await startFakeGame(t, {
    game: ({ response }) => {
      life += 1;
      cursor = 0;
      advance();
      sendJson(response, 200);
    },
    direction: ({ response }) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{}', advance);
    },
    ...overrides,
  });
  fake.advance = advance;
  return fake;
}

async function closedPort() {
  const server = http.createServer();
  await listen(server);
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// ---------------------------------------------------------------- real game server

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

async function startRealGame(t) {
  const clock = manualClock();
  const app = createGameApp({ tickMs: 150, random: () => 0, clock });
  const entries = [];
  const waiters = createWaiters();
  app.server.on('request', (request, response) => trackRequest(request, response, entries, waiters));
  await listen(app.server);
  t.after(async () => {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  });
  return {
    app,
    clock,
    entries,
    until: waiters.until,
    url: `http://${HOST}:${app.server.address().port}`,
    count: (request) => entries.filter((entry) => `${entry.method} ${entry.path}` === request).length,
    finishedDirectionPosts: () =>
      entries.filter((entry) => entry.path === '/api/direction' && entry.finished).length,
  };
}

// Answers every Jev call with the scripted direction, waits for its POST to be answered, then ticks the clock.
async function driveRealGame({ game, jev, run, answers }) {
  const snapshots = [];
  const finished = run.then(() => 'finished');
  let answered = 0;
  for (;;) {
    const next = await Promise.race([finished, jev.waitForCalls(answered + 1).then(() => 'call')]);
    if (next === 'finished') return snapshots;
    snapshots.push(structuredClone(game.app.getState()));
    jev.release(answered, ok(answers[answered] ?? 'right'));
    answered += 1;
    await game.until(() => game.finishedDirectionPosts() >= answered);
    game.clock.tick();
  }
}

async function playRealGame(t, { lives, answers = [] }) {
  const game = await startRealGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives, jev });
  const snapshots = await driveRealGame({ game, jev, run, answers });
  return { game, jev, snapshots, result: await run };
}

// ---------------------------------------------------------------- fake Jev

const ok = (direction) => ({
  ok: true,
  direction,
  confidence: 0.5,
  model: 'jev-latest',
  usage: { inputTokens: 1, outputTokens: 1 },
});

const failed = (reason) => ({ ok: false, reason });

function createFakeJev({ answer } = {}) {
  const calls = [];
  const waiters = createWaiters();
  return {
    calls,
    chooseDirection(state) {
      const call = { state, index: calls.length };
      call.promise = new Promise((resolve, reject) => {
        call.resolve = resolve;
        call.reject = reject;
      });
      calls.push(call);
      waiters.notify();
      const scripted = answer?.(state, call.index);
      if (scripted !== undefined) call.resolve(scripted);
      return call.promise;
    },
    release: (index, result) => calls[index].resolve(result),
    waitForCalls: (count) => waiters.until(() => calls.length >= count),
  };
}

function choiceBody(choice) {
  return JSON.stringify({
    model: 'jev-latest',
    answers: { direction: { type: 'choice', choice, confidence: 0.9 } },
    usage: { input_tokens: 10, output_tokens: 2 },
  });
}

async function startFakeJevServer(t, { respond = ({ response }) => sendJson(response, 200, choiceBody('right')) } = {}) {
  const requests = [];
  const waiters = createWaiters();
  const server = http.createServer((request, response) => {
    const entry = trackRequest(request, response, requests, waiters);
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      entry.body += chunk;
    });
    request.on('end', () => respond({ entry, response }));
  });
  closeServerAfter(t, server);
  await listen(server);
  return { requests, until: waiters.until, url: `http://${HOST}:${server.address().port}` };
}

// ---------------------------------------------------------------- assertions and CLI helpers

function sumOf(numbers) {
  return numbers.reduce((sum, number) => sum + number, 0);
}

function assertCounts(summary, { applied = 0, ...reasons }) {
  const failureReasons = Object.fromEntries(FAILURE_REASONS.map((reason) => [reason, reasons[reason] ?? 0]));
  const failures = sumOf(Object.values(failureReasons));
  assert.deepEqual(Object.keys(summary.failureReasons), FAILURE_REASONS);
  assert.equal(summary.failures, sumOf(Object.values(summary.failureReasons)));
  assert.equal(summary.decisions, summary.applied + summary.failures);
  assert.deepEqual(
    { decisions: summary.decisions, applied: summary.applied, failures: summary.failures, failureReasons: summary.failureReasons },
    { decisions: applied + failures, applied, failures, failureReasons },
  );
}

function assertNoLives(summary) {
  assert.deepEqual(summary.scores, []);
  assert.equal(summary.best, 0);
  assert.equal(summary.total, 0);
}

function cliEnv(game, jev, extra = {}) {
  return { GAME_URL: game.url, JEV_BASE_URL: jev.url, [KEY_VARIABLE]: FAKE_KEY, ...extra };
}

async function runCliCapturingLines(env) {
  const lines = [];
  const code = await runCli({ env, log: (line) => lines.push(line) });
  return { code, lines };
}

function recordingEnv(values, { onGet = () => {} } = {}) {
  const record = { gets: [], traps: [] };
  const trap = (name) => (...args) => {
    record.traps.push(name);
    return Reflect[name](...args);
  };
  const env = new Proxy(
    { ...values },
    {
      get(target, name) {
        record.gets.push(String(name));
        onGet(String(name));
        return target[name];
      },
      has: trap('has'),
      ownKeys: trap('ownKeys'),
      getOwnPropertyDescriptor: trap('getOwnPropertyDescriptor'),
      getPrototypeOf: trap('getPrototypeOf'),
      set: trap('set'),
      defineProperty: trap('defineProperty'),
      deleteProperty: trap('deleteProperty'),
    },
  );
  return { env, record };
}

function interceptJevFetch(t, jevUrl, answerFor) {
  const realFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = (input, init) => {
    if (!String(input).startsWith(jevUrl)) return realFetch(input, init);
    requests.push({ url: String(input), init });
    return answerFor(requests.length - 1, init);
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  return requests;
}

function stubGameFetch({ eventsText = '', eventsStatus = 200, gameStatus = 200 } = {}) {
  return async (url) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/events') return new Response(eventsText, { status: eventsStatus });
    return new Response('{}', { status: pathname === '/api/game' ? gameStatus : 200 });
  };
}

async function playWithStubbedStream(eventsText) {
  const jev = createFakeJev();
  const result = await playRun({ gameUrl: 'http://127.0.0.1:1', lives: 1, jev, fetch: stubGameFetch({ eventsText }) });
  return { result, jev };
}

// ================================================================ AC1, AC2, AC3 with the real game app

test('AC1: the agent sends exactly one GET /api/events, one POST /api/game and POST /api/direction, nothing else', TEST_OPTIONS, async (t) => {
  const { game, jev } = await playRealGame(t, { lives: 1 });

  const requests = game.entries.map((entry) => `${entry.method} ${entry.path}`);

  assert.deepEqual([...new Set(requests)].sort(), ['GET /api/events', 'POST /api/direction', 'POST /api/game']);
  assert.equal(requests[0], 'GET /api/events');
  assert.equal(requests[1], 'POST /api/game');
  assert.equal(game.count('GET /api/events'), 1);
  assert.equal(game.count('POST /api/game'), 1);
  assert.equal(game.count('POST /api/direction'), jev.calls.length);
});

test('AC1: the state sent to Jev equals the game state of that tick as streamed', TEST_OPTIONS, async (t) => {
  const { jev, snapshots } = await playRealGame(t, { lives: 1 });

  assert.ok(snapshots.length > 1);
  snapshots.forEach((snapshot, index) => {
    const { state } = jev.calls[index];
    assert.deepEqual(
      [state.snakeLength, state.snakeParts],
      [snapshot.snake.length, snapshot.snake.map(({ x, y }) => `${x},${y} ${x - snapshot.snake[0].x},${y - snapshot.snake[0].y}`)],
    );
    assert.deepEqual(state.mouse, snapshot.mouse);
    assert.equal(state.direction, snapshot.direction);
    assert.equal(state.score, snapshot.score);
  });
});

test('AC1: positions come only from the stream, so a stream that differs from any default is used as given', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const segments = [
    { x: 5, y: 5 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ];
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1, { segments, direction: 'right', score: 2, mouse: { x: 17, y: 2 } }));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(2, 2));
  await run;

  assert.deepEqual([jev.calls[1].state.snakeLength, jev.calls[1].state.snakeParts], [3, ['5,5 0,0', '4,5 -1,0', '3,5 -2,0']]);
  assert.deepEqual(jev.calls[1].state.mouse, { x: 17, y: 2 });
  assert.equal(jev.calls[1].state.score, 2);
  assert.equal(game.count('GET /api/state'), 0);
});

test('AC2: each running tick asks Jev once and the game direction follows the scripted answers tick by tick', TEST_OPTIONS, async (t) => {
  const answers = ['up', 'up', 'right', 'right', 'right'];

  const { jev, snapshots, result } = await playRealGame(t, { lives: 1, answers });

  assert.equal(result.ok, true);
  assert.equal(jev.calls.length, snapshots.length);
  assert.equal(jev.calls[0].state.direction, 'right');
  answers.forEach((answer, index) => {
    assert.equal(jev.calls[index + 1].state.direction, answer, `direction after answer ${index}`);
  });
  assert.equal(jev.calls[1].state.snakeParts[0], '10,9 0,0');
  assert.equal(jev.calls[2].state.snakeParts[0], '10,8 0,0');
  assert.equal(jev.calls[3].state.snakeParts[0], '11,8 0,0');
  assertCounts(result.summary, { applied: jev.calls.length });
});

test('AC2: an answer equal to the current direction is still posted and counted applied', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  assert.equal(jev.calls[0].state.direction, 'right');
  jev.release(0, ok('right'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 0));
  const result = await run;

  assert.deepEqual(game.directions(), ['right']);
  assertCounts(result.summary, { applied: 1 });
});

test('AC2: the direction POST carries the JSON content type and a body with only the direction', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('down'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 0));
  await run;

  const post = game.entries.find((entry) => entry.path === '/api/direction');
  assert.equal(post.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(post.body), { direction: 'down' });
});

test('AC2: direction POSTs are sent one at a time in queue order', TEST_OPTIONS, async (t) => {
  let held = false;
  const game = await startManualGame(t, {
    direction: ({ fake, response }) => {
      if (held) return sendJson(response, 200);
      held = true;
      return fake.held.push(response);
    },
  });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  const barrier = await fetch(new URL('/barrier', game.url));
  await barrier.arrayBuffer();

  assert.deepEqual(game.directions(), ['left']);

  sendJson(game.held[0], 200);
  await game.until(() => game.directions().length === 2);
  const [first, second] = game.entries.filter((entry) => entry.path === '/api/direction');
  assert.equal(first.finished || first.closed, true);
  assert.deepEqual(game.directions(), ['left', 'up']);
  assert.equal(second.method, 'POST');
  await game.write(overText(2, 0));
  const result = await run;

  assertCounts(result.summary, { applied: 2 });
});

test('AC3: a run plays exactly the configured number of lives and stops after the last one', TEST_OPTIONS, async (t) => {
  const { game, jev, result } = await playRealGame(t, { lives: 10 });
  const eventsEntry = game.entries[0];
  await game.until(() => eventsEntry.closed);
  const requestCount = game.entries.length;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, Array(10).fill(0));
  assert.equal(game.count('POST /api/game'), 10);
  assert.equal(game.count('GET /api/events'), 1);
  assert.equal(game.count('POST /api/direction'), jev.calls.length);
  assert.equal(requestCount, 1 + 10 + jev.calls.length);
  assert.equal(game.app.getState().status, 'over');
  assert.equal(game.entries.at(-1).path, '/api/direction');
  assertCounts(result.summary, { applied: jev.calls.length });
});

test('AC3: a run of one life stops after it', TEST_OPTIONS, async (t) => {
  const { game, result } = await playRealGame(t, { lives: 1 });

  assert.equal(result.ok, true);
  assert.equal(result.summary.scores.length, 1);
  assert.equal(game.count('POST /api/game'), 1);
});

test('AC3: the life starts at tick 0 even when the POST response is still unanswered', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, {
    game: ({ fake, response }) => {
      fake.held.push(response);
      fake.write(tickText(0));
    },
  });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);

  assert.equal(game.held.length, 1);
  assert.equal(game.directions().length, 0);

  sendJson(game.held[0], 200);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 3));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [3]);
  assert.equal(jev.calls.length, 1);
  assertCounts(result.summary, { applied: 1 });
});

test('AC3: the life starts when tick 0 arrives after the POST response, and the connect-time ready frame starts nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, {
    game: ({ fake, response }) => sendJson(response, 200, '{}', () => fake.write(tickText(0))),
  });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);

  assert.equal(jev.calls.length, 1);

  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 4));
  const result = await run;

  assert.deepEqual(result.summary.scores, [4]);
  assertCounts(result.summary, { applied: 1 });
});

test('B6: mouse frames that carry a poison and a game over by poison are played as a normal life', TEST_OPTIONS, async (t) => {
  const poison = { x: 15, y: 2 };
  const game = await startFakeGame(t, {
    game: ({ fake, response }) => {
      fake.write(tickText(0, { mouse: { poison: null } }));
      sendJson(response, 200);
    },
  });
  const jev = createFakeJev({ answer: () => ok('up') });
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await game.until(() => game.directions().length === 1);

  await game.write(tickText(1, { mouse: { poison } }));
  await game.until(() => game.directions().length === 2);
  await game.write(tickText(2, { status: 'over', score: 2, mouse: { poison } }));
  const result = await run;

  assert.equal(result.ok, true);
  assert.equal(result.reason, undefined);
  assert.deepEqual(result.summary.scores, [2]);
  assert.equal(jev.calls.length, 2);
  assert.equal(game.count('POST /api/game'), 1);
  assertCounts(result.summary, { applied: 2 });
});

test('B8: the Jev state carries poison and poisonFromHead, null when the mouse frame has no poison', TEST_OPTIONS, async (t) => {
  const poison = { x: 15, y: 2 };
  const game = await startFakeGame(t, {
    game: ({ fake, response }) => {
      fake.write(tickText(0, { mouse: { poison: null } }));
      sendJson(response, 200);
    },
  });
  const jev = createFakeJev({ answer: () => ok('up') });
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1, { mouse: { poison } }));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(2, 2));
  await run;

  assert.equal(jev.calls[0].state.poison, null);
  assert.equal(jev.calls[0].state.poisonFromHead, null);
  assert.deepEqual(jev.calls[1].state.poison, poison);
  assert.deepEqual(jev.calls[1].state.poisonFromHead, {
    dx: 5,
    dy: -8,
    text: 'from the head, the poisonous mouse is 8 cells up and 5 cells right',
  });
});

const BAD_POISONS = [
  ['a string', 'x'],
  ['a number', 7],
  ['a cell with a string x', { x: '1', y: 2 }],
  ['a cell with a fractional x', { x: 1.5, y: 2 }],
];

for (const [name, poison] of BAD_POISONS) {
  test(`B8: a mouse poison that is ${name} ends the run with bad-stream`, TEST_OPTIONS, async () => {
    const text = frameText('snake', snakeData()) + frameText('mouse', mouseData({ poison }));

    const { result, jev } = await playWithStubbedStream(text);

    assert.equal(result.ok, false);
    assert.equal(result.reason, 'bad-stream');
    assert.equal(jev.calls.length, 0);
  });
}

for (const [name, mouse] of [['absent', {}], ['null', { poison: null }], ['an integer cell', { poison: { x: 1, y: 2 } }]]) {
  test(`B8: a mouse poison that is ${name} is accepted by the validation`, TEST_OPTIONS, async () => {
    const text = frameText('snake', snakeData({ status: 'ready' })) + frameText('mouse', mouseData(mouse));

    const { result } = await playWithStubbedStream(text);

    assert.equal(result.reason, 'stream-ended');
  });
}

test('AC3: frames of an earlier game read before the life starts (over, or running after tick 0) are ignored', TEST_OPTIONS, async (t) => {
  const stale = overText(7, 9) + tickText(5);
  const game = await startManualGame(t, { events: openStreamWith(stale) });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);

  assert.equal(jev.calls.length, 1);
  assert.equal(jev.calls[0].state.score, 0);

  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 3));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [3]);
});

test('AC3: a POST /api/game that answers 500 after the life started ends the run with bad-response', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, {
    game: ({ fake, response }) => {
      fake.write(tickText(0));
      sendJson(response, 500, '{"error":"raw server detail"}');
    },
  });
  const jev = createFakeJev();

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-response');
  assertNoLives(result.summary);
  assertCounts(result.summary, { late: jev.calls.length });
});

test('AC3: a trailing slash in the game URL is harmless', TEST_OPTIONS, async (t) => {
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 1 });
  const jev = createFakeJev({ answer: () => ok('up') });

  const result = await playRun({ gameUrl: `${game.url}/`, lives: 1, jev });

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [1]);
  assert.deepEqual(game.entries.map((entry) => `${entry.method} ${entry.path}`), [
    'GET /api/events',
    'POST /api/game',
    'POST /api/direction',
  ]);
});

// ================================================================ AC4 scripted game

test('AC4: the summary lists every life score, best, total and the exact Jev counts of a scripted game', TEST_OPTIONS, async (t) => {
  const directions = ['up', 'down', 'left', 'right'];
  const failing = {
    3: failed('timeout'),
    7: { ok: false, reason: 'http-error', status: 503 },
    10: failed('network-error'),
    12: failed('invalid-answer'),
    14: failed('missing-key'),
    16: failed('invalid-state'),
    18: { ok: true, direction: 'north' },
    19: null,
  };
  let game;
  const jev = createFakeJev({
    answer: (_state, index) => {
      if (!(index in failing)) return ok(directions[index % 4]);
      game.advance();
      return failing[index];
    },
  });
  game = await startScriptedGame(t);

  const result = await playRun({ gameUrl: game.url, lives: 10, jev });

  const expectedPosts = Array.from({ length: 20 }, (_, index) => directions[index % 4]).filter(
    (_, index) => !(index in failing),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, SCRIPT_SCORES);
  assert.equal(result.summary.best, 5);
  assert.equal(result.summary.total, 21);
  assertCounts(result.summary, {
    applied: 12,
    timeout: 1,
    'http-error': 1,
    'network-error': 1,
    'invalid-answer': 3,
    'missing-key': 1,
    'invalid-state': 1,
  });
  assert.equal(result.summary.decisions, 20);
  assert.equal(jev.calls.length, 20);
  assert.deepEqual(game.directions(), expectedPosts);
  assert.equal(game.count('POST /api/game'), 10);
});

test('AC4: the CLI prints each life score, best, total and the counts for a scripted game of 10 lives by default', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t);

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev));

  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'life 1: score 3',
    'life 2: score 0',
    'life 3: score 5',
    'life 4: score 1',
    'life 5: score 2',
    'life 6: score 0',
    'life 7: score 4',
    'life 8: score 1',
    'life 9: score 0',
    'life 10: score 5',
    'best: 5',
    'total: 21',
    'jev decisions: 20, applied: 20, failures: 0 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 0, invalid-state 0)',
  ]);
  assert.equal(jev.requests.length, 20);
});

test('AC4: the CLI prints the count of every failure reason that occurred', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1, 0, 2] });
  const answers = {
    1: () => new Response('boom', { status: 500 }),
    2: () => new Response('not json', { status: 200 }),
    3: () => Promise.reject(new TypeError('fetch failed')),
  };
  const sent = interceptJevFetch(t, jev.url, (index) => {
    if (!(index in answers)) return Promise.resolve(new Response(choiceBody('right'), { status: 200 }));
    game.advance();
    return Promise.resolve(answers[index]());
  });

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '3' }));

  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'life 1: score 1',
    'life 2: score 0',
    'life 3: score 2',
    'best: 2',
    'total: 3',
    'jev decisions: 6, applied: 3, failures: 3 (late 0, timeout 0, http-error 1, network-error 1, invalid-answer 1, missing-key 0, invalid-state 0)',
  ]);
  assert.equal(sent.length, 6);
  assert.equal(jev.requests.length, 0);
});

// ================================================================ AC5 failures and late answers

const MALFORMED_RESULTS = [
  ['undefined', undefined],
  ['null', null],
  ['a string', 'up'],
  ['an empty object', {}],
  ['ok true without a direction', { ok: true }],
  ['ok true with an unknown direction', { ok: true, direction: 'north' }],
  ['ok false without a reason', { ok: false }],
  ['ok false with the agent-only reason late', { ok: false, reason: 'late' }],
  ['ok false with an unknown reason', { ok: false, reason: 'weird' }],
];

async function playOneFailedTickThenOneApplied(t, firstResult) {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, firstResult);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(2, 1));
  return { game, jev, result: await run };
}

for (const reason of CLIENT_REASONS) {
  test(`AC5: a ${reason} answer posts nothing, is counted under its reason and the run completes`, TEST_OPTIONS, async (t) => {
    const { game, result } = await playOneFailedTickThenOneApplied(t, failed(reason));

    assert.equal(result.ok, true);
    assert.deepEqual(game.directions(), ['up']);
    assert.deepEqual(result.summary.scores, [1]);
    assertCounts(result.summary, { applied: 1, [reason]: 1 });
  });
}

test('AC5: an http-error answer that carries a status is counted as http-error', TEST_OPTIONS, async (t) => {
  const { game, result } = await playOneFailedTickThenOneApplied(t, { ok: false, reason: 'http-error', status: 500 });

  assert.deepEqual(game.directions(), ['up']);
  assertCounts(result.summary, { applied: 1, 'http-error': 1 });
});

for (const [name, malformed] of MALFORMED_RESULTS) {
  test(`AC5: a chooseDirection result that is ${name} counts as invalid-answer and posts nothing`, TEST_OPTIONS, async (t) => {
    const { game, result } = await playOneFailedTickThenOneApplied(t, malformed);

    assert.equal(result.ok, true);
    assert.deepEqual(game.directions(), ['up']);
    assertCounts(result.summary, { applied: 1, 'invalid-answer': 1 });
  });
}

test('AC5: an answer that resolves after the next tick is late and posts nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(0, ok('left'));
  jev.release(1, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(2, 0));
  const result = await run;

  assert.deepEqual(game.directions(), ['up']);
  assertCounts(result.summary, { applied: 1, late: 1 });
});

test('AC5: a late failure keeps its own reason instead of late', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(0, failed('timeout'));
  jev.release(1, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(2, 0));
  const result = await run;

  assertCounts(result.summary, { applied: 1, timeout: 1 });
});

test('AC5: an answer waiting in the queue that becomes stale is dropped as late when its turn comes', TEST_OPTIONS, async (t) => {
  let held = false;
  const game = await startManualGame(t, {
    direction: ({ fake, response }) => {
      if (held) return sendJson(response, 200);
      held = true;
      return fake.held.push(response);
    },
  });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await game.write(tickText(2));
  await jev.waitForCalls(3);
  sendJson(game.held[0], 200);
  jev.release(2, ok('down'));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(3, 0));
  const result = await run;

  assert.deepEqual(game.directions(), ['left', 'down']);
  assertCounts(result.summary, { applied: 2, late: 1 });
});

test('AC5: a call still open when its life ends is late and its later answer is ignored', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 2, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  await game.write(overText(2, 1));
  await jev.waitForCalls(3);
  jev.release(1, ok('down'));
  jev.release(2, ok('left'));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(1, 2));
  const result = await run;

  assert.deepEqual(game.directions(), ['up', 'left']);
  assert.deepEqual(result.summary.scores, [1, 2]);
  assertCounts(result.summary, { applied: 2, late: 1 });
});

test('AC5: a call already counted late at its life end that rejects during the next life changes nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 2, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  await game.write(overText(2, 1));
  await jev.waitForCalls(3);
  jev.calls[1].reject(new Error('raw secret text'));
  await jev.calls[1].promise.catch(() => {});
  jev.release(2, ok('left'));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(1, 2));
  const result = await run;

  assert.equal(result.ok, true);
  assert.notEqual(result.reason, 'internal-error');
  assert.deepEqual(result.summary.scores, [1, 2]);
  assert.deepEqual(game.directions(), ['up', 'left']);
  assertCounts(result.summary, { applied: 2, late: 1 });
});

test('AC5: closing the run with one POST in flight and one entry waiting keeps the first applied and counts the second late', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ fake, response }) => fake.held.push(response) });
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await game.write(overText(2, 4));
  const result = await run;
  const eventsEntry = game.entries[0];
  await game.until(() => eventsEntry.closed);

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [4]);
  assert.deepEqual(game.directions(), ['left']);
  assertCounts(result.summary, { applied: 1, late: 1 });
});

test('AC5: a Jev answer that arrives after the run ended changes nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  await game.write(overText(1, 2));
  const result = await run;
  const eventsEntry = game.entries[0];
  await game.until(() => eventsEntry.closed);
  jev.release(0, ok('up'));
  await jev.calls[0].promise;

  assert.equal(game.count('POST /api/direction'), 0);
  assertCounts(result.summary, { late: 1 });
});

test('AC5: a direction answered 409 because the game ended meanwhile is accepted and the run goes on', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ response }) => sendJson(response, 409, '{"error":"not-running"}') });
  const jev = createFakeJev({ answer: () => ok('up') });
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 6));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [6]);
  assertCounts(result.summary, { applied: 1 });
});

// ================================================================ server failures and early stops

test('a 500 on /api/direction ends the run with bad-response and keeps the partial summary', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ response }) => sendJson(response, 500, '{"error":"raw detail"}') });
  const jev = createFakeJev({ answer: () => ok('up') });

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-response');
  assertNoLives(result.summary);
  assertCounts(result.summary, { applied: 1 });
});

test('a 500 on /api/game ends the run with bad-response', TEST_OPTIONS, async (t) => {
  const game = await startFakeGame(t, { game: ({ response }) => sendJson(response, 500) });
  const jev = createFakeJev();

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-response');
  assert.equal(jev.calls.length, 0);
  assertNoLives(result.summary);
  assertCounts(result.summary, {});
});

test('a 500 on /api/events ends the run with bad-response before any POST', TEST_OPTIONS, async (t) => {
  const game = await startFakeGame(t, { events: ({ response }) => sendJson(response, 500) });

  const result = await playRun({ gameUrl: game.url, lives: 1, jev: createFakeJev() });

  assert.equal(result.reason, 'bad-response');
  assert.deepEqual(game.entries.map((entry) => `${entry.method} ${entry.path}`), ['GET /api/events']);
});

test('a 200 events response without a body ends the run with bad-response', TEST_OPTIONS, async () => {
  const fetch = async () => new Response(null, { status: 200 });

  const result = await playRun({ gameUrl: 'http://127.0.0.1:1', lives: 1, jev: createFakeJev(), fetch });

  assert.equal(result.reason, 'bad-response');
});

test('a stream that ends before the last life ends the run with stream-ended and counts the open call late', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 2, jev });
  await jev.waitForCalls(1);
  game.endStream();
  const result = await run;

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stream-ended');
  assertNoLives(result.summary);
  assertCounts(result.summary, { late: 1 });
});

test('a closed game port ends the run with unreachable and asks Jev nothing', TEST_OPTIONS, async () => {
  const port = await closedPort();
  const jev = createFakeJev();

  const result = await playRun({ gameUrl: `http://${HOST}:${port}`, lives: 1, jev });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unreachable');
  assert.equal(jev.calls.length, 0);
  assertCounts(result.summary, {});
});

test('a game URL that cannot be parsed ends the run with unreachable', TEST_OPTIONS, async () => {
  const result = await playRun({ gameUrl: 'not a url', lives: 1, jev: createFakeJev() });

  assert.equal(result.reason, 'unreachable');
});

test('a connection dropped during POST /api/direction ends the run with unreachable', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ response }) => response.destroy() });
  const jev = createFakeJev({ answer: () => ok('up') });

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.reason, 'unreachable');
  assertCounts(result.summary, { applied: 1 });
});

test('a connection dropped during POST /api/game ends the run with unreachable', TEST_OPTIONS, async (t) => {
  const game = await startFakeGame(t, { game: ({ response }) => response.destroy() });

  const result = await playRun({ gameUrl: game.url, lives: 1, jev: createFakeJev() });

  assert.equal(result.reason, 'unreachable');
});

test('a chooseDirection that throws settles internal-error before it counts as a decision', TEST_OPTIONS, async (t) => {
  const game = await startScriptedGame(t, { scores: [1] });
  const jev = {
    chooseDirection() {
      throw new Error('raw secret text');
    },
  };

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'internal-error');
  assertNoLives(result.summary);
  assertCounts(result.summary, {});
});

test('a chooseDirection that rejects after an applied tick settles internal-error and keeps the counts so far', TEST_OPTIONS, async (t) => {
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 3 });
  const jev = createFakeJev({
    answer: (_state, index) => (index === 0 ? ok('up') : Promise.reject(new Error('raw secret text'))),
  });

  const result = await playRun({ gameUrl: game.url, lives: 1, jev });

  assert.equal(result.reason, 'internal-error');
  assertCounts(result.summary, { applied: 1 });
});

test('playRun without usable options still resolves with internal-error and an empty summary', TEST_OPTIONS, async () => {
  const result = await playRun();

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'internal-error');
  assertNoLives(result.summary);
  assertCounts(result.summary, {});
});

async function playLastLifeWithTrailingFrames(t, trailingText) {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 1) + trailingText);
  const result = await run;
  const eventsEntry = game.entries[0];
  await game.until(() => eventsEntry.closed);
  return { game, jev, result };
}

test('a malformed frame that follows the last over frame in the same chunk does not change the result', TEST_OPTIONS, async (t) => {
  const { result } = await playLastLifeWithTrailingFrames(t, 'garbage\n\n');

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [1]);
  assertCounts(result.summary, { applied: 1 });
});

test('a running pair that follows the last over frame in the same chunk is ignored and asks Jev nothing', TEST_OPTIONS, async (t) => {
  const { jev, result } = await playLastLifeWithTrailingFrames(t, tickText(0));

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [1]);
  assertCounts(result.summary, { applied: 1 });
  assert.equal(jev.calls.length, 1);
});

test('frames split across writes and several frames in one write give the same run', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { events: openStreamWith('') });
  const jev = createFakeJev({ answer: () => ok('up') });
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  await game.until(() => game.stream !== null);
  const text = tickText(0) + tickText(1) + overText(2, 5);
  await game.write(text.slice(0, 7));
  await game.write(text.slice(7, 60));
  await game.write(text.slice(60));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [5]);
});

// ================================================================ malformed stream (bad-stream)

const VALID_PAIR = tickText(0, { status: 'ready' });
const BAD_STREAMS = [
  ['a snake tick that is negative', frameText('snake', snakeData({ tick: -1 })) + frameText('mouse', mouseData())],
  ['a snake tick that is not an integer', frameText('snake', snakeData({ tick: 1.5 })) + frameText('mouse', mouseData())],
  ['a snake tick that is a string', frameText('snake', snakeData({ tick: '0' })) + frameText('mouse', mouseData())],
  ['a snake status outside ready, running and over', frameText('snake', snakeData({ status: 'paused' })) + frameText('mouse', mouseData())],
  ['a snake score that is negative', frameText('snake', snakeData({ score: -1 })) + frameText('mouse', mouseData())],
  ['a snake score that is not a number', frameText('snake', snakeData({ score: 'x' })) + frameText('mouse', mouseData())],
  ['a snake direction that is unknown', frameText('snake', snakeData({ direction: 'north' })) + frameText('mouse', mouseData())],
  ['a snake without segments', frameText('snake', snakeData({ segments: undefined })) + frameText('mouse', mouseData())],
  ['segments that are not an array', frameText('snake', snakeData({ segments: 'abc' })) + frameText('mouse', mouseData())],
  ['a one-segment snake', frameText('snake', snakeData({ segments: [{ x: 1, y: 1 }] })) + frameText('mouse', mouseData())],
  ['a segment without y', frameText('snake', snakeData({ segments: [{ x: 1, y: 1 }, { x: 2 }] })) + frameText('mouse', mouseData())],
  ['a segment with a string coordinate', frameText('snake', snakeData({ segments: [{ x: 1, y: 1 }, { x: 2, y: '1' }] })) + frameText('mouse', mouseData())],
  ['a null segment', frameText('snake', snakeData({ segments: [{ x: 1, y: 1 }, null] })) + frameText('mouse', mouseData())],
  ['a snake frame without a mouse frame', frameText('snake', snakeData()) + frameText('snake', snakeData({ tick: 1 }))],
  ['a mouse with a different tick', frameText('snake', snakeData()) + frameText('mouse', mouseData({ tick: 1 }))],
  ['a mouse x that is a string', frameText('snake', snakeData()) + frameText('mouse', mouseData({ x: '3' }))],
  ['a mouse without y', frameText('snake', snakeData()) + frameText('mouse', { tick: 0, x: 3 })],
  ['a mouse without a tick', frameText('snake', snakeData()) + frameText('mouse', { x: 3, y: 4 })],
  ['a stream that starts with a mouse frame', frameText('mouse', mouseData())],
  ['two mouse frames in a row', VALID_PAIR + frameText('mouse', mouseData())],
  ['an unknown event name', frameText('ping', {})],
  ['data that is not JSON', 'event: snake\ndata: {broken\n\n'],
  ['data that is an array', 'event: snake\ndata: []\n\n'],
  ['a frame without an event line', 'data: {}\n\n'],
  ['a frame without a data line', 'event: snake\n\n'],
];

for (const [name, text] of BAD_STREAMS) {
  test(`bad-stream: ${name}`, TEST_OPTIONS, async () => {
    const { result, jev } = await playWithStubbedStream(text);

    assert.equal(result.ok, false);
    assert.equal(result.reason, 'bad-stream');
    assert.equal(jev.calls.length, 0);
    assertNoLives(result.summary);
    assertCounts(result.summary, {});
  });
}

test('a well-formed pair is accepted by the validation, so the run only ends with stream-ended', TEST_OPTIONS, async () => {
  const { result } = await playWithStubbedStream(VALID_PAIR);

  assert.equal(result.reason, 'stream-ended');
});

test('a stream error in the middle of the body ends the run with bad-stream', TEST_OPTIONS, async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(VALID_PAIR));
      controller.error(new Error('raw socket detail'));
    },
  });
  const fetch = async (url) =>
    new URL(url).pathname === '/api/events' ? new Response(body, { status: 200 }) : new Response('{}', { status: 200 });

  const result = await playRun({ gameUrl: 'http://127.0.0.1:1', lives: 1, jev: createFakeJev(), fetch });

  assert.equal(result.reason, 'bad-stream');
});

// ================================================================ CLI: configuration and printed lines

const INVALID_CONFIGS = [
  ['invalid-lives', { LIVES: '0' }],
  ['invalid-game-url', { GAME_URL: 'not a url' }],
  ['invalid-jev-base-url', { JEV_BASE_URL: 'http://api.typesafe.ai' }],
  ['invalid-jev-timeout-ms', { JEV_TIMEOUT_MS: '60001' }],
];

for (const [reason, extra] of INVALID_CONFIGS) {
  test(`C3: an invalid configuration prints only "Invalid configuration: ${reason}", exits 2 and sends nothing`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJevServer(t);
    const game = await startScriptedGame(t);

    const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, extra));

    assert.equal(code, 2);
    assert.deepEqual(lines, [`Invalid configuration: ${reason}`]);
    assert.equal(game.entries.length, 0);
    assert.equal(jev.requests.length, 0);
  });
}

test('C3: a successful single life prints the exact lines and exits 0', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [7], runningTicks: 1 });

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'life 1: score 7',
    'best: 7',
    'total: 7',
    'jev decisions: 1, applied: 1, failures: 0 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 0, invalid-state 0)',
  ]);
});

test('C3: a run without a key completes with exit 0 and shows every call as missing-key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 2 });
  const { env } = recordingEnv(cliEnv(game, jev, { LIVES: '1', [KEY_VARIABLE]: undefined }), {
    onGet: (name) => {
      if (name === KEY_VARIABLE) game.advance();
    },
  });

  const { code, lines } = await runCliCapturingLines(env);

  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'life 1: score 1',
    'best: 1',
    'total: 1',
    'jev decisions: 2, applied: 0, failures: 2 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 2, invalid-state 0)',
  ]);
  assert.equal(jev.requests.length, 0);
});

test('C3: a 500 on /api/direction prints the summary so far and Could not play: bad-response, exit 1', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, {
    overrides: { direction: ({ response }) => sendJson(response, 500, '{"error":"raw detail"}') },
  });

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

  assert.equal(code, 1);
  assert.deepEqual(lines, [
    'best: 0',
    'total: 0',
    'jev decisions: 1, applied: 1, failures: 0 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 0, invalid-state 0)',
    'Could not play: bad-response',
  ]);
});

test('C3: a 500 on /api/events prints the zero summary and Could not play: bad-response', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startFakeGame(t, { events: ({ response }) => sendJson(response, 500, 'raw detail') });

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

  assert.equal(code, 1);
  assert.deepEqual(lines, ['best: 0', 'total: 0', ZERO_COUNTS_LINE, 'Could not play: bad-response']);
});

test('C3: a closed game port prints the zero summary and Could not play: unreachable', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const port = await closedPort();

  const { code, lines } = await runCliCapturingLines({
    GAME_URL: `http://${HOST}:${port}`,
    JEV_BASE_URL: jev.url,
    [KEY_VARIABLE]: FAKE_KEY,
    LIVES: '1',
  });

  assert.equal(code, 1);
  assert.deepEqual(lines, ['best: 0', 'total: 0', ZERO_COUNTS_LINE, 'Could not play: unreachable']);
  assert.equal(jev.requests.length, 0);
});

test('C3: an early end of the stream prints the counts so far and Could not play: stream-ended', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startManualGame(t);
  const { env } = recordingEnv(cliEnv(game, jev, { LIVES: '1', [KEY_VARIABLE]: undefined }), {
    onGet: (name) => {
      if (name === KEY_VARIABLE) game.endStream();
    },
  });

  const { code, lines } = await runCliCapturingLines(env);

  assert.equal(code, 1);
  assert.deepEqual(lines, [
    'best: 0',
    'total: 0',
    'jev decisions: 1, applied: 0, failures: 1 (late 0, timeout 0, http-error 0, network-error 0, invalid-answer 0, missing-key 1, invalid-state 0)',
    'Could not play: stream-ended',
  ]);
});

const CLI_BAD_STREAMS = [
  ['a snake frame without a mouse frame', frameText('snake', snakeData()) + frameText('snake', snakeData({ tick: 1 }))],
  ['a mouse frame without a snake frame', frameText('mouse', mouseData())],
  ['a snake with one segment', frameText('snake', snakeData({ segments: [{ x: 1, y: 1 }] })) + frameText('mouse', mouseData())],
];

for (const [name, text] of CLI_BAD_STREAMS) {
  test(`C3: ${name} prints the zero summary and Could not play: bad-stream`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJevServer(t);
    const game = await startFakeGame(t, { events: openStreamWith(text) });

    const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

    assert.equal(code, 1);
    assert.deepEqual(lines, ['best: 0', 'total: 0', ZERO_COUNTS_LINE, 'Could not play: bad-stream']);
    assert.equal(jev.requests.length, 0);
  });
}

test('C3: a failing Jev call path prints the zero-count line and then Could not play: internal-error, without raw text', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1] });
  const { env } = recordingEnv(cliEnv(game, jev, { LIVES: '1' }), {
    onGet: (name) => {
      if (name === KEY_VARIABLE) throw new Error('raw secret text from the environment');
    },
  });

  const { code, lines } = await runCliCapturingLines(env);

  assert.equal(code, 1);
  assert.deepEqual(lines, ['best: 0', 'total: 0', ZERO_COUNTS_LINE, 'Could not play: internal-error']);
  assert.equal(jev.requests.length, 0);
});

test('C3: an environment that throws while the configuration is read prints only Could not play: internal-error', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t);
  const { env } = recordingEnv(cliEnv(game, jev), {
    onGet: (name) => {
      if (name === 'LIVES') throw new Error('raw secret text from the environment');
    },
  });

  const { code, lines } = await runCliCapturingLines(env);

  assert.equal(code, 1);
  assert.deepEqual(lines, ['Could not play: internal-error']);
  assert.equal(game.entries.length, 0);
  assert.equal(jev.requests.length, 0);
});

// ================================================================ CLI: Jev client wiring, key handling

test('AC2: the real Jev client sends one request per tick to /v1/systemone with the fake Bearer key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t, {
    respond: ({ entry, response }) => sendJson(response, 200, choiceBody(JSON.parse(entry.body).state.direction === 'right' ? 'up' : 'right')),
  });
  const game = await startScriptedGame(t, { scores: [2], runningTicks: 3 });

  const { code } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

  assert.equal(code, 0);
  assert.equal(jev.requests.length, 3);
  for (const request of jev.requests) {
    assert.equal(request.method, 'POST');
    assert.equal(request.path, '/v1/systemone');
    assert.equal(request.headers.authorization, `Bearer ${FAKE_KEY}`);
    assert.deepEqual(JSON.parse(request.body).state.snakeParts, ['10,10 0,0', '9,10 -1,0', '8,10 -2,0']);
  }
  assert.deepEqual(game.directions(), ['up', 'up', 'up']);
});

test('AC6: the Jev base URL (with a trailing slash), model and the game URL with a trailing slash are used', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 1 });

  const { code } = await runCliCapturingLines(
    cliEnv(game, jev, { LIVES: '1', JEV_BASE_URL: `${jev.url}/`, GAME_URL: `${game.url}/`, JEV_MODEL: 'jev-test-model' }),
  );

  assert.equal(code, 0);
  assert.equal(jev.requests.length, 1);
  assert.equal(jev.requests[0].path, '/v1/systemone');
  assert.equal(JSON.parse(jev.requests[0].body).model, 'jev-test-model');
});

test('AC6: the default model jev-latest is sent when JEV_MODEL is not set', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 1 });

  await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1' }));

  assert.equal(JSON.parse(jev.requests[0].body).model, 'jev-latest');
});

test('AC6: JEV_TIMEOUT_MS reaches the client, so a Jev request that never answers is counted as timeout', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [1], runningTicks: 1 });
  interceptJevFetch(
    t,
    jev.url,
    (_index, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(init.signal.reason);
          game.advance();
        });
      }),
  );

  const { code, lines } = await runCliCapturingLines(cliEnv(game, jev, { LIVES: '1', JEV_TIMEOUT_MS: '1' }));

  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'life 1: score 1',
    'best: 1',
    'total: 1',
    'jev decisions: 1, applied: 0, failures: 1 (late 0, timeout 1, http-error 0, network-error 0, invalid-answer 0, missing-key 0, invalid-state 0)',
  ]);
});

test('C2: the key is read once per Jev call, the environment is never enumerated and only the five config names plus the key are read', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startScriptedGame(t, { scores: [2], runningTicks: 3 });
  const { env, record } = recordingEnv(cliEnv(game, jev, { LIVES: '1' }));

  const { code, lines } = await runCliCapturingLines(env);

  const keyReads = record.gets.filter((name) => name === KEY_VARIABLE).length;
  assert.equal(code, 0);
  assert.equal(jev.requests.length, 3);
  assert.equal(keyReads, 3);
  assert.deepEqual(record.traps, []);
  assert.deepEqual([...new Set(record.gets)].sort(), [...CONFIG_NAMES, KEY_VARIABLE].sort());
  for (const name of CONFIG_NAMES) {
    assert.equal(record.gets.filter((read) => read === name).length, 1, `${name} is read once`);
  }
  assert.ok(lines.every((line) => !line.includes(FAKE_KEY)));
  assert.ok(game.entries.every((entry) => !JSON.stringify(entry).includes(FAKE_KEY)));
});

test('C2: a run without Jev calls never reads the key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startFakeGame(t, { events: ({ response }) => sendJson(response, 500) });
  const { env, record } = recordingEnv(cliEnv(game, jev, { LIVES: '1' }));

  await runCliCapturingLines(env);

  assert.equal(record.gets.includes(KEY_VARIABLE), false);
  assert.deepEqual(record.traps, []);
});

test('C2: an invalid configuration reads no key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJevServer(t);
  const game = await startFakeGame(t);
  const { env, record } = recordingEnv(cliEnv(game, jev, { LIVES: 'x' }));

  await runCliCapturingLines(env);

  assert.equal(record.gets.includes(KEY_VARIABLE), false);
});

// ================================================================ onDecision observer (B1)

function recordDecisions() {
  const decisions = [];
  return { decisions, onDecision: (decision) => decisions.push(decision) };
}

function steppedClock(start = 1000) {
  const clock = { time: start, now: () => clock.time };
  return clock;
}

function decisionOf(overrides) {
  return {
    seq: 1,
    life: 1,
    tick: 0,
    direction: null,
    confidence: null,
    latencyMs: null,
    outcome: 'applied',
    ...overrides,
  };
}

test('AC2: onDecision reports seq, life, tick, direction, confidence, rounded latency and outcome with an injected clock', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const clock = steppedClock(1000);
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 2, jev, onDecision, now: clock.now });

  await jev.waitForCalls(1);
  clock.time = 1042.6;
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  clock.time = 1050;
  jev.release(1, ok('down'));
  await game.until(() => game.directions().length === 2);
  await game.write(overText(2, 1));
  await jev.waitForCalls(3);
  clock.time = 1100.5;
  jev.release(2, failed('timeout'));
  await game.write(overText(1, 2));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(decisions, [
    decisionOf({ seq: 1, life: 1, tick: 0, direction: 'up', confidence: 0.5, latencyMs: 43, outcome: 'applied' }),
    decisionOf({ seq: 2, life: 1, tick: 1, direction: 'down', confidence: 0.5, latencyMs: 7, outcome: 'applied' }),
    decisionOf({ seq: 3, life: 2, tick: 0, direction: null, confidence: null, latencyMs: 51, outcome: 'timeout' }),
  ]);
  assertCounts(result.summary, { applied: 2, timeout: 1 });
});

for (const reason of CLIENT_REASONS) {
  test(`AC2: a ${reason} answer is reported with the reason, no direction or confidence and a whole latency`, TEST_OPTIONS, async (t) => {
    const game = await startManualGame(t);
    const jev = createFakeJev();
    const clock = steppedClock(500);
    const { decisions, onDecision } = recordDecisions();
    const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision, now: clock.now });

    await jev.waitForCalls(1);
    clock.time = 520.4;
    jev.release(0, failed(reason));
    await game.write(overText(1, 0));
    await run;

    assert.deepEqual(decisions, [decisionOf({ latencyMs: 20, outcome: reason })]);
  });
}

test('AC2: an answer that comes after a newer frame is late and keeps its direction, confidence and latency', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const clock = steppedClock(2000);
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision, now: clock.now });

  await jev.waitForCalls(1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  clock.time = 2300;
  jev.release(0, { ...ok('left'), confidence: 0.25 });
  await game.write(overText(2, 0));
  await run;

  assert.deepEqual(decisions.slice(0, 1), [
    decisionOf({ seq: 1, tick: 0, direction: 'left', confidence: 0.25, latencyMs: 300, outcome: 'late' }),
  ]);
});

test('AC2: a late decision closed by the end of its life before Jev answered has no direction, confidence or latency', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision, now: steppedClock().now });

  await jev.waitForCalls(1);
  await game.write(overText(1, 0));
  const result = await run;

  assert.deepEqual(decisions, [decisionOf({ outcome: 'late' })]);
  assertCounts(result.summary, { late: 1 });
});

test('AC2: an answer queued behind a direction POST and closed by the end of the run is late but keeps its direction, confidence and latency', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ fake, response }) => fake.held.push(response) });
  const jev = createFakeJev();
  const clock = steppedClock(100);
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision, now: clock.now });

  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  clock.time = 133;
  jev.release(1, ok('up'));
  await game.write(overText(2, 4));
  await run;

  assert.deepEqual(decisions, [
    decisionOf({ seq: 1, direction: 'left', confidence: 0.5, latencyMs: 0, outcome: 'applied' }),
    decisionOf({ seq: 2, tick: 1, direction: 'up', confidence: 0.5, latencyMs: 33, outcome: 'late' }),
  ]);
});

test('AC2: seq follows the order Jev was asked while decisions are reported in the order they settle', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision });

  await jev.waitForCalls(1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await game.until(() => game.directions().length === 1);
  jev.release(0, ok('left'));
  await game.write(overText(2, 0));
  await run;

  assert.deepEqual(
    decisions.map(({ seq, tick, outcome }) => ({ seq, tick, outcome })),
    [
      { seq: 2, tick: 1, outcome: 'applied' },
      { seq: 1, tick: 0, outcome: 'late' },
    ],
  );
});

test('AC2: an applied answer without a finite confidence is reported with a null confidence', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const { decisions, onDecision } = recordDecisions();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision });

  await jev.waitForCalls(1);
  jev.release(0, { ok: true, direction: 'up' });
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 0));
  await run;

  assert.deepEqual(
    decisions.map(({ direction, confidence, outcome }) => ({ direction, confidence, outcome })),
    [{ direction: 'up', confidence: null, outcome: 'applied' }],
  );
});

test('AC2: a chooseDirection that throws reports no decision and ends the run with internal-error', TEST_OPTIONS, async (t) => {
  const game = await startScriptedGame(t, { scores: [1] });
  const jev = {
    chooseDirection() {
      throw new Error('raw secret text');
    },
  };
  const { decisions, onDecision } = recordDecisions();

  const result = await playRun({ gameUrl: game.url, lives: 1, jev, onDecision });

  assert.equal(result.reason, 'internal-error');
  assert.deepEqual(decisions, []);
  assertCounts(result.summary, {});
});

test('AC2: an onDecision that throws does not break the run or its counts', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  let reports = 0;
  const onDecision = () => {
    reports += 1;
    throw new Error('observer failure');
  };
  const run = playRun({ gameUrl: game.url, lives: 1, jev, onDecision });

  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 3));
  const result = await run;

  assert.equal(result.ok, true);
  assert.equal(reports, 1);
  assert.deepEqual(game.directions(), ['up']);
  assert.deepEqual(result.summary.scores, [3]);
  assertCounts(result.summary, { applied: 1 });
});

test('AC4: the player skips decision and agent events interleaved in its stream and still finishes the run', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev });
  const agentStart = frameText('agent', { run: 1, status: 'started', lives: 1 });
  const decision = frameText('decision', { run: 1, seq: 1, outcome: 'applied' });

  await jev.waitForCalls(1);
  await game.write(agentStart + decision);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(decision + overText(1, 2) + frameText('agent', { run: 1, status: 'ended' }));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(result.summary.scores, [2]);
  assert.deepEqual(game.directions(), ['up']);
  assertCounts(result.summary, { applied: 1 });
});

// ================================================================ stop by signal (B3)

async function playUntilSecondLifeAsks(t, { lives = 3, onDecision } = {}) {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const stop = new AbortController();
  const run = playRun({ gameUrl: game.url, lives, jev, onDecision, signal: stop.signal });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 3));
  await jev.waitForCalls(2);
  return { game, jev, stop, run };
}

test('B3 AC2: an abort in the middle of a run ends it with stopped-by-user and the summary of the finished lives', TEST_OPTIONS, async (t) => {
  const { stop, run } = await playUntilSecondLifeAsks(t);

  stop.abort();
  const result = await run;

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stopped-by-user');
  assert.deepEqual(result.summary.scores, [3]);
  assert.equal(result.summary.best, 3);
  assert.equal(result.summary.total, 3);
  assertCounts(result.summary, { applied: 1, late: 1 });
});

test('B3 AC2: a signal that is already aborted ends the run at once without any request', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const fetchCalls = [];
  const fetch = (...args) => {
    fetchCalls.push(args);
    return globalThis.fetch(...args);
  };

  const result = await playRun({ gameUrl: game.url, lives: 2, jev, fetch, signal: AbortSignal.abort() });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stopped-by-user');
  assertNoLives(result.summary);
  assertCounts(result.summary, {});
  assert.deepEqual(fetchCalls, []);
  assert.deepEqual(game.entries, []);
  assert.deepEqual(jev.calls, []);
});

test('B3 AC2: an abort after the run settled changes nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const stop = new AbortController();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, signal: stop.signal });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 2));
  const result = await run;
  const requestsAtEnd = game.entries.length;

  stop.abort();

  assert.equal(result.ok, true);
  assert.equal(result.reason, undefined);
  assert.deepEqual(result.summary.scores, [2]);
  assert.equal(game.entries.length, requestsAtEnd);
  assert.deepEqual(await run, result);
});

test('B3 AC2: a run with a signal that is never aborted behaves like a run without one', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t);
  const jev = createFakeJev();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, signal: new AbortController().signal });

  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 4));
  const result = await run;

  assert.equal(result.ok, true);
  assert.deepEqual(game.directions(), ['left']);
  assert.deepEqual(result.summary.scores, [4]);
  assertCounts(result.summary, { applied: 1 });
});

test('B3 AC2: a Jev call answered after the abort is not applied and was counted late at the abort', TEST_OPTIONS, async (t) => {
  const { decisions, onDecision } = recordDecisions();
  const { game, jev, stop, run } = await playUntilSecondLifeAsks(t, { onDecision });
  const directionsAtStop = game.directions();

  stop.abort();
  const result = await run;
  jev.release(1, ok('down'));
  await game.write(tickText(2)).catch(() => {});
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(directionsAtStop, ['up']);
  assert.deepEqual(game.directions(), ['up']);
  assert.equal(game.count('POST /api/direction'), 1);
  assertCounts(result.summary, { applied: 1, late: 1 });
  assert.deepEqual(decisions.map((decision) => decision.outcome), ['applied', 'late']);
});

const settleAfterAbort = async () => {
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
};
const gameAndDirectionPosts = (game) => [game.count('POST /api/game'), game.count('POST /api/direction')];

test('B3 AC2: an abort while the event stream request is pending ends the run as stopped-by-user and the later failure changes nothing', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { events: ({ fake, response }) => fake.held.push(response) });
  const jev = createFakeJev();
  const stop = new AbortController();
  const run = playRun({ gameUrl: game.url, lives: 2, jev, signal: stop.signal });
  await game.until(() => game.count('GET /api/events') === 1);

  stop.abort();
  const result = await run;
  await settleAfterAbort();

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stopped-by-user');
  assertNoLives(result.summary);
  assert.deepEqual(gameAndDirectionPosts(game), [0, 0]);
  assert.deepEqual(jev.calls, []);
  assert.deepEqual(await run, result);
});

test('B3 AC2: an abort during the new-game request between lives ends the run as stopped-by-user and posts nothing more', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, {
    game: ({ fake, response }) => {
      if (fake.count('POST /api/game') === 1) {
        fake.write(tickText(0));
        sendJson(response, 200);
      } else {
        fake.held.push(response);
      }
    },
  });
  const jev = createFakeJev();
  const stop = new AbortController();
  const run = playRun({ gameUrl: game.url, lives: 3, jev, signal: stop.signal });
  await jev.waitForCalls(1);
  jev.release(0, ok('up'));
  await game.until(() => game.directions().length === 1);
  await game.write(overText(1, 3));
  await game.until(() => game.count('POST /api/game') === 2);
  const postsAtAbort = gameAndDirectionPosts(game);

  stop.abort();
  const result = await run;
  sendJson(game.held[0], 200);
  await game.write(tickText(0)).catch(() => {});
  await settleAfterAbort();

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stopped-by-user');
  assert.deepEqual(result.summary.scores, [3]);
  assert.deepEqual(gameAndDirectionPosts(game), postsAtAbort);
  assert.equal(jev.calls.length, 1);
});

test('B3 AC2: an abort while an answer is queued but not yet posted ends the run as stopped-by-user and never posts that answer', TEST_OPTIONS, async (t) => {
  const game = await startManualGame(t, { direction: ({ fake, response }) => fake.held.push(response) });
  const jev = createFakeJev();
  const stop = new AbortController();
  const run = playRun({ gameUrl: game.url, lives: 1, jev, signal: stop.signal });
  await jev.waitForCalls(1);
  jev.release(0, ok('left'));
  await game.until(() => game.directions().length === 1);
  await game.write(tickText(1));
  await jev.waitForCalls(2);
  jev.release(1, ok('up'));
  await settleAfterAbort();
  const postsAtAbort = gameAndDirectionPosts(game);

  stop.abort();
  const result = await run;
  sendJson(game.held[0], 200);
  await settleAfterAbort();

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stopped-by-user');
  assert.deepEqual(postsAtAbort, [1, 1]);
  assert.deepEqual(gameAndDirectionPosts(game), postsAtAbort);
  assert.deepEqual(game.directions(), ['left']);
});

test('B3 AC2: no Jev call is made for a frame that arrives after the abort', TEST_OPTIONS, async (t) => {
  const { game, jev, stop, run } = await playUntilSecondLifeAsks(t);

  stop.abort();
  await run;
  await game.write(tickText(1)).catch(() => {});
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(jev.calls.length, 2);
});
