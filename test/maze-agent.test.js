import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';

import { buildMazeDecision, cornerTurn, exitsOf, needsChoice, nextDecisionCell, walkCorridor } from '../agent/maze-decision-state.js';
import { mazeQuestion, playMaze } from '../agent/maze-player.js';
import { readMazePlayerConfig } from '../agent/maze-player-config.js';
import { createMazeAgentRunner } from '../src/maze/maze-agent-runner.js';
import { createMazeApp } from '../src/maze/maze-app.js';
import { startMazeGame } from '../src/maze/maze-game.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };

function player(x, y, direction) {
  return { x, y, direction, queuedDirection: null };
}

test('Jev chooses at junctions and dead ends, not along a corridor or at a corner', () => {
  assert.equal(needsChoice(player(10, 15, 'left')), false);
  assert.equal(needsChoice(player(8, 15, 'left')), true);
  assert.equal(needsChoice(player(10, 15, null)), true, 'a standing player with two ways chooses');
  assert.equal(needsChoice(player(8, 9, 'left')), true, 'a dead end with only the way back');
  assert.equal(needsChoice(player(1, 15, 'left')), false, 'a corner');
});

test('cornerTurn answers the only way on at a blocked corner and null elsewhere', () => {
  assert.equal(cornerTurn(player(1, 15, 'left')), 'up');
  assert.equal(cornerTurn(player(1, 21, 'down')), 'right');
  assert.equal(cornerTurn(player(10, 15, 'left')), null, 'the way ahead is open');
  assert.equal(cornerTurn(player(8, 15, 'up')), null, 'a junction');
  assert.equal(cornerTurn(player(8, 9, 'left')), null, 'a dead end');
});

test('walkCorridor follows the way up to the next junction and notices the tunnel', () => {
  assert.deepEqual(walkCorridor({ x: 10, y: 15 }, 'left'), { cells: [{ x: 9, y: 15 }, { x: 8, y: 15 }], tunnel: false });
  const throughTunnel = walkCorridor({ x: 2, y: 9 }, 'left');
  assert.equal(throughTunnel.tunnel, true);
  assert.deepEqual(throughTunnel.cells.at(-1), { x: 16, y: 9 });
});

test('nextDecisionCell looks ahead along the corridor, taking corners and the tunnel, to the next junction or dead end', () => {
  assert.deepEqual(nextDecisionCell(player(10, 15, 'left')), {
    cell: { x: 8, y: 15 },
    heading: 'left',
    path: [{ x: 10, y: 15 }, { x: 9, y: 15 }, { x: 8, y: 15 }],
  });
  const aroundCorner = nextDecisionCell(player(1, 15, 'left'));
  assert.deepEqual([aroundCorner.cell, aroundCorner.heading], [{ x: 4, y: 13 }, 'right']);
  assert.deepEqual(nextDecisionCell(player(2, 9, 'left')).cell, { x: 16, y: 9 });
  assert.deepEqual(nextDecisionCell(player(8, 15, 'left')), { cell: { x: 8, y: 15 }, heading: 'left', path: [{ x: 8, y: 15 }] });
  assert.deepEqual(nextDecisionCell(player(8, 9, 'left')).cell, { x: 8, y: 9 }, 'a dead end');
});

test('exitsOf offers the ways on from a decision cell, and only the way back at a dead end', () => {
  assert.deepEqual(exitsOf({ x: 8, y: 15 }, 'left'), ['up', 'left']);
  assert.deepEqual(exitsOf({ x: 8, y: 15 }, null), ['up', 'left', 'right']);
  assert.deepEqual(exitsOf({ x: 8, y: 9 }, 'left'), ['right']);
});

test('buildMazeDecision describes every way out of the decision cell with its pellets and nearest chaser', () => {
  const state = {
    ...startMazeGame(),
    player: player(10, 15, 'left'),
    chasers: [
      { id: 'ember', x: 8, y: 13, direction: 'down', mode: 'chase' },
      { id: 'tide', x: 6, y: 15, direction: 'up', mode: 'frightened' },
      { id: 'moss', x: 9, y: 9, direction: null, mode: 'home' },
    ],
    frightenedTicks: 12,
  };
  const { state: jevState, directions } = buildMazeDecision(state, nextDecisionCell(state.player));
  assert.deepEqual(directions, ['up', 'left']);
  assert.deepEqual(jevState.player, { x: 10, y: 15, direction: 'left' });
  assert.deepEqual(jevState.decisionCell, { x: 8, y: 15, cellsAway: 2 });
  assert.equal(jevState.frightenedTicks, 12);
  assert.equal(jevState.pelletsLeft, 201);
  assert.deepEqual(jevState.options.up.nearestChaser, { distance: 2, mode: 'chase' });
  assert.deepEqual(jevState.options.left.nearestChaser, { distance: 2, mode: 'frightened' });
  assert.equal(jevState.options.up.powerPellets, 0);

  const standing = buildMazeDecision({ ...state, player: player(8, 15, null) }, nextDecisionCell(player(8, 15, null)));
  assert.deepEqual(standing.directions, ['up', 'left', 'right']);
  assert.equal(standing.state.options.right.nearestChaser, null, 'a chaser at home is no danger');
  assert.deepEqual([standing.state.options.right.length, standing.state.options.right.pellets], [4, 3], 'the start cell has no pellet');
});

