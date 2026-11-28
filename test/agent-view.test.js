import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AGENT_NOTICE_TEXT,
  applyAgentEvent,
  applyDecision,
  createAgentControls,
  formatDecision,
  initialAgentView,
  isStartEnabled,
  isStopEnabled,
  lineTexts,
  markStartAnswered,
  markStartRequested,
  markStopAnswered,
  markStopRequested,
  markStreamError,
  markStreamOpen,
  parseAgentData,
  parseDecisionData,
} from '../public/agent-view.js';

const GENERIC_TEXT = 'The game server refused the request';
const UNREACHABLE_TEXT = 'Could not reach the game server';
const RAW_TEXT = 'Error: ECONNREFUSED 127.0.0.1:443 at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1555:16)';

const started = (run, lives = 3) => ({ status: 'started', run, lives });
const ended = (run, ok = true) => ({ status: 'ended', run, ok });
const decisionOf = (run, seq, extra = {}) => ({
  run,
  seq,
  life: 1,
  tick: seq * 10,
  direction: 'up',
  confidence: 0.5,
  latencyMs: 12,
  outcome: 'applied',
  ...extra,
});
const tickOf = (text) => Number(/^tick +(\d+)/.exec(text)[1]);
const ticksOf = (view) => lineTexts(view).map(tickOf);
const reduceDecisions = (view, decisions) => decisions.reduce(applyDecision, view);
const answer = (overrides) => ({ ok: true, notice: null, active: true, run: 1, ...overrides });

// ---------------------------------------------------------------- parsing

const validDecision = decisionOf(2, 5);

test('parseDecisionData accepts a valid frame and keeps exactly the known fields', () => {
  const parsed = parseDecisionData(JSON.stringify({ ...validDecision, extra: 'x' }));
  assert.deepEqual(parsed, { ok: true, frame: validDecision });
});

test('parseDecisionData accepts null direction, confidence and latency', () => {
  const frame = decisionOf(1, 1, { direction: null, confidence: null, latencyMs: null, outcome: 'timeout' });
  assert.deepEqual(parseDecisionData(JSON.stringify(frame)), { ok: true, frame });
});

const INVALID_DECISIONS = [
  ['a negative run', { run: -1 }],
  ['a fractional seq', { seq: 1.5 }],
  ['a string life', { life: '1' }],
  ['a missing tick', { tick: undefined }],
  ['an unknown direction', { direction: 'north' }],
  ['a prototype-key direction', { direction: 'constructor' }],
  ['a string confidence', { confidence: '0.5' }],
  ['a missing confidence', { confidence: undefined }],
  ['a fractional latency', { latencyMs: 1.5 }],
  ['a negative latency', { latencyMs: -1 }],
  ['an unknown outcome', { outcome: 'exploded' }],
  ['a prototype-key outcome', { outcome: 'toString' }],
];

for (const [label, change] of INVALID_DECISIONS) {
  test(`parseDecisionData rejects ${label}`, () => {
    assert.deepEqual(parseDecisionData(JSON.stringify({ ...validDecision, ...change })), { ok: false });
  });
}

for (const [label, text] of [
  ['text that is not JSON', RAW_TEXT],
  ['an empty string', ''],
  ['null', 'null'],
  ['an array', '[]'],
  ['a number', '7'],
]) {
  test(`parseDecisionData and parseAgentData reject ${label}`, () => {
    assert.deepEqual(parseDecisionData(text), { ok: false });
    assert.deepEqual(parseAgentData(text), { ok: false });
  });
}

test('parseAgentData accepts started and ended frames and keeps only the known fields', () => {
  assert.deepEqual(parseAgentData('{"run":1,"status":"started","lives":10,"x":1}'), { ok: true, frame: started(1, 10) });
  assert.deepEqual(parseAgentData('{"run":2,"status":"ended","ok":false,"reason":"unreachable"}'), { ok: true, frame: ended(2, false) });
});

