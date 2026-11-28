import { NOTICE_TEXT } from './snake-view.js';

export const AGENT_NOTICE_TEXT = Object.freeze({
  running: 'An agent run is already active',
  missingKey: 'The server has no Jev key',
  invalidLives: "The server's LIVES setting is invalid",
  invalidJevBaseUrl: "The server's JEV_BASE_URL setting is invalid",
  invalidJevTimeoutMs: "The server's JEV_TIMEOUT_MS setting is invalid",
  notRunning: 'No agent run is active',
  rejected: NOTICE_TEXT.rejected,
  unreachable: NOTICE_TEXT.unreachable,
});

const UNKNOWN_RUN = 'unknown';
const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_CONFLICT = 409;
const HTTP_UNAVAILABLE = 503;

const NOTICE_BY_REFUSAL = new Map([
  [`${HTTP_CONFLICT} agent-running`, AGENT_NOTICE_TEXT.running],
  [`${HTTP_UNAVAILABLE} missing-key`, AGENT_NOTICE_TEXT.missingKey],
  [`${HTTP_UNAVAILABLE} invalid-lives`, AGENT_NOTICE_TEXT.invalidLives],
  [`${HTTP_UNAVAILABLE} invalid-jev-base-url`, AGENT_NOTICE_TEXT.invalidJevBaseUrl],
  [`${HTTP_UNAVAILABLE} invalid-jev-timeout-ms`, AGENT_NOTICE_TEXT.invalidJevTimeoutMs],
]);

