import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { playRun } from '../agent/player.js';
import { createAgentRunner } from '../src/agent-runner.js';
import { createGameApp } from '../src/game-app.js';
import { main } from '../src/server.js';

const MEMORY_BEST_SCORE_STORE = Object.freeze({ load: async () => 0, save: () => {}, settled: async () => {} });

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 15_000 };
const FAKE_KEY = 'fake-test-key-not-real';
const KEY_VARIABLE = 'JEV_MAF_LAB';
const RAW_MARKER = 'RAW-UPSTREAM-DETAIL-9f3a';
const NOT_FOUND = { error: 'not-found' };
const DECISION_KEYS = ['confidence', 'direction', 'latencyMs', 'life', 'outcome', 'run', 'seq', 'tick'];
const END_KEYS = ['applied', 'best', 'decisions', 'failures', 'ok', 'run', 'scores', 'status', 'total'];
// With random() === MOUSE_ON_ROW_RANDOM the first mouse sits at (13, 10), three cells right of the snake head.
const MOUSE_ON_ROW_RANDOM = 210.5 / 397;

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

function listen(server) {
  return new Promise((resolve) => server.listen(0, HOST, resolve));
}

function sendJson(response, status, body = '{}') {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(body);
}

async function closedPort() {
  const server = http.createServer();
  await listen(server);
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// ---------------------------------------------------------------- fake Jev

function choiceBody(choice, confidence = 0.9) {
  return JSON.stringify({
    model: 'jev-latest',
    answers: { direction: { type: 'choice', choice, confidence } },
    usage: { input_tokens: 10, output_tokens: 2 },
  });
}

const answerWith =
  (choice, confidence) =>
  ({ response }) =>
    sendJson(response, 200, choiceBody(choice, confidence));
const answerRight = answerWith('right');
const holdAnswer = () => {};
const answerRawServerError = ({ response }) => sendJson(response, 500, `{"detail":"${RAW_MARKER}"}`);
const closeSocket = ({ response }) => response.socket.destroy();

// A loopback Jev: every request is recorded and handed to `respond`; a held request is answered with jev.release.
async function startFakeJev(t, respond = answerRight) {
  const requests = [];
  const waiters = createWaiters();
  const server = http.createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      text += chunk;
    });
    request.on('end', () => {
      const entry = { index: requests.length, headers: request.headers, path: request.url, state: JSON.parse(text).state, response };
      requests.push(entry);
      waiters.notify();
      respond(entry);
    });
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  await listen(server);
  return {
    requests,
    url: `http://${HOST}:${server.address().port}`,
    waitForRequests: (count) => waiters.until(() => requests.length >= count),
    release: (index, body, status = 200) => sendJson(requests[index].response, status, body),
  };
}

// ---------------------------------------------------------------- event stream client

function parseFrame(block) {
  const lines = block.split('\n');
  const event = lines.find((line) => line.startsWith('event: ')).slice('event: '.length);
  const data = JSON.parse(lines.find((line) => line.startsWith('data: ')).slice('data: '.length));
  return { event, data };
}

// Connects to /api/events and resolves once the connect-time snake and mouse frames arrived.
async function collectEvents(t, url) {
  const frames = [];
  const waiters = createWaiters();
  let raw = '';
  let buffer = '';
  const events = {
    frames,
    onFrame: () => {},
    raw: () => raw,
    until: waiters.until,
    named: (name) => frames.filter((frame) => frame.event === name).map((frame) => frame.data),
    ended: () => events.named('agent').find((data) => data.status === 'ended'),
  };
  const request = http.get(`${url}/api/events`, (response) => {
    response.setEncoding('utf8');
    response.on('data', (chunk) => {
      raw += chunk;
      buffer += chunk;
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop();
      for (const block of blocks) {
        const frame = parseFrame(block);
        frames.push(frame);
        events.onFrame(frame);
      }
      waiters.notify();
    });
    response.on('error', () => {});
  });
  request.on('error', () => {});
  t.after(() => request.destroy());
  await events.until(() => frames.length >= 2);
  return events;
}

// ---------------------------------------------------------------- app under test

function manualClock() {
  const clock = {
    intervals: [],
    setInterval(fn) {
      clock.intervals.push(fn);
      return `handle-${clock.intervals.length}`;
    },
    clearInterval() {},
    tick() {
      clock.intervals[0]();
    },
  };
  return clock;
}