for (const [label, text] of [
  ['an unknown status', '{"run":1,"status":"paused"}'],
  ['a started frame without lives', '{"run":1,"status":"started"}'],
  ['a started frame with a negative run', '{"run":-1,"status":"started","lives":1}'],
  ['a started frame with a string lives', '{"run":1,"status":"started","lives":"3"}'],
  ['an ended frame without ok', '{"run":1,"status":"ended"}'],
  ['an ended frame with a string ok', '{"run":1,"status":"ended","ok":"true"}'],
  ['an ended frame with a fractional run', '{"run":1.2,"status":"ended","ok":true}'],
]) {
  test(`parseAgentData rejects ${label}`, () => {
    assert.deepEqual(parseAgentData(text), { ok: false });
  });
}

test('an invalid frame is rejected by both parsers, so the view stays unchanged', () => {
  const view = reduceDecisions(applyAgentEvent(initialAgentView(), started(1)), [decisionOf(1, 1)]);
  const snapshot = structuredClone(view);

  for (const text of [RAW_TEXT, '{"run":1}', JSON.stringify({ ...validDecision, outcome: 'nope' })]) {
    assert.equal(parseDecisionData(text).ok || parseAgentData(text).ok, false);
  }

  assert.deepEqual(view, snapshot);
  assert.deepEqual(ticksOf(view), [10]);
});

// ---------------------------------------------------------------- formatting

test('formatDecision shows all values with two decimals for confidence', () => {
  assert.equal(
    formatDecision(decisionOf(1, 3, { life: 2, tick: 7, direction: 'left', confidence: 0.5, latencyMs: 120 })),
    'tick      7  life    2  left   conf 0.50    120 ms  applied',
  );
  assert.match(formatDecision(decisionOf(1, 1, { confidence: 0.123456 })), /conf 0\.12 /);
  assert.match(formatDecision(decisionOf(1, 1, { confidence: 1 })), /conf 1\.00 /);
});

test('formatDecision shows null direction, confidence and latency as a dash', () => {
  const text = formatDecision(decisionOf(1, 1, { direction: null, confidence: null, latencyMs: null, outcome: 'timeout' }));
  assert.equal(text, 'tick     10  life    1  -      conf    -      - ms  timeout');
});

test('formatDecision keeps a zero latency and a zero confidence', () => {
  assert.equal(formatDecision(decisionOf(1, 1, { confidence: 0, latencyMs: 0 })), 'tick     10  life    1  up     conf 0.00      0 ms  applied');
});

test('formatDecision keeps every column at the same position as values grow and directions change', () => {
  const lines = [
    decisionOf(1, 1, { tick: 9, life: 1, direction: 'up', latencyMs: 9 }),
    decisionOf(1, 2, { tick: 10, life: 10, direction: 'down', latencyMs: 120 }),
    decisionOf(1, 3, { tick: 100, life: 100, direction: 'left', latencyMs: 1000 }),
    decisionOf(1, 4, { tick: 999999, life: 1000, direction: 'right', latencyMs: 60000 }),
    decisionOf(1, 5, { direction: null, confidence: null, latencyMs: null, outcome: 'timeout' }),
  ].map(formatDecision);
  const columnStarts = (line) => [/life/, /(?<=life +\d+  )\S/, /conf/, / ms/, /(?<= ms  )\S/].map((column) => line.search(column));
  for (const line of lines) {
    assert.deepEqual(columnStarts(line), columnStarts(lines[0]));
  }
});

// ---------------------------------------------------------------- ordering

test('lines are shown newest ask first by seq descending, also when seq arrives out of order', () => {
  const view = reduceDecisions(initialAgentView(), [decisionOf(1, 1), decisionOf(1, 3), decisionOf(1, 2)]);
  assert.deepEqual(ticksOf(view), [30, 20, 10]);
});

test('a late decision of an older seq settles below the newer lines', () => {
  const view = reduceDecisions(initialAgentView(), [decisionOf(1, 2), decisionOf(1, 1, { outcome: 'late' })]);
  assert.deepEqual(ticksOf(view), [20, 10]);
});

