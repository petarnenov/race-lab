import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIRECTIONS } from '../src/game.js';
import { buildDecisionState } from './decision-state.js';
import { FrameError, readFrames } from './event-frames.js';
import { createJevClient } from './jev-client.js';
import { readPlayerConfig } from './player-config.js';

const CLIENT_FAILURE_REASONS = Object.freeze([
  'timeout',
  'http-error',
  'network-error',
  'invalid-answer',
  'missing-key',
  'invalid-state',
]);
const FAILURE_REASONS = Object.freeze(['late', ...CLIENT_FAILURE_REASONS]);
const SNAKE_STATUSES = Object.freeze(['ready', 'running', 'over']);
const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });

class RunFailure extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function reasonOf(error) {
  if (error instanceof RunFailure) return error.reason;
  if (error instanceof FrameError) return 'bad-stream';
  return 'internal-error';
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isCell(value) {
  return typeof value === 'object' && value !== null && Number.isInteger(value.x) && Number.isInteger(value.y);
}

function isSnakeFrame(data) {
  return (
    isCount(data.tick) &&
    SNAKE_STATUSES.includes(data.status) &&
    isCount(data.score) &&
    DIRECTIONS.includes(data.direction) &&
    Array.isArray(data.segments) &&
    data.segments.length >= 2 &&
    data.segments.every(isCell)
  );
}

function isMouseFrame(data) {
  const hasValidPoison = data.poison === undefined || data.poison === null || isCell(data.poison);
  return Number.isInteger(data.tick) && isCell(data) && hasValidPoison;
}

function isStartOfLife(snakeFrame) {
  return snakeFrame.status === 'running' && snakeFrame.tick === 0;
}

function toAnswer(result) {
  if (typeof result === 'object' && result !== null) {
    if (result.ok === true && DIRECTIONS.includes(result.direction)) {
      const confidence = Number.isFinite(result.confidence) ? result.confidence : null;
      return { ok: true, direction: result.direction, confidence };
    }
    if (result.ok === false && CLIENT_FAILURE_REASONS.includes(result.reason)) {
      return { ok: false, reason: result.reason };
    }
  }
  return { ok: false, reason: 'invalid-answer' };
}

function createTally() {
  const scores = [];
  const failureReasons = Object.fromEntries(FAILURE_REASONS.map((reason) => [reason, 0]));
  let applied = 0;

  function summary() {
    const failures = Object.values(failureReasons).reduce((sum, count) => sum + count, 0);
    return {
      scores: [...scores],
      best: Math.max(0, ...scores),
      total: scores.reduce((sum, score) => sum + score, 0),
      decisions: applied + failures,
      applied,
      failures,
      failureReasons: { ...failureReasons },
    };
  }

  return {
    recordScore: (score) => scores.push(score),
    livesPlayed: () => scores.length,
    countApplied: () => {
      applied += 1;
    },
    countFailure: (reason) => {
      failureReasons[reason] += 1;
    },
    summary,
  };
}

async function discardBody(response) {
  try {
    await response.body?.cancel();
  } catch {
    // The status already decided the outcome.
  }
}

function createRun({
  gameUrl,
  lives,
  jev,
  fetch = globalThis.fetch,
  onDecision = () => {},
  now = () => performance.now(),
  signal,
}) {
  const tally = createTally();
  const controller = new AbortController();
  const openCalls = new Set();
  const queue = [];
  let settleOutcome;
  const outcome = new Promise((resolve) => {
    settleOutcome = resolve;
  });
  let closed = false;
  let draining = false;
  let phase = 'awaiting-start';
  let pendingSnake = null;
  let snakeSerial = 0;
  let askedCount = 0;

  function isCurrent(call) {
    return !closed && call.serial === snakeSerial;
  }

  function settleCall(call, outcome) {
    if (call.counted) return;
    dropUncounted(call);
    if (outcome === 'applied') {
      tally.countApplied();
    } else {
      tally.countFailure(outcome);
    }
    reportDecision(call, outcome);
  }

  function reportDecision(call, outcome) {
    const { answer } = call;
    const hasDirection = answer !== null && answer.direction !== null;
    try {
      onDecision({
        seq: call.seq,
        life: call.life,
        tick: call.tick,
        direction: hasDirection ? answer.direction : null,
        confidence: hasDirection ? answer.confidence : null,
        latencyMs: answer === null ? null : Math.round(answer.answeredAt - call.askedAt),
        outcome,
      });
    } catch {
      // An observer failure must not end the run.
    }
  }

  function dropUncounted(call) {
    call.counted = true;
    openCalls.delete(call);
  }

  function countLate(call) {
    settleCall(call, 'late');
  }

  function closeRun() {
    closed = true;
    controller.abort();
    queue.splice(0).forEach(({ call }) => countLate(call));
    [...openCalls].forEach(countLate);
  }

  function settle(result) {
    if (closed) return;
    signal?.removeEventListener('abort', stopByUser);
    closeRun();
    settleOutcome({ ...result, summary: tally.summary() });
  }

  const fail = (reason) => settle({ ok: false, reason });

  function stopByUser() {
    fail('stopped-by-user');
  }

  function runTask(task) {
    task().catch((error) => fail(reasonOf(error)));
  }

  async function sendToGame(path, options) {
    try {
      return await fetch(new URL(path, gameUrl), { ...options, signal: controller.signal });
    } catch {
      throw new RunFailure('unreachable');
    }
  }

  async function openEventStream() {
    const response = await sendToGame('/api/events', {});
    if (response.status !== 200 || !response.body) throw new RunFailure('bad-response');
    return response.body;
  }

  function requestNewGame() {
    runTask(async () => {
      const response = await sendToGame('/api/game', { method: 'POST' });
      await discardBody(response);
      if (response.status !== 200) throw new RunFailure('bad-response');
    });
  }

  async function postDirection(direction) {
    const response = await sendToGame('/api/direction', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ direction }),
    });
    await discardBody(response);
    if (response.status !== 200 && response.status !== 409) throw new RunFailure('bad-response');
  }

  async function sendQueued({ call, direction }) {
    if (!isCurrent(call)) {
      countLate(call);
      return;
    }
    settleCall(call, 'applied');
    await postDirection(direction);
  }

  async function drainQueue() {
    if (draining) return;
    draining = true;
    try {
      while (!closed && queue.length > 0) {
        await sendQueued(queue.shift());
      }
    } finally {
      draining = false;
    }
  }

  function receiveAnswer(call, result) {
    if (call.counted) return;
    const answer = toAnswer(result);
    call.answer = {
      direction: answer.ok ? answer.direction : null,
      confidence: answer.ok ? answer.confidence : null,
      answeredAt: now(),
    };
    if (!answer.ok) {
      settleCall(call, answer.reason);
    } else if (!isCurrent(call)) {
      countLate(call);
    } else {
      queue.push({ call, direction: answer.direction });
      runTask(drainQueue);
    }
  }

  async function answerCall(call, state) {
    let result;
    try {
      result = await jev.chooseDirection(state);
    } catch {
      if (call.counted) return;
      dropUncounted(call);
      throw new RunFailure('internal-error');
    }
    receiveAnswer(call, result);
  }

  function askJev(snakeFrame, state) {
    askedCount += 1;
    const call = {
      serial: snakeSerial,
      counted: false,
      seq: askedCount,
      life: tally.livesPlayed() + 1,
      tick: snakeFrame.tick,
      askedAt: now(),
      answer: null,
    };
    openCalls.add(call);
    runTask(() => answerCall(call, state));
  }

  function endLife(score) {
    tally.recordScore(score);
    phase = 'awaiting-start';
    [...openCalls].forEach(countLate);
    if (tally.livesPlayed() === lives) {
      settle({ ok: true });
    } else {
      requestNewGame();
    }
  }

  function advanceLife(snakeFrame) {
    if (phase === 'awaiting-start') {
      if (isStartOfLife(snakeFrame)) phase = 'playing';
    } else if (snakeFrame.status === 'over') {
      endLife(snakeFrame.score);
    }
  }

  function handleSnake(data) {
    if (pendingSnake !== null || !isSnakeFrame(data)) throw new RunFailure('bad-stream');
    pendingSnake = data;
    snakeSerial += 1;
    advanceLife(data);
  }

  function handleMouse(data) {
    const snakeFrame = pendingSnake;
    if (snakeFrame === null || !isMouseFrame(data) || data.tick !== snakeFrame.tick) {
      throw new RunFailure('bad-stream');
    }
    pendingSnake = null;
    if (phase === 'playing' && snakeFrame.status === 'running') {
      askJev(snakeFrame, buildDecisionState(snakeFrame, data));
    }
  }

  function handleFrame({ event, data }) {
    if (event === 'snake') return handleSnake(data);
    if (event === 'mouse') return handleMouse(data);
    if (event === 'decision' || event === 'agent') return undefined;
    throw new RunFailure('bad-stream');
  }

  async function readStream(body) {
    for await (const frame of readFrames(body)) {
      if (closed) return;
      handleFrame(frame);
    }
    throw new RunFailure('stream-ended');
  }

  function play() {
    if (signal?.aborted) {
      stopByUser();
      return outcome;
    }
    signal?.addEventListener('abort', stopByUser, { once: true });
    runTask(async () => {
      const body = await openEventStream();
      requestNewGame();
      await readStream(body);
    });
    return outcome;
  }

  return { play };
}