// The real game app with the real agent runner, a manual clock and a fake key; collects everything a client could see.
async function startApp(t, { jev, env = {}, withAgent = true, agentOverrides = {}, random = () => 0 }) {
  const clock = manualClock();
  const captured = { bodies: [], logs: [], streams: [] };
  const serverEnv = { [KEY_VARIABLE]: FAKE_KEY, JEV_BASE_URL: jev.url, ...env };
  const agent = withAgent ? (collaborators) => createAgentRunner({ env: serverEnv, ...collaborators, ...agentOverrides }) : undefined;
  const app = createGameApp({ tickMs: 150, random, clock, log: (line) => captured.logs.push(line), agent });
  await listen(app.server);
  const url = `http://${HOST}:${app.server.address().port}`;
  t.after(async () => {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  });

  async function post(path, method = 'POST') {
    const response = await fetch(`${url}${path}`, { method });
    const text = await response.text();
    captured.bodies.push(text);
    return { status: response.status, text, json: text === '' ? null : JSON.parse(text) };
  }

  async function connect() {
    const events = await collectEvents(t, url);
    captured.streams.push(events);
    return events;
  }

  // A restart broadcasts one snake and one mouse frame; once they arrive, every earlier event of this client arrived too.
  async function flushEvents(events) {
    const seen = events.frames.length;
    await post('/api/game');
    await events.until(() => events.frames.length >= seen + 2);
  }

  function assertNoSecrets() {
    const texts = [...captured.bodies, ...captured.logs, ...captured.streams.map((events) => events.raw())];
    assert.ok(captured.bodies.length > 0, 'the check read no response body');
    assert.ok(captured.streams.every((events) => events.raw() !== ''), 'the check read an empty event stream');
    for (const text of texts) {
      assert.ok(!text.includes(FAKE_KEY), 'the key reached a client or a log');
      assert.ok(!/authorization|bearer/i.test(text), 'an authorization header reached a client or a log');
    }
  }

  return { app, clock, url, post, connect, flushEvents, assertNoSecrets, captured };
}

const agentEvents = (events) => events.named('agent');

// Ticks the manual clock once per Jev decision until the run ends: the answer of each tick arrives before the next tick.
async function tickUntilEnded(clock, events) {
  await events.until(() => events.named('decision').length >= 1);
  while (events.ended() === undefined) {
    const seen = events.named('decision').length;
    clock.tick();
    await events.until(() => events.named('decision').length > seen || events.ended() !== undefined);
  }
}

function overScores(events) {
  return events.frames.filter((frame) => frame.event === 'snake' && frame.data.status === 'over').map((frame) => frame.data.score);
}

// ================================================================ AC1: POST /api/agent

test('AC1: POST /api/agent answers 202 with run, status and lives before the run can end', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev });
  const events = await server.connect();

  const response = await server.post('/api/agent');
  await jev.waitForRequests(1);

  assert.equal(response.status, 202);
  assert.deepEqual(response.json, { run: 1, status: 'started', lives: 10 });
  assert.equal(server.app.getState().status, 'running');
  assert.equal(events.ended(), undefined);
  assert.equal(events.named('decision').length, 0);
});

test('AC1: the lives of the 202 body come from the server environment', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev, env: { LIVES: '2' } });

  const response = await server.post('/api/agent');
  await jev.waitForRequests(1);

  assert.equal(response.status, 202);
  assert.deepEqual(response.json, { run: 1, status: 'started', lives: 2 });
});

test('AC1: a second POST while a run is active answers 409 agent-running and starts nothing', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev });
  const events = await server.connect();
  await server.post('/api/agent');
  await jev.waitForRequests(1);

  const second = await server.post('/api/agent');
  await server.flushEvents(events);

  assert.equal(second.status, 409);
  assert.deepEqual(second.json, { error: 'agent-running' });
  assert.deepEqual(agentEvents(events), [{ run: 1, status: 'started', lives: 10 }]);
});

const CONFIG_CASES = [
  ['invalid-lives', { LIVES: '0' }],
  ['invalid-jev-base-url', { JEV_BASE_URL: 'http://example.com' }],
  ['invalid-jev-timeout-ms', { JEV_TIMEOUT_MS: '60001' }],
];

for (const [reason, env] of CONFIG_CASES) {
  test(`AC1: ${reason} in the server environment answers 503 and starts no run`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJev(t);
    const server = await startApp(t, { jev, env });
    const events = await server.connect();

    const response = await server.post('/api/agent');

    assert.equal(response.status, 503);
    assert.deepEqual(response.json, { error: reason });
    assert.equal(server.app.getState().status, 'ready');
    await server.flushEvents(events);
    assert.deepEqual(agentEvents(events), []);
    assert.equal(jev.requests.length, 0);
  });
}