test('the newest run comes first, then seq descending', () => {
  let view = applyAgentEvent(initialAgentView(), started(1));
  view = reduceDecisions(view, [decisionOf(1, 1), decisionOf(1, 2)]);
  view = applyAgentEvent(view, ended(1));
  view = applyAgentEvent(view, started(2));
  view = reduceDecisions(view, [decisionOf(2, 1, { tick: 101 }), decisionOf(2, 2, { tick: 102 })]);
  assert.deepEqual(ticksOf(view), [102, 101, 20, 10]);
});

test('a run number that restarts after a server restart still sorts above the older runs', () => {
  let view = applyAgentEvent(initialAgentView(), started(1));
  view = reduceDecisions(view, [decisionOf(1, 1)]);
  view = applyAgentEvent(applyAgentEvent(view, ended(1)), started(2));
  view = reduceDecisions(view, [decisionOf(2, 1, { tick: 201 })]);

  view = markStreamError(view);
  view = markStreamOpen(view);
  view = applyAgentEvent(view, started(1));
  view = reduceDecisions(view, [decisionOf(1, 1, { tick: 301 })]);

  assert.deepEqual(ticksOf(view), [301, 201, 10]);
});

test('a missed ended event, a reconnect and a reused run number put the new run on top and active', () => {
  let view = applyAgentEvent(initialAgentView(), started(1));
  view = reduceDecisions(view, [decisionOf(1, 1, { tick: 11 })]);
  view = markStreamOpen(view);
  assert.equal(isStartEnabled(view), true);

  view = reduceDecisions(view, [decisionOf(1, 1, { tick: 22 })]);

  assert.deepEqual(ticksOf(view), [22, 11]);
  assert.equal(view.activeRun, 1);
  assert.equal(isStartEnabled(view), false);
});

test('a run number reused after a reconnect is not treated as ended because of the earlier epoch', () => {
  let view = applyAgentEvent(applyAgentEvent(initialAgentView(), started(1)), ended(1));
  view = markStreamOpen(view);
  view = markStartAnswered(markStartRequested(view), answer({ run: 1 }));
  assert.equal(view.activeRun, 1);
  assert.equal(isStartEnabled(view), false);
});

test('a run number reused after its ended event within one connection starts a fresh newest run', () => {
  let view = applyAgentEvent(initialAgentView(), started(1));
  view = reduceDecisions(view, [decisionOf(1, 1, { tick: 11 })]);
  view = applyAgentEvent(applyAgentEvent(view, ended(1)), started(1));
  view = reduceDecisions(view, [decisionOf(1, 1, { tick: 22 })]);
  assert.deepEqual(ticksOf(view), [22, 11]);
  assert.equal(view.activeRun, 1);
});

// ---------------------------------------------------------------- button transitions (D7)

test('a fresh view enables the button', () => {
  assert.equal(isStartEnabled(initialAgentView()), true);
});

test('a pending request disables the button and an answer without an active run enables it again', () => {
  const pending = markStartRequested(initialAgentView());
  assert.equal(isStartEnabled(pending), false);
  assert.equal(isStartEnabled(markStartAnswered(pending, answer({ ok: false, active: false, run: null }))), true);
});

test('a 202 answer disables the button until the ended event enables it', () => {
  let view = markStartAnswered(markStartRequested(initialAgentView()), answer({ run: 4 }));
  assert.equal(isStartEnabled(view), false);
  view = applyAgentEvent(view, started(4));
  assert.equal(isStartEnabled(view), false);
  view = applyAgentEvent(view, ended(4));
  assert.equal(isStartEnabled(view), true);
});

test('a started event of any client disables the button', () => {
  assert.equal(isStartEnabled(applyAgentEvent(initialAgentView(), started(1))), false);
});

test('a decision of an unended run disables the button', () => {
  const view = applyDecision(initialAgentView(), decisionOf(1, 1));
  assert.equal(view.activeRun, 1);
  assert.equal(isStartEnabled(view), false);
});

test('a late decision of an already ended run does not disable the button', () => {
  let view = applyAgentEvent(applyAgentEvent(initialAgentView(), started(1)), ended(1));
  view = applyDecision(view, decisionOf(1, 1, { outcome: 'late' }));
  assert.equal(isStartEnabled(view), true);
  assert.equal(view.lines.length, 1);
});