test('the question offers only the open ways and tells Jev the rules', () => {
  const question = mazeQuestion(['up', 'right']);
  assert.equal(question.name, 'direction');
  assert.deepEqual(Object.keys(question.criteria), ['up', 'right']);
  for (const rule of ['pellet scores 10', 'power pellet 50', '200, 400, 800', 'costs a life', 'eat all pellets', 'avoid non-frightened chasers']) {
    assert.ok(question.instructions.includes(rule), rule);
  }
});

test('readMazePlayerConfig reads the Jev settings and MAZE_JEV_TIMEOUT_MS', () => {
  assert.equal(readMazePlayerConfig({}).config.jevTimeoutMs, 1000);
  assert.equal(readMazePlayerConfig({ MAZE_JEV_TIMEOUT_MS: '2500' }).config.jevTimeoutMs, 2500);
  assert.deepEqual(readMazePlayerConfig({ MAZE_JEV_TIMEOUT_MS: '60001' }), { ok: false, reason: 'invalid-maze-jev-timeout-ms' });
  assert.deepEqual(readMazePlayerConfig({ JEV_BASE_URL: 'http://example.com' }), { ok: false, reason: 'invalid-jev-base-url' });
});

// A game that hands the agent the states a test sends it.
function fakeGame() {
  const listeners = new Set();
  const game = {
    current: { ...startMazeGame(), status: 'ready' },
    queued: [],
    starts: 0,
    queueAnswer: { ok: true },
    state: () => game.current,
    startNewGame() {
      game.starts += 1;
      game.send({ ...startMazeGame() });
    },
    queueDirection(direction) {
      game.queued.push(direction);
      return game.queueAnswer;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(state) {
      game.current = state;
      for (const listener of [...listeners]) listener(state);
    },
    listenerCount: () => listeners.size,
  };
  return game;
}

function deferredJev() {
  const pending = [];
  return {
    pending,
    chooseOption: (state, question) =>
      new Promise((resolve) => {
        pending.push({ state, question, resolve });
      }),
  };
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

test('playMaze asks about the decision cell ahead once, plans the answer and takes it on that cell', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const decisions = [];
  let time = 0;
  const played = playMaze({ game, jev, signal: new AbortController().signal, onDecision: (decision) => decisions.push(decision), now: () => (time += 5) });
  assert.equal(game.starts, 1);
  assert.equal(jev.pending.length, 1, 'the junction ahead of the start is asked about at once');
  assert.deepEqual(Object.keys(jev.pending[0].question.criteria), ['up', 'left']);
  assert.deepEqual(jev.pending[0].state.decisionCell, { x: 8, y: 15, cellsAway: 2 });

  game.send({ ...startMazeGame(), tick: 1, player: player(9, 15, 'left') });
  assert.equal(jev.pending.length, 1, 'one question at a time');
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 0.75 });
  await settle();
  assert.deepEqual(game.queued, [], 'the answer waits for the decision cell');
  game.send({ ...startMazeGame(), tick: 2, player: player(8, 15, 'left') });
  assert.deepEqual(game.queued, ['up']);
  assert.equal(jev.pending.length, 1, 'the same cell is not asked about again');

  game.send({ ...startMazeGame(), tick: 3, player: player(8, 14, 'up') });
  assert.deepEqual(jev.pending[1].state.decisionCell, { x: 8, y: 13, cellsAway: 1 });
  jev.pending[1].resolve({ ok: false, reason: 'timeout' });
  await settle();
  game.send({ ...startMazeGame(), tick: 4, player: player(8, 14, 'up') });
  assert.equal(jev.pending.length, 3, 'a failed answer is asked again');
  jev.pending[2].resolve({ ok: true, choice: 'left', confidence: 0.5 });
  await settle();

  game.send({ ...startMazeGame(), status: 'over', score: 340, level: 2, tick: 6 });
  const result = await played;
  assert.deepEqual(result, { ok: true, score: 340, level: 2, decisions: 3, applied: 2, failures: 1 });
  assert.deepEqual(game.queued, ['up']);
  assert.deepEqual(decisions, [
    { seq: 1, tick: 0, direction: 'up', confidence: 0.75, latencyMs: 5, outcome: 'applied' },
    { seq: 2, tick: 3, direction: null, confidence: null, latencyMs: 5, outcome: 'timeout' },
    { seq: 3, tick: 4, direction: 'left', confidence: 0.5, latencyMs: 5, outcome: 'applied' },
  ]);
  assert.equal(game.listenerCount(), 0);
});