test('AC1: an invalid player configuration is reported before a missing key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, env: { LIVES: 'many', [KEY_VARIABLE]: undefined } });

  const response = await server.post('/api/agent');

  assert.equal(response.status, 503);
  assert.deepEqual(response.json, { error: 'invalid-lives' });
});

for (const [label, key] of [
  ['absent', undefined],
  ['empty', ''],
]) {
  test(`AC1: a ${label} key answers 503 missing-key with no run, no agent event and no Jev request`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJev(t);
    const server = await startApp(t, { jev, env: { [KEY_VARIABLE]: key } });
    const events = await server.connect();

    const response = await server.post('/api/agent');

    assert.equal(response.status, 503);
    assert.deepEqual(response.json, { error: 'missing-key' });
    assert.equal(server.app.getState().status, 'ready');
    await server.flushEvents(events);
    assert.deepEqual(agentEvents(events), []);
    assert.deepEqual(events.named('decision'), []);
    assert.equal(jev.requests.length, 0);
    server.assertNoSecrets();
  });
}

test('AC1: an invalid GAME_URL in the server environment is ignored and the run starts', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, env: { GAME_URL: 'not a url' } });

  const response = await server.post('/api/agent');
  await jev.waitForRequests(1);

  assert.equal(response.status, 202);
  assert.deepEqual(response.json, { run: 1, status: 'started', lives: 10 });
});

for (const method of ['GET', 'PUT', 'DELETE']) {
  test(`AC1: ${method} /api/agent answers 404 not-found`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJev(t);
    const server = await startApp(t, { jev });

    const response = await server.post('/api/agent', method);

    assert.equal(response.status, 404);
    assert.deepEqual(response.json, NOT_FOUND);
    assert.equal(server.app.getState().status, 'ready');
    assert.equal(jev.requests.length, 0);
  });
}

test('AC1: without the agent option POST /api/agent answers 404 not-found like any unknown route', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, withAgent: false });

  const response = await server.post('/api/agent');

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, NOT_FOUND);
  assert.equal(server.app.getState().status, 'ready');
  assert.equal(jev.requests.length, 0);
});

test('C2: a Jev 500 with raw text and a Jev that closes the socket reach clients only as typed outcomes', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, (entry) => (entry.index % 2 === 0 ? answerRawServerError(entry) : closeSocket(entry)));
  const server = await startApp(t, { jev });
  const events = await server.connect();

  const response = await server.post('/api/agent');
  await tickUntilEnded(server.clock, events);

  const outcomes = new Set(events.named('decision').map((decision) => decision.outcome));
  assert.equal(response.status, 202);
  assert.deepEqual([...outcomes].sort(), ['http-error', 'network-error']);
  assert.equal(events.ended().ok, true);
  assert.ok(!events.raw().includes(RAW_MARKER));
  assert.ok(!server.captured.bodies.join('').includes(RAW_MARKER));
  assert.ok(!/fetch failed|other side closed|ECONNRESET/i.test(events.raw()));
  server.assertNoSecrets();
});

// ================================================================ AC2: decision events

const OUTCOME_CASES = [
  { outcome: 'applied', respond: answerWith('up', 0.75), direction: 'up', confidence: 0.75 },
  { outcome: 'http-error', respond: answerRawServerError, direction: null, confidence: null },
  { outcome: 'invalid-answer', respond: ({ response }) => sendJson(response, 200, '{"unexpected":true}'), direction: null, confidence: null },
  { outcome: 'network-error', respond: closeSocket, direction: null, confidence: null },
  { outcome: 'timeout', respond: holdAnswer, direction: null, confidence: null, env: { JEV_TIMEOUT_MS: '40' } },
];

for (const { outcome, respond, direction, confidence, env } of OUTCOME_CASES) {
  test(`AC2: the first decision of a ${outcome} answer carries all fields with the right types and nulls`, TEST_OPTIONS, async (t) => {
    const jev = await startFakeJev(t, respond);
    const server = await startApp(t, { jev, env });
    const events = await server.connect();

    await server.post('/api/agent');
    await events.until(() => events.named('decision').length >= 1);

    const [decision] = events.named('decision');
    assert.deepEqual(Object.keys(decision).sort(), DECISION_KEYS);
    assert.deepEqual({ ...decision, latencyMs: undefined }, { run: 1, seq: 1, life: 1, tick: 0, direction, confidence, latencyMs: undefined, outcome });
    assert.ok(Number.isInteger(decision.latencyMs) && decision.latencyMs >= 0, `latencyMs ${decision.latencyMs}`);
    server.assertNoSecrets();
  });
}

