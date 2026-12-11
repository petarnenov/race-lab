import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOARD_URL,
  MAX_DECISION_LINES,
  agentLine,
  applyAgentEvent,
  applyDecision,
  applyLayout,
  applyMaze,
  createMazeControls,
  decisionLine,
  describeHud,
  directionForKey,
  initialAgentLog,
  initialView,
  isPlayEnabled,
  isStopEnabled,
  markConnected,
  markDisconnected,
  markRequested,
  markStartAnswered,
  markStopAnswered,
  markStreamOpen,
  noticeFor,
  parseAgentData,
  parseDecisionData,
  parseLayoutData,
  parseMazeData,
} from '../public/maze-view.js';
import { TABS, tabFromHash } from '../public/tabs.js';

const LAYOUT = { width: 3, height: 2, tickMs: 200, walls: ['# #', '=  '] };
const STATE = {
  tick: 7,
  status: 'running',
  level: 2,
  lives: 3,
  score: 120,
  bestScore: 400,
  pauseTicks: 0,
  frightenedTicks: 0,
  player: { x: 1, y: 1, direction: 'left' },
  chasers: [],
  pellets: ['   ', ' . '],
  events: ['pellet'],
};
const GAME = { tick: 7, status: 'running', level: 2, lives: 3, score: 120, bestScore: 400, pauseTicks: 0 };
const DECISION = { run: 1, seq: 2, tick: 40, direction: 'up', confidence: 0.75, latencyMs: 31, outcome: 'applied' };
const ENDED = { run: 1, status: 'ended', ok: true, score: 900, level: 2, decisions: 12, applied: 10, failures: 2 };

const text = (value) => JSON.stringify(value);

test('the maze tab is one of the tabs and its board lives under /maze/', () => {
  assert.ok(TABS.includes('maze'));
  assert.equal(tabFromHash('#maze'), 'maze');
  assert.equal(BOARD_URL, '/maze/');
});

test('directionForKey maps arrows and WASD only while the maze tab is shown and the board has no focus', () => {
  const steer = (key, overrides = {}) => directionForKey({ key, withModifier: false, tab: 'maze', boardFocused: false, ...overrides });
  assert.deepEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map((key) => steer(key)), ['up', 'down', 'left', 'right']);
  assert.deepEqual(['w', 'S', 'a', 'D'].map((key) => steer(key)), ['up', 'down', 'left', 'right']);
  assert.equal(steer('x'), null);
  assert.equal(steer('toString'), null);
  assert.equal(steer('ArrowUp', { tab: 'snake' }), null);
  assert.equal(steer('ArrowUp', { boardFocused: true }), null);
});

test('directionForKey leaves keys held with Ctrl, Alt or Meta to the browser', () => {
  const steer = (key) => directionForKey({ key, withModifier: true, tab: 'maze', boardFocused: false });
  assert.equal(steer('s'), null);
  assert.equal(steer('ArrowLeft'), null);
});

test('parseLayoutData takes a layout whose walls match its size', () => {
  assert.deepEqual(parseLayoutData(text({ ...LAYOUT, extra: 1 })), { ok: true, frame: LAYOUT });
  assert.deepEqual(parseLayoutData(text({ ...LAYOUT, height: 3 })), { ok: false });
  assert.deepEqual(parseLayoutData(text({ ...LAYOUT, walls: ['# #', '='] })), { ok: false });
  assert.deepEqual(parseLayoutData(text({ ...LAYOUT, tickMs: -1 })), { ok: false });
  assert.deepEqual(parseLayoutData('not json'), { ok: false });
  assert.deepEqual(parseLayoutData('[]'), { ok: false });
});

test('parseMazeData keeps what the HUD shows and refuses a broken state', () => {
  assert.deepEqual(parseMazeData(text(STATE)), { ok: true, frame: GAME });
  assert.deepEqual(parseMazeData(text({ ...STATE, status: 'paused' })), { ok: false });
  assert.deepEqual(parseMazeData(text({ ...STATE, lives: -1 })), { ok: false });
  assert.deepEqual(parseMazeData(text({ ...STATE, pauseTicks: undefined })), { ok: false });
  assert.deepEqual(parseMazeData('null'), { ok: false });
});