test('an ended event of another run keeps the active run disabled', () => {
  const view = applyAgentEvent(applyAgentEvent(initialAgentView(), started(2)), ended(1));
  assert.equal(isStartEnabled(view), false);
});

test('an ended event of any run enables the button when only the active state is unknown', () => {
  const conflict = markStartAnswered(markStartRequested(initialAgentView()), answer({ ok: false, active: true, run: null }));
  assert.equal(isStartEnabled(conflict), false);
  assert.equal(isStartEnabled(applyAgentEvent(conflict, ended(9))), true);
});

test('a 409 disables the button until an ended event, and a started event pins the run number', () => {
  let view = markStartAnswered(markStartRequested(initialAgentView()), answer({ ok: false, active: true, run: null }));
  assert.equal(isStartEnabled(view), false);
  view = applyAgentEvent(view, started(3));
  assert.equal(view.unknownRunActive, false);
  assert.equal(view.activeRun, 3);
  assert.equal(isStartEnabled(applyAgentEvent(view, ended(3))), true);
});

test('a fast failure whose ended event arrives before the 202 leaves the button enabled', () => {
  let view = markStartRequested(initialAgentView());
  view = applyAgentEvent(view, started(1));
  view = applyAgentEvent(view, ended(1, false));
  view = markStartAnswered(view, answer({ run: 1 }));
  assert.equal(view.activeRun, null);
  assert.equal(isStartEnabled(view), true);
});

test('a stream open or error resets an active run and enables the button', () => {
  const active = applyAgentEvent(initialAgentView(), started(1));
  assert.equal(isStartEnabled(markStreamOpen(active)), true);
  assert.equal(isStartEnabled(markStreamError(active)), true);
});

test('a stream open starts a new epoch and keeps the lines and the pending state', () => {
  const view = markStreamOpen(markStartRequested(reduceDecisions(initialAgentView(), [decisionOf(1, 1)])));
  assert.equal(view.epoch, 1);
  assert.equal(view.pending, true);
  assert.equal(view.lines.length, 1);
});

// ---------------------------------------------------------------- startAgent

function fakeFetch(respond) {
  const calls = [];
  const fetch = async (...args) => {
    calls.push(args);
    return respond();
  };
  return { fetch, calls };
}

const jsonResponse = (status, body) => ({ status, json: async () => body });
const unparsableResponse = (status) => ({
  status,
  json: async () => {
    throw new SyntaxError(RAW_TEXT);
  },
});

test('startAgent posts to /api/agent without a body', async () => {
  const { fetch, calls } = fakeFetch(() => jsonResponse(202, { run: 1, status: 'started', lives: 10 }));
  await createAgentControls({ fetch }).startAgent();
  assert.deepEqual(calls, [['/api/agent', { method: 'POST' }]]);
});

test('startAgent turns a 202 into an active run without a notice', async () => {
  const { fetch } = fakeFetch(() => jsonResponse(202, { run: 7, status: 'started', lives: 10 }));
  assert.deepEqual(await createAgentControls({ fetch }).startAgent(), { ok: true, notice: null, active: true, run: 7 });
});

const REFUSALS = [
  [409, 'agent-running', AGENT_NOTICE_TEXT.running, true],
  [503, 'missing-key', AGENT_NOTICE_TEXT.missingKey, false],
  [503, 'invalid-lives', AGENT_NOTICE_TEXT.invalidLives, false],
  [503, 'invalid-jev-base-url', AGENT_NOTICE_TEXT.invalidJevBaseUrl, false],
  [503, 'invalid-jev-timeout-ms', AGENT_NOTICE_TEXT.invalidJevTimeoutMs, false],
  [503, 'something-else', GENERIC_TEXT, false],
  [409, 'missing-key', GENERIC_TEXT, false],
  [404, 'not-found', GENERIC_TEXT, false],
  [500, 'internal', GENERIC_TEXT, false],
  [418, 'teapot', GENERIC_TEXT, false],
];