test('AC2: an answer slower than a tick is a late decision with its direction, confidence and a whole latency', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev });
  const events = await server.connect();
  await server.post('/api/agent');
  await jev.waitForRequests(1);
  server.clock.tick();
  await jev.waitForRequests(2);

  jev.release(0, choiceBody('left', 0.5));
  await events.until(() => events.named('decision').length >= 1);

  const [decision] = events.named('decision');
  assert.deepEqual({ ...decision, latencyMs: undefined }, { run: 1, seq: 1, life: 1, tick: 0, direction: 'left', confidence: 0.5, latencyMs: undefined, outcome: 'late' });
  assert.ok(Number.isInteger(decision.latencyMs) && decision.latencyMs >= 0);
});

test('AC2: seq follows the ask order while decision events follow the settle order', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev });
  const events = await server.connect();
  await server.post('/api/agent');
  await jev.waitForRequests(1);
  server.clock.tick();
  await jev.waitForRequests(2);

  jev.release(1, choiceBody('up'));
  await events.until(() => events.named('decision').length >= 1);
  jev.release(0, choiceBody('left'));
  await events.until(() => events.named('decision').length >= 2);

  assert.deepEqual(
    events.named('decision').map(({ seq, tick, outcome }) => ({ seq, tick, outcome })),
    [
      { seq: 2, tick: 1, outcome: 'applied' },
      { seq: 1, tick: 0, outcome: 'late' },
    ],
  );
});

test('AC2: the decision events of a run equal the end summary and the Jev requests, and every request carried the key', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, (entry) => (entry.index % 2 === 0 ? answerRight(entry) : answerRawServerError(entry)));
  const server = await startApp(t, { jev, env: { LIVES: '1' } });
  const events = await server.connect();

  await server.post('/api/agent');
  await tickUntilEnded(server.clock, events);

  const decisions = events.named('decision');
  const end = events.ended();
  const applied = decisions.filter((decision) => decision.outcome === 'applied').length;
  assert.ok(decisions.length >= 2);
  assert.equal(end.decisions, decisions.length);
  assert.equal(end.applied, applied);
  assert.equal(end.failures, decisions.length - applied);
  assert.equal(end.decisions, end.applied + end.failures);
  assert.equal(jev.requests.length, decisions.length);
  assert.deepEqual(decisions.map(({ seq }) => seq).sort((a, b) => a - b), decisions.map((_, index) => index + 1));
  assert.ok(decisions.every((decision) => decision.run === 1 && decision.life === 1));
  assert.ok(jev.requests.every((request) => request.headers.authorization === `Bearer ${FAKE_KEY}`));
  server.assertNoSecrets();
});

test('AC2: a chooseDirection that throws sends no decision event and ends the run with internal-error without raw text', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const throwingJev = { chooseDirection: () => Promise.reject(new Error(RAW_MARKER)) };
  const server = await startApp(t, { jev, agentOverrides: { createJevClient: () => throwingJev } });
  const events = await server.connect();

  await server.post('/api/agent');
  await events.until(() => events.ended() !== undefined);
  await server.flushEvents(events);

  assert.deepEqual(events.ended(), { run: 1, status: 'ended', ok: false, reason: 'internal-error', scores: [], best: 0, total: 0, decisions: 0, applied: 0, failures: 0 });
  assert.deepEqual(events.named('decision'), []);
  assert.ok(!events.raw().includes(RAW_MARKER));
  server.assertNoSecrets();
});

// ================================================================ AC3: agent events

test('AC3: a run of two lives sends a start event, the decisions and an end event with the score of each life, best and total', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, env: { LIVES: '2' }, random: () => MOUSE_ON_ROW_RANDOM });
  const events = await server.connect();

  await server.post('/api/agent');
  await tickUntilEnded(server.clock, events);

  const end = events.ended();
  const scores = overScores(events);
  assert.deepEqual(agentEvents(events)[0], { run: 1, status: 'started', lives: 2 });
  assert.equal(agentEvents(events).length, 2);
  assert.deepEqual(Object.keys(end).sort(), END_KEYS);
  assert.equal(end.ok, true);
  assert.equal('reason' in end, false);
  assert.equal(scores.length, 2);
  assert.deepEqual(end.scores, scores);
  assert.equal(end.best, Math.max(...scores));
  assert.equal(end.total, scores[0] + scores[1]);
  assert.ok(end.total > 0);
  assert.deepEqual([...new Set(events.named('decision').map(({ life }) => life))], [1, 2]);
  server.assertNoSecrets();
});