test('parseAgentData reads the started and ended events of a run', () => {
  assert.deepEqual(parseAgentData(text({ run: 3, status: 'started' })), { ok: true, frame: { run: 3, status: 'started' } });
  assert.deepEqual(parseAgentData(text(ENDED)), { ok: true, frame: { ...ENDED, reason: null } });
  const stopped = { ...ENDED, ok: false, reason: 'stopped-by-user' };
  assert.deepEqual(parseAgentData(text(stopped)), { ok: true, frame: stopped });
  assert.deepEqual(parseAgentData(text({ ...ENDED, applied: 'x' })), { ok: false });
  assert.deepEqual(parseAgentData(text({ ...ENDED, ok: 'yes' })), { ok: false });
  assert.deepEqual(parseAgentData(text({ run: 3, status: 'paused' })), { ok: false });
  assert.deepEqual(parseAgentData(text({ status: 'started' })), { ok: false });
});

test('parseDecisionData takes decisions with known outcomes and nullable values', () => {
  assert.deepEqual(parseDecisionData(text({ ...DECISION, extra: true })), { ok: true, frame: DECISION });
  const empty = { ...DECISION, direction: null, confidence: null, latencyMs: null, outcome: 'timeout' };
  assert.deepEqual(parseDecisionData(text(empty)), { ok: true, frame: empty });
  assert.deepEqual(parseDecisionData(text({ ...DECISION, outcome: 'nope' })), { ok: false });
  assert.deepEqual(parseDecisionData(text({ ...DECISION, direction: 'north' })), { ok: false });
  assert.deepEqual(parseDecisionData(text({ ...DECISION, seq: 1.5 })), { ok: false });
});

test('describeHud shows score, Max Score, lives, level and the status of the connection and game', () => {
  assert.deepEqual(describeHud(initialView()), {
    scoreText: 'Score: 0',
    bestText: 'Max Score: 0',
    livesText: 'Lives: 0',
    levelText: 'Level: 0',
    statusText: 'Connecting…',
  });
  const running = applyMaze(applyLayout(initialView()), GAME);
  assert.deepEqual(describeHud(running), {
    scoreText: 'Score: 120',
    bestText: 'Max Score: 400',
    livesText: 'Lives: 3',
    levelText: 'Level: 2',
    statusText: 'Running',
  });
  assert.equal(describeHud(applyMaze(running, { ...GAME, pauseTicks: 4 })).statusText, 'Get ready…');
  assert.equal(describeHud(applyMaze(running, { ...GAME, status: 'ready' })).statusText, 'Press Start to play');
  assert.equal(describeHud(applyMaze(running, { ...GAME, status: 'over' })).statusText, 'Game over');
  assert.equal(describeHud(markDisconnected(running)).statusText, 'Connection lost, reconnecting…');
  assert.equal(describeHud(markConnected(markDisconnected(running))).statusText, 'Running');
});

test('decisionLine and agentLine format the log in fixed columns', () => {
  assert.equal(decisionLine(DECISION), 'tick     40  up     conf 0.75     31 ms  applied');
  assert.equal(
    decisionLine({ ...DECISION, direction: null, confidence: null, latencyMs: null, outcome: 'timeout' }),
    'tick     40  -      conf    -      - ms  timeout',
  );
  assert.equal(agentLine({ run: 2, status: 'started' }), '-- run 2 started');
  assert.equal(agentLine({ ...ENDED, reason: null }), '-- run 1 ended; score 900, level 2, 12 decisions (10 applied, 2 failed)');
  assert.equal(
    agentLine({ ...ENDED, ok: false, reason: 'stopped-by-user' }),
    '-- run 1 ended: stopped-by-user; score 900, level 2, 12 decisions (10 applied, 2 failed)',
  );
});

test('the agent log shows the newest line first and follows the run', () => {
  let log = applyAgentEvent(initialAgentLog(), { run: 1, status: 'started' });
  assert.equal(isPlayEnabled(log), false);
  assert.equal(isStopEnabled(log), true);
  log = applyDecision(log, DECISION);
  log = applyAgentEvent(log, { ...ENDED, reason: null });
  assert.deepEqual(log.lines.map((line) => line.slice(0, 11)), ['-- run 1 en', 'tick     40', '-- run 1 st']);
  assert.equal(isPlayEnabled(log), true);
  assert.equal(isStopEnabled(log), false);
});