test('an answer that comes after the player passed the decision cell or lost a life is late and not queued', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const decisions = [];
  const played = playMaze({ game, jev, signal: new AbortController().signal, onDecision: (decision) => decisions.push(decision) });
  game.send({ ...startMazeGame(), tick: 1, player: player(9, 15, 'left') });
  game.send({ ...startMazeGame(), tick: 2, player: player(8, 15, 'left') });
  game.send({ ...startMazeGame(), tick: 3, player: player(7, 15, 'left') });
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 0.9 });
  await settle();

  game.send({ ...startMazeGame(), tick: 4, player: player(7, 15, 'left') });
  assert.deepEqual(jev.pending[1].state.decisionCell, { x: 6, y: 15, cellsAway: 1 });
  game.send({ ...startMazeGame(), tick: 5, lives: 2 });
  jev.pending[1].resolve({ ok: true, choice: 'down', confidence: 0.9 });
  await settle();

  game.send({ ...startMazeGame(), tick: 6, lives: 2, player: player(8, 15, null) });
  assert.deepEqual(jev.pending[2].state.decisionCell, { x: 8, y: 15, cellsAway: 0 });
  jev.pending[2].resolve({ ok: true, choice: 'right', confidence: 0.9 });
  await settle();

  game.send({ ...startMazeGame(), status: 'over', tick: 7 });
  await played;
  assert.deepEqual(game.queued, ['right'], 'only the answer for the cell the player stands on is queued');
  assert.deepEqual(decisions.map((decision) => [decision.tick, decision.direction, decision.outcome]), [
    [0, 'up', 'late'],
    [4, 'down', 'late'],
    [6, 'right', 'applied'],
  ]);
});

test('a planned turn is dropped when a life is lost before the player reaches its cell', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const played = playMaze({ game, jev, signal: new AbortController().signal });
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 1 });
  await settle();
  game.send({ ...startMazeGame(), tick: 1, lives: 2 });
  game.send({ ...startMazeGame(), tick: 2, lives: 2, player: player(8, 15, 'left') });
  jev.pending[1].resolve({ ok: false, reason: 'timeout' });
  await settle();
  game.send({ ...startMazeGame(), status: 'over', tick: 3 });
  assert.equal((await played).applied, 1);
  assert.deepEqual(game.queued, []);
});

test('a restart during a run starts a new round: the planned turn is dropped and the first junction is asked again', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const decisions = [];
  const played = playMaze({ game, jev, signal: new AbortController().signal, onDecision: (decision) => decisions.push(decision) });
  game.send({ ...startMazeGame(), tick: 5, player: player(9, 15, 'left') });
  game.send({ ...startMazeGame(), tick: 0 });
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 1 });
  await settle();
  game.send({ ...startMazeGame(), tick: 1, player: player(9, 15, 'left') });
  assert.equal(jev.pending.length, 2, 'the junction of the new game is asked about again');
  game.send({ ...startMazeGame(), tick: 2, player: player(8, 15, 'left') });
  assert.deepEqual(game.queued, [], 'the answer from before the restart is not taken');
  jev.pending[1].resolve({ ok: false, reason: 'timeout' });
  await settle();
  game.send({ ...startMazeGame(), status: 'over', tick: 3 });
  await played;
  assert.deepEqual(decisions.map((decision) => decision.outcome), ['late', 'timeout']);
});

test('a player that comes back to a decision cell it has left is asked about it again', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const decisions = [];
  const played = playMaze({ game, jev, signal: new AbortController().signal, onDecision: (decision) => decisions.push(decision) });
  game.send({ ...startMazeGame(), tick: 1, player: player(8, 15, 'left') });
  game.send({ ...startMazeGame(), tick: 2, player: player(7, 15, 'left') });
  game.send({ ...startMazeGame(), tick: 3, player: player(7, 15, 'right') });
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 1 });
  await settle();
  game.send({ ...startMazeGame(), tick: 4, player: player(7, 15, 'right') });
  assert.equal(jev.pending.length, 2, 'the cell it left is asked about again');
  assert.deepEqual(jev.pending[1].state.decisionCell, { x: 8, y: 15, cellsAway: 1 });
  jev.pending[1].resolve({ ok: true, choice: 'up', confidence: 1 });
  await settle();
  game.send({ ...startMazeGame(), tick: 5, player: player(8, 15, 'right') });
  assert.deepEqual(game.queued, ['up']);
  game.send({ ...startMazeGame(), status: 'over', tick: 6 });
  await played;
  assert.deepEqual(decisions.map((decision) => decision.outcome), ['late', 'applied']);
});