test('AC3: a run that cannot reach the game ends with ok false and the typed reason unreachable', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const deadUrl = `http://${HOST}:${await closedPort()}`;
  const server = await startApp(t, { jev, agentOverrides: { gameUrl: () => deadUrl } });
  const events = await server.connect();

  const response = await server.post('/api/agent');
  await events.until(() => events.ended() !== undefined);

  assert.equal(response.status, 202);
  assert.deepEqual(agentEvents(events), [
    { run: 1, status: 'started', lives: 10 },
    { run: 1, status: 'ended', ok: false, reason: 'unreachable', scores: [], best: 0, total: 0, decisions: 0, applied: 0, failures: 0 },
  ]);
  assert.equal(jev.requests.length, 0);
});

test('AC3: a POST sent when the end event arrives is accepted as run 2', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, env: { LIVES: '1' } });
  const events = await server.connect();
  let secondPost = null;
  events.onFrame = ({ event, data }) => {
    if (event === 'agent' && data.status === 'ended' && secondPost === null) secondPost = server.post('/api/agent');
  };

  await server.post('/api/agent');
  await tickUntilEnded(server.clock, events);
  const second = await secondPost;
  await events.until(() => events.named('decision').some((data) => data.run === 2));

  assert.equal(second.status, 202);
  assert.deepEqual(second.json, { run: 2, status: 'started', lives: 1 });
  assert.deepEqual(agentEvents(events).filter((data) => data.run === 2), [{ run: 2, status: 'started', lives: 1 }]);
});

test('AC3: a client that connects after the run receives no agent or decision event', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, env: { LIVES: '1' } });
  const first = await server.connect();
  await server.post('/api/agent');
  await tickUntilEnded(server.clock, first);

  const late = await server.connect();
  await server.flushEvents(late);

  assert.deepEqual(late.frames.map((frame) => frame.event), ['snake', 'mouse', 'snake', 'mouse']);
});

// ================================================================ AC3: runner unit

test('AC3: the runner is free to start again when the end event is broadcast, so a start from that call is run 2', TEST_OPTIONS, async () => {
  const summary = { scores: [1], best: 1, total: 1, decisions: 0, applied: 0, failures: 0 };
  const startsFromEndEvent = [];
  let runner = null;
  const broadcastEvent = (name, data) => {
    if (name === 'agent' && data.status === 'ended' && startsFromEndEvent.length === 0) {
      startsFromEndEvent.push(runner.start());
    }
  };
  runner = createAgentRunner({
    env: { [KEY_VARIABLE]: FAKE_KEY, LIVES: '3' },
    gameUrl: () => 'http://127.0.0.1:1',
    broadcastEvent,
    playRun: async () => ({ ok: true, summary }),
    createJevClient: () => ({}),
  });

  assert.deepEqual(runner.start(), { ok: true, run: 1, lives: 3 });
  await runner.settled();

  assert.deepEqual(startsFromEndEvent, [{ ok: true, run: 2, lives: 3 }]);
  await runner.settled();
});

// ================================================================ AC4: close and unchanged routes

test('AC4: close() waits for the active run to end and then resolves', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  let finished = false;
  const observedPlayRun = async (options) => {
    try {
      return await playRun(options);
    } finally {
      finished = true;
    }
  };
  const server = await startApp(t, { jev, agentOverrides: { playRun: observedPlayRun } });
  await server.post('/api/agent');
  await jev.waitForRequests(1);
  assert.equal(finished, false);

  await server.app.close();

  assert.equal(finished, true);
});

test('AC4: close() right after the 202, before the run connected anything, resolves and the run ends with ok false', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t, holdAnswer);
  const results = [];
  const observedPlayRun = async (options) => {
    const result = await playRun(options);
    results.push(result);
    return result;
  };
  const server = await startApp(t, { jev, agentOverrides: { playRun: observedPlayRun } });
  const response = await server.post('/api/agent');

  await server.app.close();

  assert.equal(response.status, 202);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.ok(['stream-ended', 'unreachable'].includes(results[0].reason), `reason ${results[0].reason}`);
});

test('AC4: the state and game routes answer as before while the agent route exists', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev });

  const state = await server.post('/api/state', 'GET');
  const game = await server.post('/api/game');

  assert.equal(state.status, 200);
  assert.equal(state.json.status, 'ready');
  assert.equal(game.status, 200);
  assert.equal(game.json.status, 'running');
});