test('the agent log keeps at most MAX_DECISION_LINES lines and a decision marks the run as going', () => {
  let log = markStreamOpen(initialAgentLog());
  for (let seq = 0; seq <= MAX_DECISION_LINES; seq += 1) log = applyDecision(log, { ...DECISION, seq, tick: seq });
  assert.equal(log.lines.length, MAX_DECISION_LINES);
  assert.match(log.lines[0], /^tick    200/);
  assert.equal(log.running, true);
  assert.equal(markStreamOpen(log).running, false);
});

test('requests disable both buttons until their answer, and answers set whether Jev plays', () => {
  const pending = markRequested(initialAgentLog());
  assert.equal(isPlayEnabled(pending), false);
  assert.equal(isStopEnabled(pending), false);
  assert.equal(markStartAnswered(pending, { ok: true }).running, true);
  assert.equal(markStartAnswered(pending, { ok: false, error: 'agent-running' }).running, true);
  assert.equal(markStartAnswered(pending, { ok: false, error: 'missing-key' }).running, false);
  const playing = markRequested({ ...initialAgentLog(), running: true });
  assert.equal(markStopAnswered(playing, { ok: true }).running, false);
  assert.equal(markStopAnswered(playing, { ok: false, error: 'agent-not-running' }).running, false);
  assert.equal(markStopAnswered(playing, { ok: false, error: 'internal-error' }).running, true);
  assert.equal(markStopAnswered(playing, { ok: true }).pending, false);
});

test('noticeFor explains refusals and stays quiet on success and not-running', () => {
  assert.equal(noticeFor({ ok: true }), '');
  assert.equal(noticeFor({ ok: false, error: 'not-running' }), '');
  assert.equal(noticeFor({ ok: false, error: 'unreachable' }), 'Could not reach the game server');
  assert.equal(noticeFor({ ok: false, error: 'missing-key' }), 'Jev cannot play: JEV_MAF_LAB is not set on the server');
  assert.equal(noticeFor({ ok: false, error: 'agent-running' }), 'Jev is already playing');
  assert.equal(noticeFor({ ok: false, error: 'agent-not-running' }), 'Jev is not playing');
  assert.equal(noticeFor({ ok: false, error: 'invalid-jev-base-url' }), "The server's JEV_BASE_URL setting is invalid");
  assert.equal(noticeFor({ ok: false, error: 'invalid-maze-jev-timeout-ms' }), "The server's MAZE_JEV_TIMEOUT_MS setting is invalid");
  assert.equal(noticeFor({ ok: false, error: 'invalid-direction' }), 'The game server refused the request');
});

function scriptedFetch(answers) {
  const calls = [];
  const fetch = async (path, init) => {
    calls.push({ path, init });
    const answer = answers.shift();
    return { status: answer.status, text: async () => answer.text };
  };
  return { fetch, calls };
}

test('the controls post to the maze API and read the error of a refusal', async () => {
  const { fetch, calls } = scriptedFetch([
    { status: 200, text: '{}' },
    { status: 409, text: '{"error":"not-running"}' },
    { status: 202, text: '{"run":1,"status":"started"}' },
    { status: 500, text: 'oops' },
  ]);
  const controls = createMazeControls({ fetch });

  assert.deepEqual(await controls.startGame(), { ok: true, status: 200 });
  assert.deepEqual(await controls.sendDirection('left'), { ok: false, status: 409, error: 'not-running' });
  assert.deepEqual(await controls.startAgent(), { ok: true, status: 202 });
  assert.deepEqual(await controls.stopAgent(), { ok: false, status: 500, error: 'refused' });
  assert.deepEqual(calls, [
    { path: '/api/maze/game', init: { method: 'POST' } },
    { path: '/api/maze/direction', init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"direction":"left"}' } },
    { path: '/api/maze/agent', init: { method: 'POST' } },
    { path: '/api/maze/agent/stop', init: { method: 'POST' } },
  ]);
});

test('the controls answer unreachable when fetch throws and refused when the body cannot be read', async () => {
  const offline = createMazeControls({ fetch: async () => { throw new TypeError('ECONNREFUSED'); } });
  assert.deepEqual(await offline.startGame(), { ok: false, status: 0, error: 'unreachable' });
  const unreadable = createMazeControls({ fetch: async () => ({ status: 413, text: async () => { throw new Error('gone'); } }) });
  assert.deepEqual(await unreadable.sendDirection('up'), { ok: false, status: 413, error: 'refused' });
});