for (const [status, error, notice, active] of REFUSALS) {
  test(`startAgent answers ${status} ${error} with its fixed notice and ${active ? 'a disabled' : 'an enabled'} button`, async () => {
    const { fetch } = fakeFetch(() => jsonResponse(status, { error }));
    const result = await createAgentControls({ fetch }).startAgent();
    assert.deepEqual(result, { ok: false, notice, active, run: null });
    const view = markStartAnswered(markStartRequested(initialAgentView()), result);
    assert.equal(isStartEnabled(view), !active);
  });
}

test('fixed notice texts match the plan', () => {
  assert.equal(AGENT_NOTICE_TEXT.running, 'An agent run is already active');
  assert.equal(AGENT_NOTICE_TEXT.missingKey, 'The server has no Jev key');
  assert.equal(AGENT_NOTICE_TEXT.invalidLives, "The server's LIVES setting is invalid");
  assert.equal(AGENT_NOTICE_TEXT.invalidJevBaseUrl, "The server's JEV_BASE_URL setting is invalid");
  assert.equal(AGENT_NOTICE_TEXT.invalidJevTimeoutMs, "The server's JEV_TIMEOUT_MS setting is invalid");
  assert.equal(AGENT_NOTICE_TEXT.rejected, GENERIC_TEXT);
  assert.equal(AGENT_NOTICE_TEXT.unreachable, UNREACHABLE_TEXT);
});

for (const status of [404, 500, 418, 503, 409]) {
  test(`startAgent with an unparsable ${status} body enables the button with the generic text`, async () => {
    const { fetch } = fakeFetch(() => unparsableResponse(status));
    const result = await createAgentControls({ fetch }).startAgent();
    assert.deepEqual(result, { ok: false, notice: GENERIC_TEXT, active: false, run: null });
    assert.equal(isStartEnabled(markStartAnswered(markStartRequested(initialAgentView()), result)), true);
  });
}

for (const [label, body] of [
  ['a missing run', { status: 'started' }],
  ['a wrong status', { run: 1, status: 'nope' }],
  ['a negative run', { run: -2, status: 'started' }],
  ['a null body', null],
]) {
  test(`startAgent with a 202 and ${label} is refused with the generic text and an enabled button`, async () => {
    const { fetch } = fakeFetch(() => jsonResponse(202, body));
    const result = await createAgentControls({ fetch }).startAgent();
    assert.deepEqual(result, { ok: false, notice: GENERIC_TEXT, active: false, run: null });
    assert.equal(isStartEnabled(markStartAnswered(markStartRequested(initialAgentView()), result)), true);
  });
}

test('startAgent with a 202 and an unparsable body is refused with the generic text', async () => {
  const { fetch } = fakeFetch(() => unparsableResponse(202));
  assert.deepEqual(await createAgentControls({ fetch }).startAgent(), { ok: false, notice: GENERIC_TEXT, active: false, run: null });
});

test('startAgent with a thrown fetch reports the fixed unreachable text, never the raw error, and enables the button', async () => {
  const fetch = async () => {
    throw new TypeError(RAW_TEXT);
  };
  const result = await createAgentControls({ fetch }).startAgent();
  assert.deepEqual(result, { ok: false, notice: UNREACHABLE_TEXT, active: false, run: null });
  assert.ok(!JSON.stringify(result).includes('ECONNREFUSED'));
  assert.equal(isStartEnabled(markStartAnswered(markStartRequested(initialAgentView()), result)), true);
});

// ---------------------------------------------------------------- raw error text

const RAW_ERROR_VALUES = [
  ['a raw error text inside the error field', RAW_TEXT],
  ['the prototype key constructor', 'constructor'],
  ['the prototype key toString', 'toString'],
  ['the prototype key __proto__', '__proto__'],
  ['a number', 503],
  ['an object', { message: RAW_TEXT }],
  ['an array', [RAW_TEXT]],
  ['null', null],
  ['a boolean', true],
];

for (const status of [409, 503, 500]) {
  for (const [label, error] of RAW_ERROR_VALUES) {
    test(`a ${status} with ${label} gives exactly the generic text`, async () => {
      const { fetch } = fakeFetch(() => jsonResponse(status, { error }));
      const result = await createAgentControls({ fetch }).startAgent();
      assert.equal(result.notice, GENERIC_TEXT);
      assert.equal(result.active, false);
      assert.ok(!JSON.stringify(result).includes('ECONNREFUSED'));
    });
  }
}