// ================================================================ AC6: wiring through main()

test('AC6: main wires the agent route, so a POST over the bound port streams decisions and an end event', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const logs = [];
  const env = { PORT: '0', TICK_MS: '25', LIVES: '1', [KEY_VARIABLE]: FAKE_KEY, JEV_BASE_URL: jev.url };
  const result = await main({
    log: (line) => logs.push(line),
    openBestScoreStore: () => MEMORY_BEST_SCORE_STORE,
    startEngine: () => ({ started: false, stop: async () => {} }),
    // Port 1 refuses connections, so the test never reaches a chess engine running on this machine.
    env: { CHESS_ENGINE_PORT: '1', ...env },
  });
  assert.equal(result.ok, true);
  t.after(async () => {
    const closing = result.app.close();
    result.app.server.closeAllConnections();
    await closing;
  });
  const url = `http://${HOST}:${result.port}`;
  const events = await collectEvents(t, url);

  const response = await fetch(`${url}/api/agent`, { method: 'POST' });
  const body = await response.text();
  await events.until(() => events.ended() !== undefined);

  assert.equal(response.status, 202);
  assert.deepEqual(JSON.parse(body), { run: 1, status: 'started', lives: 1 });
  assert.ok(events.named('decision').length >= 1);
  assert.equal(events.ended().ok, true);
  assert.equal(events.ended().scores.length, 1);
  assert.equal(events.ended().decisions, events.named('decision').length);
  for (const text of [body, events.raw(), ...logs]) {
    assert.ok(!text.includes(FAKE_KEY));
    assert.ok(!/authorization|bearer/i.test(text));
  }
});

// ================================================================ B3: POST /api/agent/stop

const STOP_PATH = '/api/agent/stop';
const SUMMARY_KEYS = ['applied', 'best', 'decisions', 'failures', 'ok', 'reason', 'run', 'scores', 'status', 'total'];
const STOP_RAW_MARKER = '/var/secret/RAW-STOP-DETAIL-77c1 EACCES';

// Records the game requests the agent sends to the app under test (the tests use other paths for flushing).
function recordGameRequests(server) {
  const seen = [];
  server.app.server.on('request', (request) => {
    if (['/api/game', '/api/direction'].includes(request.url)) seen.push(`${request.method} ${request.url}`);
  });
  return seen;
}

// Round trips through the server so that pending agent work has run.
async function settleServer(server) {
  for (let round = 0; round < 5; round += 1) await server.post('/api/state', 'GET');
}

async function startHeldRun(t, options = {}) {
  const jev = await startFakeJev(t, holdAnswer);
  const server = await startApp(t, { jev, ...options });
  const events = await server.connect();
  const gameRequests = recordGameRequests(server);
  await server.post('/api/agent');
  await jev.waitForRequests(1);
  return { jev, server, events, gameRequests };
}

// A bare game app around a hand-made runner, with its own log and event stream.
async function startAppWithRunner(t, runner) {
  const logs = [];
  const app = createGameApp({ tickMs: 150, random: () => 0, clock: manualClock(), log: (line) => logs.push(line), agent: runner });
  await listen(app.server);
  t.after(async () => {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  });
  return { app, logs, url: `http://${HOST}:${app.server.address().port}` };
}

test('B3 AC2: stopping a run answers 200 with run and status, ends it as stopped-by-user and a new run starts', TEST_OPTIONS, async (t) => {
  const { server, events } = await startHeldRun(t);

  const response = await server.post(STOP_PATH);
  await events.until(() => events.ended() !== undefined);
  const next = await server.post('/api/agent');

  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { run: 1, status: 'stopped' });
  assert.deepEqual(Object.keys(events.ended()).sort(), SUMMARY_KEYS);
  assert.equal(events.ended().ok, false);
  assert.equal(events.ended().reason, 'stopped-by-user');
  assert.equal(events.ended().run, 1);
  assert.equal(events.named('agent').filter((data) => data.status === 'ended').length, 1);
  assert.equal(next.status, 202);
  assert.deepEqual(next.json, { run: 2, status: 'started', lives: 10 });
});

test('B3 G1-c2: the 200 arrives while the Jev request is still held', TEST_OPTIONS, async (t) => {
  const { jev, server } = await startHeldRun(t);

  const response = await server.post(STOP_PATH);

  assert.equal(response.status, 200);
  assert.equal(jev.requests.length, 1);
  assert.equal(jev.requests[0].response.writableEnded, false);
});