test('playMaze takes a corner by itself, without asking Jev, also while a question is in flight', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const decisions = [];
  const played = playMaze({ game, jev, signal: new AbortController().signal, onDecision: (decision) => decisions.push(decision) });
  game.send({ ...startMazeGame(), tick: 1, player: player(1, 15, 'left') });
  assert.deepEqual(game.queued, ['up']);
  game.send({ ...startMazeGame(), tick: 2, player: { ...player(1, 15, 'left'), queuedDirection: 'up' } });
  assert.deepEqual(game.queued, ['up'], 'a turn already queued is not queued again');
  game.send({ ...startMazeGame(), tick: 3, player: player(1, 21, 'down') });
  assert.deepEqual(game.queued, ['up', 'right']);
  assert.equal(jev.pending.length, 1, 'only the question asked at the start');
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 1 });
  await settle();
  game.send({ ...startMazeGame(), status: 'over', tick: 4 });
  const result = await played;
  assert.equal(result.decisions, 1);
  assert.deepEqual(decisions.map((decision) => [decision.tick, decision.outcome]), [[0, 'late']]);
});

test('a stopped run reports stopped-by-user and counts the question in flight as late', async () => {
  const game = fakeGame();
  const jev = deferredJev();
  const controller = new AbortController();
  const decisions = [];
  const played = playMaze({ game, jev, signal: controller.signal, onDecision: (decision) => decisions.push(decision) });
  controller.abort();
  jev.pending[0].resolve({ ok: true, choice: 'up', confidence: 1 });
  const result = await played;
  assert.deepEqual([result.ok, result.reason, result.failures], [false, 'stopped-by-user', 1]);
  assert.deepEqual(decisions.map((decision) => decision.outcome), ['late']);
  assert.deepEqual(game.queued, []);
});

test('a run whose signal is already aborted does not restart the game', async () => {
  const game = fakeGame();
  const controller = new AbortController();
  controller.abort();
  const result = await playMaze({ game, jev: deferredJev(), signal: controller.signal });
  assert.deepEqual(result, { ok: false, reason: 'stopped-by-user', score: 0, level: 1, decisions: 0, applied: 0, failures: 0 });
  assert.equal(game.starts, 0);
});

test('a Jev client that throws ends the run with internal-error', async () => {
  const game = fakeGame();
  const jev = { chooseOption: async () => { throw new Error('boom'); } };
  const played = playMaze({ game, jev, signal: new AbortController().signal });
  game.send({ ...startMazeGame(), player: player(8, 15, 'left') });
  assert.deepEqual((await played).reason, 'internal-error');
});

function runnerWith(overrides = {}) {
  const events = [];
  const runner = createMazeAgentRunner({
    env: { JEV_MAF_LAB: 'key' },
    game: { state: () => ({ score: 30, level: 1 }) },
    broadcastEvent: (name, data) => events.push({ name, data }),
    createJevClient: () => ({}),
    playMaze: ({ signal, onDecision }) =>
      new Promise((resolve) => {
        onDecision({ seq: 1, tick: 4, direction: 'up', confidence: 1, latencyMs: 5, outcome: 'applied' });
        signal.addEventListener('abort', () => resolve({ ok: false, reason: 'stopped-by-user', score: 30, level: 1, decisions: 1, applied: 1, failures: 0 }));
      }),
    ...overrides,
  });
  return { runner, events };
}

test('the runner plays one run at a time and reports its start, decisions and end', async () => {
  const { runner, events } = runnerWith();
  assert.deepEqual(runner.start(), { ok: true, run: 1 });
  assert.deepEqual(runner.start(), { ok: false, reason: 'agent-running' });
  assert.deepEqual(await runner.stop(), { ok: true, run: 1 });
  assert.deepEqual(await runner.stop(), { ok: false, reason: 'agent-not-running' });
  assert.deepEqual(events, [
    { name: 'maze-agent', data: { run: 1, status: 'started' } },
    { name: 'maze-decision', data: { run: 1, seq: 1, tick: 4, direction: 'up', confidence: 1, latencyMs: 5, outcome: 'applied' } },
    { name: 'maze-agent', data: { run: 1, status: 'ended', ok: false, score: 30, level: 1, decisions: 1, applied: 1, failures: 0, reason: 'stopped-by-user' } },
  ]);
  assert.deepEqual(runner.start(), { ok: true, run: 2 });
  await runner.stop();
});