const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);
const OUTCOMES = new Set([
  'applied',
  'late',
  'timeout',
  'http-error',
  'network-error',
  'invalid-answer',
  'missing-key',
  'invalid-state',
]);
const NO_VALUE_TEXT = '-';

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function parseJsonObject(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function agentFrameOf(data) {
  if (data.status === 'started' && isCount(data.run) && isCount(data.lives)) {
    return { status: 'started', run: data.run, lives: data.lives };
  }
  if (data.status === 'ended' && isCount(data.run) && typeof data.ok === 'boolean') {
    return { status: 'ended', run: data.run, ok: data.ok };
  }
  return null;
}

export function parseAgentData(text) {
  const data = parseJsonObject(text);
  const frame = data === null ? null : agentFrameOf(data);
  return frame === null ? { ok: false } : { ok: true, frame };
}

function isDecision(data) {
  return (
    isCount(data.run) &&
    isCount(data.seq) &&
    isCount(data.life) &&
    isCount(data.tick) &&
    (data.direction === null || DIRECTIONS.has(data.direction)) &&
    (data.confidence === null || Number.isFinite(data.confidence)) &&
    (data.latencyMs === null || isCount(data.latencyMs)) &&
    OUTCOMES.has(data.outcome)
  );
}

export function parseDecisionData(text) {
  const data = parseJsonObject(text);
  if (data === null || !isDecision(data)) {
    return { ok: false };
  }
  const { run, seq, life, tick, direction, confidence, latencyMs, outcome } = data;
  return { ok: true, frame: { run, seq, life, tick, direction, confidence, latencyMs, outcome } };
}

function valueOrDash(value, format = String) {
  return value === null ? NO_VALUE_TEXT : format(value);
}

// Fixed column widths keep every field of the monospace log at the same horizontal position.
const COLUMN_WIDTH = Object.freeze({ tick: 6, life: 4, direction: 5, confidence: 4, latencyMs: 5 });

export function formatDecision(decision) {
  const tick = String(decision.tick).padStart(COLUMN_WIDTH.tick);
  const life = String(decision.life).padStart(COLUMN_WIDTH.life);
  const direction = valueOrDash(decision.direction).padEnd(COLUMN_WIDTH.direction);
  const confidence = valueOrDash(decision.confidence, (value) => value.toFixed(2)).padStart(COLUMN_WIDTH.confidence);
  const latency = valueOrDash(decision.latencyMs).padStart(COLUMN_WIDTH.latencyMs);
  return `tick ${tick}  life ${life}  ${direction}  conf ${confidence}  ${latency} ms  ${decision.outcome}`;
}

// activeRun is a run number, or null; unknownRunActive is set by a 409 until an ended event.
// runOrders and endedRuns belong to the current epoch; nextOrder only grows, so later epochs sort above earlier ones.
// stopTarget is the run that was active when Stop was pressed: a run number, UNKNOWN_RUN or null.
export function initialAgentView() {
  return {
    pending: false,
    stopPending: false,
    stopTarget: null,
    activeRun: null,
    unknownRunActive: false,
    epoch: 0,
    nextOrder: 0,
    runOrders: [],
    endedRuns: [],
    lines: [],
  };
}

export function isStartEnabled(view) {
  return !view.pending && view.activeRun === null && !view.unknownRunActive;
}

export function isStopEnabled(view) {
  return !view.stopPending && (view.activeRun !== null || view.unknownRunActive);
}

export function lineTexts(view) {
  return view.lines.map((line) => formatDecision(line.decision));
}

function orderOfRun(view, run) {
  return view.runOrders.find((entry) => entry.run === run)?.order ?? null;
}

function withRunOrder(view, run) {
  if (orderOfRun(view, run) !== null) {
    return view;
  }
  const entry = { run, order: view.nextOrder };
  return { ...view, runOrders: [...view.runOrders, entry], nextOrder: view.nextOrder + 1 };
}

function withoutEndedRun(view, run) {
  return { ...view, endedRuns: view.endedRuns.filter((ended) => ended !== run) };
}

function hasEnded(view, run) {
  return view.endedRuns.includes(run);
}

function applyStarted(view, run) {
  const fresh = hasEnded(view, run)
    ? withoutEndedRun({ ...view, runOrders: view.runOrders.filter((entry) => entry.run !== run) }, run)
    : view;
  return { ...withRunOrder(fresh, run), activeRun: run, unknownRunActive: false };
}

function applyEnded(view, run) {
  const endedView = { ...view, endedRuns: [...view.endedRuns, run] };
  const clearsActive = view.activeRun === run || (view.activeRun === null && view.unknownRunActive);
  return clearsActive ? { ...endedView, activeRun: null, unknownRunActive: false } : endedView;
}

export function applyAgentEvent(view, event) {
  return event.status === 'started' ? applyStarted(view, event.run) : applyEnded(view, event.run);
}

function byNewestFirst(first, second) {
  return second.order - first.order || second.decision.seq - first.decision.seq;
}

export function applyDecision(view, decision) {
  const known = withRunOrder(view, decision.run);
  const line = { order: orderOfRun(known, decision.run), decision };
  const lines = [...known.lines, line].sort(byNewestFirst);
  if (hasEnded(known, decision.run)) {
    return { ...known, lines };
  }
  return { ...known, lines, activeRun: decision.run, unknownRunActive: false };
}

export function markStartRequested(view) {
  return { ...view, pending: true };
}

function applyStartAnswer(view, answer) {
  if (!answer.active) {
    return view;
  }
  if (answer.run === null) {
    return { ...view, unknownRunActive: true };
  }
  return hasEnded(view, answer.run) ? view : { ...view, activeRun: answer.run };
}

export function markStartAnswered(view, answer) {
  return applyStartAnswer({ ...view, pending: false }, answer);
}

export function markStopRequested(view) {
  const stopTarget = view.activeRun ?? UNKNOWN_RUN;
  return { ...view, stopPending: true, stopTarget };
}

function withoutStoppedRun(view) {
  if (view.stopTarget === UNKNOWN_RUN) {
    return { ...view, unknownRunActive: false };
  }
  return view.activeRun === view.stopTarget ? { ...view, activeRun: null } : view;
}

export function markStopAnswered(view, answer) {
  const cleared = answer.notRunning ? withoutStoppedRun(view) : view;
  return { ...cleared, stopPending: false, stopTarget: null };
}

export function markStreamOpen(view) {
  return {
    ...view,
    epoch: view.epoch + 1,
    activeRun: null,
    unknownRunActive: false,
    runOrders: [],
    endedRuns: [],
  };
}

export function markStreamError(view) {
  return { ...view, activeRun: null, unknownRunActive: false };
}

async function readErrorName(response) {
  try {
    const body = await response.json();
    return typeof body?.error === 'string' ? body.error : null;
  } catch {
    return null;
  }
}

async function readStartedRun(response) {
  try {
    const body = await response.json();
    return body?.status === 'started' && isCount(body.run) ? body.run : null;
  } catch {
    return null;
  }
}

function refusal(status, errorName) {
  const notice = NOTICE_BY_REFUSAL.get(`${status} ${errorName}`) ?? AGENT_NOTICE_TEXT.rejected;
  return { ok: false, notice, active: status === HTTP_CONFLICT && errorName === 'agent-running', run: null };
}

async function answerOf(response) {
  if (response.status === HTTP_ACCEPTED) {
    const run = await readStartedRun(response);
    return run === null ? refusal(response.status, null) : { ok: true, notice: null, active: true, run };
  }
  return refusal(response.status, await readErrorName(response));
}

async function readStoppedRun(response) {
  try {
    const body = await response.json();
    return body?.status === 'stopped' && isCount(body.run) ? body.run : null;
  } catch {
    return null;
  }
}

function stopRefusal(status, errorName) {
  const notRunning = status === HTTP_CONFLICT && errorName === 'agent-not-running';
  const notice = notRunning ? AGENT_NOTICE_TEXT.notRunning : AGENT_NOTICE_TEXT.rejected;
  return { ok: false, notice, notRunning };
}

async function stopAnswerOf(response) {
  if (response.status === HTTP_OK) {
    const run = await readStoppedRun(response);
    return run === null ? stopRefusal(response.status, null) : { ok: true, notice: null, notRunning: false };
  }
  return stopRefusal(response.status, await readErrorName(response));
}

export function createAgentControls({ fetch }) {
  return {
    async stopAgent() {
      try {
        return await stopAnswerOf(await fetch('/api/agent/stop', { method: 'POST' }));
      } catch {
        return { ok: false, notice: AGENT_NOTICE_TEXT.unreachable, notRunning: false };
      }
    },

    async startAgent() {
      try {
        return await answerOf(await fetch('/api/agent', { method: 'POST' }));
      } catch {
        return { ok: false, notice: AGENT_NOTICE_TEXT.unreachable, active: false, run: null };
      }
    },
  };
}