const MAX_TICKS_TO_GAME_OVER = 100;

// Ticks the manual clock until the unsteered snake hits the wall; a run that still played would ask for a new game then.
async function tickUntilGameOver(server) {
  for (let ticks = 0; server.app.getState().status !== 'over'; ticks += 1) {
    assert.ok(ticks < MAX_TICKS_TO_GAME_OVER, 'the game never ended');
    server.clock.tick();
    await settleServer(server);
  }
}

test('B3 G1-c1: a stop that is honoured sends no Jev request, no game restart after a game over and no direction, and a released answer is not applied', TEST_OPTIONS, async (t) => {
  const { jev, server, events, gameRequests } = await startHeldRun(t);
  await server.post(STOP_PATH);
  const gameRequestsAtStop = [...gameRequests];

  await tickUntilGameOver(server);
  await settleServer(server);
  jev.release(0, choiceBody('up'));
  await settleServer(server);
  server.clock.tick();
  await settleServer(server);

  assert.equal(server.app.getState().status, 'over');
  assert.equal(jev.requests.length, 1);
  assert.deepEqual(gameRequests, gameRequestsAtStop);
  assert.ok(!gameRequests.some((line) => line.includes('/api/direction')));
  assert.deepEqual(events.named('decision').filter((decision) => decision.outcome === 'applied'), []);
});

test('B3 AC4: a stop in the middle of a life does not restart the game and the tick keeps advancing', TEST_OPTIONS, async (t) => {
  const { server, events } = await startHeldRun(t);
  server.clock.tick();
  server.clock.tick();
  const tickBefore = server.app.getState().tick;
  const framesBefore = events.frames.length;

  await server.post(STOP_PATH);
  server.clock.tick();
  server.clock.tick();
  await events.until(() => events.frames.filter((frame) => frame.event === 'snake').some((frame) => frame.data.tick >= tickBefore + 2));

  const snakeTicksAfter = events.frames
    .slice(framesBefore)
    .filter((frame) => frame.event === 'snake')
    .map((frame) => frame.data.tick);
  assert.ok(tickBefore > 0);
  assert.ok(snakeTicksAfter.length >= 2);
  assert.ok(snakeTicksAfter.every((tick) => tick > 0), `ticks after the stop ${snakeTicksAfter}`);
  assert.equal(server.app.getState().status, 'running');
});

test('B3 AC3: a stop with no run answers 409 agent-not-running and sends no event', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev });
  const events = await server.connect();

  const response = await server.post(STOP_PATH);
  await server.flushEvents(events);

  assert.equal(response.status, 409);
  assert.deepEqual(response.json, { error: 'agent-not-running' });
  assert.deepEqual(agentEvents(events), []);
  assert.equal(jev.requests.length, 0);
});

test('B3 AC3: a second stop after a finished stop answers 409 and sends no second end event', TEST_OPTIONS, async (t) => {
  const { server, events } = await startHeldRun(t);
  await server.post(STOP_PATH);

  const second = await server.post(STOP_PATH);
  await server.flushEvents(events);

  assert.equal(second.status, 409);
  assert.deepEqual(second.json, { error: 'agent-not-running' });
  assert.equal(agentEvents(events).filter((data) => data.status === 'ended').length, 1);
});

for (const method of ['GET', 'PUT', 'DELETE']) {
  test(`B3 AC3: ${method} /api/agent/stop answers 404 not-found and stops nothing`, TEST_OPTIONS, async (t) => {
    const { server, events } = await startHeldRun(t);

    const response = await server.post(STOP_PATH, method);
    await server.flushEvents(events);

    assert.equal(response.status, 404);
    assert.deepEqual(response.json, NOT_FOUND);
    assert.equal(events.ended(), undefined);
  });
}

test('B3 AC3: without the agent option POST /api/agent/stop answers 404 not-found', TEST_OPTIONS, async (t) => {
  const jev = await startFakeJev(t);
  const server = await startApp(t, { jev, withAgent: false });

  const response = await server.post(STOP_PATH);

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, NOT_FOUND);
});