test('the runner checks the key before the Jev settings', () => {
  assert.deepEqual(runnerWith({ env: { JEV_BASE_URL: 'http://example.com' } }).runner.start(), { ok: false, reason: 'missing-key' });
  assert.deepEqual(runnerWith({ env: { JEV_MAF_LAB: 'key', JEV_BASE_URL: 'http://example.com' } }).runner.start(), { ok: false, reason: 'invalid-jev-base-url' });
  assert.deepEqual(runnerWith({ env: { JEV_MAF_LAB: 'key', MAZE_JEV_TIMEOUT_MS: 'slow' } }).runner.start(), { ok: false, reason: 'invalid-maze-jev-timeout-ms' });
});

test('a finished run ends ok without a reason, and a failing run ends with internal-error', async () => {
  const finished = runnerWith({ playMaze: async () => ({ ok: true, score: 900, level: 2, decisions: 4, applied: 4, failures: 0 }) });
  finished.runner.start();
  await finished.runner.settled();
  assert.deepEqual(finished.events.at(-1).data, { run: 1, status: 'ended', ok: true, score: 900, level: 2, decisions: 4, applied: 4, failures: 0 });

  const failing = runnerWith({ playMaze: async () => { throw new Error('boom'); } });
  failing.runner.start();
  await failing.runner.settled();
  assert.deepEqual(failing.events.at(-1).data, { run: 1, status: 'ended', ok: false, score: 30, level: 1, decisions: 0, applied: 0, failures: 0, reason: 'internal-error' });
  assert.deepEqual(await failing.runner.stop(), { ok: false, reason: 'agent-not-running' });
});

// A Jev stand-in that always picks the first way it is offered.
async function startFakeJev(t) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      const parsed = JSON.parse(body);
      requests.push({ authorization: request.headers.authorization, url: request.url, body: parsed });
      const [choice] = Object.keys(parsed.questions.direction.criteria);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ model: 'jev-test', answers: { direction: { type: 'choice', choice, confidence: 0.9 } }, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { requests, url: `http://${HOST}:${server.address().port}` };
}

async function waitFor(condition) {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 5));
}

test('Jev plays the maze app end to end through the runner and its answers steer the player', TEST_OPTIONS, async (t) => {
  const jevServer = await startFakeJev(t);
  const events = [];
  let broadcastEvent;
  const app = createMazeApp({
    tickMs: 200,
    boardDirectory: joinPath(tmpdir(), 'race-lab-no-maze-board'),
    clock: { setInterval: () => 'handle', clearInterval: () => {} },
    random: () => 0,
    agent: (collaborators) => {
      broadcastEvent = collaborators.broadcastEvent;
      return createMazeAgentRunner({
        env: { JEV_MAF_LAB: 'secret', JEV_BASE_URL: jevServer.url },
        ...collaborators,
        broadcastEvent: (name, data) => {
          events.push({ name, data });
          broadcastEvent(name, data);
        },
      });
    },
  });
  t.after(() => app.close());
  const server = http.createServer((request, response) => app.handle(request, response, request.url));
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://${HOST}:${server.address().port}`;

  const started = await fetch(`${base}/api/maze/agent`, { method: 'POST' });
  assert.deepEqual([started.status, await started.json()], [202, { run: 1, status: 'started' }]);
  assert.equal(app.getState().status, 'running');
  await waitFor(() => events.some((event) => event.name === 'maze-decision'));
  const decision = events.find((event) => event.name === 'maze-decision').data;
  assert.deepEqual([decision.run, decision.seq, decision.tick, decision.direction, decision.outcome], [1, 1, 0, 'up', 'applied']);
  assert.equal(jevServer.requests[0].authorization, 'Bearer secret');
  assert.equal(jevServer.requests[0].url, '/v1/systemone');
  assert.deepEqual(Object.keys(jevServer.requests[0].body.state.options), ['up', 'left']);
  app.step();
  app.step();
  app.step();
  assert.deepEqual([app.getState().player.x, app.getState().player.y], [8, 14], 'the answer is taken at the junction');

  const stopped = await fetch(`${base}/api/maze/agent/stop`, { method: 'POST' });
  assert.deepEqual([stopped.status, await stopped.json()], [200, { run: 1, status: 'stopped' }]);
  assert.deepEqual(events.at(-1).data.reason, 'stopped-by-user');
});