export async function playRun(options) {
  try {
    return await createRun(options).play();
  } catch {
    return { ok: false, reason: 'internal-error', summary: createTally().summary() };
  }
}

function logSummary(summary, log) {
  summary.scores.forEach((score, index) => log(`life ${index + 1}: score ${score}`));
  log(`best: ${summary.best}`);
  log(`total: ${summary.total}`);
  const reasons = FAILURE_REASONS.map((reason) => `${reason} ${summary.failureReasons[reason]}`);
  log(
    `jev decisions: ${summary.decisions}, applied: ${summary.applied}, ` +
      `failures: ${summary.failures} (${reasons.join(', ')})`,
  );
}

async function playConfigured(config, env, log) {
  const jev = createJevClient({
    env,
    baseUrl: config.jevBaseUrl,
    model: config.jevModel,
    timeoutMs: config.jevTimeoutMs,
  });
  const result = await playRun({ gameUrl: config.gameUrl, lives: config.lives, jev });
  logSummary(result.summary, log);
  if (result.ok) return 0;
  log(`Could not play: ${result.reason}`);
  return 1;
}

export async function runCli({ env, log }) {
  try {
    const parsed = readPlayerConfig(env);
    if (!parsed.ok) {
      log(`Invalid configuration: ${parsed.reason}`);
      return 2;
    }
    return await playConfigured(parsed.config, env, log);
  } catch {
    log('Could not play: internal-error');
    return 1;
  }
}

function isThisModule(path) {
  try {
    return realpathSync(path) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

function isDirectExecution() {
  const entry = process.argv[1];
  if (!entry) return false;
  return isThisModule(entry) || isThisModule(`${entry}.js`);
}

if (isDirectExecution()) {
  process.exitCode = await runCli({ env: process.env, log: console.log });
}