test('a raw text body that is not JSON gives exactly the generic text', async () => {
  const { fetch } = fakeFetch(() => unparsableResponse(502));
  const result = await createAgentControls({ fetch }).startAgent();
  assert.equal(result.notice, GENERIC_TEXT);
  assert.ok(!result.notice.includes('ECONNREFUSED'));
});

// ---------------------------------------------------------------- B3: stop state and stopAgent

const activeView = (run = 1) => markStartAnswered(markStartRequested(initialAgentView()), answer({ run }));
const unknownActiveView = () => markStartAnswered(markStartRequested(initialAgentView()), answer({ run: null }));
const viewWithLines = (view) => reduceDecisions(view, [decisionOf(1, 1), decisionOf(1, 2)]);
const stopAnswer = (overrides) => ({ ok: true, notice: null, notRunning: false, ...overrides });

test('B3 AC1: the stop button is disabled when idle and while the start is pending', () => {
  assert.equal(isStopEnabled(initialAgentView()), false);
  assert.equal(isStopEnabled(markStartRequested(initialAgentView())), false);
});

test('B3 AC1: the stop button is enabled for an active run and for an unknown active run', () => {
  assert.equal(isStopEnabled(activeView()), true);
  assert.equal(isStopEnabled(unknownActiveView()), true);
});

test('B3 AC1: the stop button is disabled again when the run ended', () => {
  assert.equal(isStopEnabled(applyAgentEvent(activeView(), ended(1, false))), false);
});

test('B3 AC1: the stop button is disabled while the stop is pending', () => {
  assert.equal(isStopEnabled(markStopRequested(activeView())), false);
});

test('B3 AC2: markStopRequested records the active run as the target', () => {
  const view = markStopRequested(activeView(4));
  assert.equal(view.stopPending, true);
  assert.equal(view.stopTarget, 4);
});

test('B3 AC2: markStopRequested records an unknown target when the run number is unknown', () => {
  const view = markStopRequested(unknownActiveView());
  assert.equal(view.stopPending, true);
  assert.equal(view.stopTarget, 'unknown');
});

test('B3 AC2: a 200 answer clears the pending stop and leaves the active run for the ended event', () => {
  const view = markStopAnswered(markStopRequested(activeView(2)), stopAnswer());
  assert.equal(view.stopPending, false);
  assert.equal(view.stopTarget, null);
  assert.equal(view.activeRun, 2);
  assert.equal(isStopEnabled(view), true);
});

test('B3 AC2: a not-running answer clears the recorded run so Start agent is enabled again', () => {
  const view = markStopAnswered(markStopRequested(activeView(2)), stopAnswer({ ok: false, notRunning: true }));
  assert.equal(view.activeRun, null);
  assert.equal(isStartEnabled(view), true);
  assert.equal(isStopEnabled(view), false);
});

test('B3 AC2: a not-running answer keeps a newer run that started meanwhile', () => {
  const requested = markStopRequested(activeView(2));
  const newer = applyAgentEvent(applyAgentEvent(requested, ended(2)), started(3));
  const view = markStopAnswered(newer, stopAnswer({ ok: false, notRunning: true }));
  assert.equal(view.activeRun, 3);
  assert.equal(isStopEnabled(view), true);
});

test('B3 AC2: a not-running answer for an unknown target clears the unknown active state', () => {
  const view = markStopAnswered(markStopRequested(unknownActiveView()), stopAnswer({ ok: false, notRunning: true }));
  assert.equal(view.unknownRunActive, false);
  assert.equal(isStartEnabled(view), true);
});

test('B3 AC2: a refused stop that is not a not-running answer leaves the active state', () => {
  const view = markStopAnswered(markStopRequested(activeView(2)), stopAnswer({ ok: false, notice: GENERIC_TEXT }));
  assert.equal(view.activeRun, 2);
  assert.equal(view.stopPending, false);
  assert.equal(isStopEnabled(view), true);
});