test('B3 C1: a stop that fails with a raw error text answers a fixed 500 internal-error and logs only a fixed line', TEST_OPTIONS, async (t) => {
  const failingRunner = {
    start: () => ({ ok: true, run: 1, lives: 1 }),
    stop: async () => {
      throw new Error(STOP_RAW_MARKER);
    },
    settled: async () => {},
  };
  const { logs, url } = await startAppWithRunner(t, failingRunner);
  const events = await collectEvents(t, url);

  const response = await fetch(`${url}${STOP_PATH}`, { method: 'POST' });
  const text = await response.text();
  await (await fetch(`${url}/api/state`)).text();

  assert.equal(response.status, 500);
  assert.deepEqual(JSON.parse(text), { error: 'internal-error' });
  assert.ok(!text.includes(STOP_RAW_MARKER));
  assert.ok(!events.raw().includes(STOP_RAW_MARKER));
  assert.ok(logs.includes('agent stop failed'));
  assert.ok(logs.every((line) => !line.includes(STOP_RAW_MARKER)));
});

for (const [label, settle] of [
  ['succeeds', (release) => release({ ok: true, run: 1 })],
  ['fails with a raw error text', (release, fail) => fail(new Error(STOP_RAW_MARKER))],
]) {
  test(`B3 C1: a client that is gone before a stop that ${label} does not break the server`, TEST_OPTIONS, async (t) => {
    let settleStop = () => {};
    const stopStarted = createWaiters();
    let started = false;
    const slowRunner = {
      start: () => ({ ok: true, run: 1, lives: 1 }),
      stop: () => {
        started = true;
        stopStarted.notify();
        return new Promise((resolve, reject) => {
          settleStop = () => settle(resolve, reject);
        });
      },
      settled: async () => {},
    };
    const { app, logs, url } = await startAppWithRunner(t, slowRunner);
    const request = http.request(`${url}${STOP_PATH}`, { method: 'POST' });
    request.on('error', () => {});
    request.end();
    await stopStarted.until(() => started);
    request.destroy();
    await new Promise((resolve) => {
      const poll = () => app.server.getConnections((error, count) => (count === 0 ? resolve() : setImmediate(poll)));
      poll();
    });

    settleStop();
    const state = await fetch(`${url}/api/state`);

    assert.equal(state.status, 200);
    assert.ok(logs.every((line) => !line.includes(STOP_RAW_MARKER)));
  });
}

// ---------------------------------------------------------------- B3: runner unit

const EMPTY_SUMMARY = { scores: [], best: 0, total: 0, decisions: 0, applied: 0, failures: 0 };

// A runner whose playRun ends with stopped-by-user when its signal aborts; `log` records the order of events.
function createSignalRunner() {
  const log = [];
  const runner = createAgentRunner({
    env: { [KEY_VARIABLE]: FAKE_KEY, LIVES: '1' },
    gameUrl: () => 'http://127.0.0.1:1',
    broadcastEvent: (name, data) => log.push(`${name}:${data.status}`),
    playRun: ({ signal }) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve({ ok: false, reason: 'stopped-by-user', summary: EMPTY_SUMMARY }));
      }),
    createJevClient: () => ({}),
  });
  return { runner, log };
}

test('B3 AC3: runner.stop() with no run answers agent-not-running and broadcasts nothing', TEST_OPTIONS, async () => {
  const { runner, log } = createSignalRunner();

  assert.deepEqual(await runner.stop(), { ok: false, reason: 'agent-not-running' });
  assert.deepEqual(log, []);
});

test('B3 AC2: runner.stop() broadcasts the end event before it resolves and frees the runner', TEST_OPTIONS, async () => {
  const { runner, log } = createSignalRunner();
  runner.start();

  const stopped = await runner.stop();
  log.push('stop-resolved');

  assert.deepEqual(stopped, { ok: true, run: 1 });
  assert.deepEqual(log, ['agent:started', 'agent:ended', 'stop-resolved']);
  assert.deepEqual(await runner.stop(), { ok: false, reason: 'agent-not-running' });
  assert.deepEqual(runner.start(), { ok: true, run: 2, lives: 1 });
});

test('B3 AC2: two stops in the same tick both answer ok for the same run and one end event is broadcast', TEST_OPTIONS, async () => {
  const { runner, log } = createSignalRunner();
  runner.start();

  const answers = await Promise.all([runner.stop(), runner.stop()]);

  assert.deepEqual(answers, [
    { ok: true, run: 1 },
    { ok: true, run: 1 },
  ]);
  assert.deepEqual(log, ['agent:started', 'agent:ended']);
});

test('B3 AC2: runner.settled() resolves at once without a run and waits for the end of the active run', TEST_OPTIONS, async () => {
  const { runner, log } = createSignalRunner();
  await runner.settled();
  runner.start();
  let settled = false;
  const waiting = runner.settled().then(() => {
    settled = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);

  await runner.stop();
  await waiting;

  assert.equal(settled, true);
  assert.ok(log.includes('agent:ended'));
});