for (const [label, result] of [
  ['a 200', stopAnswer()],
  ['a not-running answer', stopAnswer({ ok: false, notRunning: true })],
  ['another refusal', stopAnswer({ ok: false, notice: GENERIC_TEXT })],
]) {
  test(`B3 AC4: the decision lines are kept on request and on ${label}`, () => {
    const requested = markStopRequested(viewWithLines(activeView()));
    const answered = markStopAnswered(requested, result);
    assert.deepEqual(lineTexts(requested), lineTexts(viewWithLines(activeView())));
    assert.deepEqual(lineTexts(answered), lineTexts(requested));
    assert.equal(lineTexts(answered).length, 2);
  });
}

test('B3 AC3: the not-running notice text is fixed', () => {
  assert.equal(AGENT_NOTICE_TEXT.notRunning, 'No agent run is active');
});

test('B3 AC2: stopAgent posts to /api/agent/stop without a body', async () => {
  const { fetch, calls } = fakeFetch(() => jsonResponse(200, { run: 1, status: 'stopped' }));
  await createAgentControls({ fetch }).stopAgent();
  assert.deepEqual(calls, [['/api/agent/stop', { method: 'POST' }]]);
});

test('B3 AC2: stopAgent turns a 200 with a valid body into success without a notice', async () => {
  const { fetch } = fakeFetch(() => jsonResponse(200, { run: 3, status: 'stopped' }));
  assert.deepEqual(await createAgentControls({ fetch }).stopAgent(), { ok: true, notice: null, notRunning: false });
});

for (const [label, body] of [
  ['a missing run', { status: 'stopped' }],
  ['a wrong status', { run: 1, status: 'started' }],
  ['a negative run', { run: -1, status: 'stopped' }],
  ['a null body', null],
]) {
  test(`B3 AC3: stopAgent with a 200 and ${label} is refused with the generic text`, async () => {
    const { fetch } = fakeFetch(() => jsonResponse(200, body));
    assert.deepEqual(await createAgentControls({ fetch }).stopAgent(), { ok: false, notice: GENERIC_TEXT, notRunning: false });
  });
}

test('B3 AC3: stopAgent with a 200 and an unparsable body is refused with the generic text', async () => {
  const { fetch } = fakeFetch(() => unparsableResponse(200));
  const result = await createAgentControls({ fetch }).stopAgent();
  assert.deepEqual(result, { ok: false, notice: GENERIC_TEXT, notRunning: false });
});

test('B3 AC2: stopAgent turns a 409 agent-not-running into the not-running notice', async () => {
  const { fetch } = fakeFetch(() => jsonResponse(409, { error: 'agent-not-running' }));
  assert.deepEqual(await createAgentControls({ fetch }).stopAgent(), {
    ok: false,
    notice: 'No agent run is active',
    notRunning: true,
  });
});

test('B3 AC3: stopAgent with a 409 of another error name gives the generic text and is not a not-running answer', async () => {
  const { fetch } = fakeFetch(() => jsonResponse(409, { error: 'agent-running' }));
  assert.deepEqual(await createAgentControls({ fetch }).stopAgent(), { ok: false, notice: GENERIC_TEXT, notRunning: false });
});

for (const [status, respond] of [
  [500, () => unparsableResponse(500)],
  [500, () => jsonResponse(500, { error: RAW_TEXT })],
  [404, () => jsonResponse(404, { error: 'not-found' })],
]) {
  test(`B3 C1: stopAgent with a ${status} answer gives the generic text and never the raw text`, async () => {
    const { fetch } = fakeFetch(respond);
    const result = await createAgentControls({ fetch }).stopAgent();
    assert.deepEqual(result, { ok: false, notice: GENERIC_TEXT, notRunning: false });
    assert.ok(!JSON.stringify(result).includes('ECONNREFUSED'));
  });
}

test('B3 C1: stopAgent with a thrown fetch reports the fixed unreachable text, never the raw error', async () => {
  const fetch = async () => {
    throw new Error(RAW_TEXT);
  };
  const result = await createAgentControls({ fetch }).stopAgent();
  assert.deepEqual(result, { ok: false, notice: UNREACHABLE_TEXT, notRunning: false });
  assert.ok(!JSON.stringify(result).includes('ECONNREFUSED'));
});
