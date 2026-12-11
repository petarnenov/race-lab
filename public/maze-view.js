// The maze tab without the DOM: the frames of the maze stream, the HUD text, the keys, the requests to the
// server and the lines of Jev's decisions.

export const BOARD_URL = '/maze/';
export const MAZE_TAB = 'maze';
export const MAX_DECISION_LINES = 200;

const STATUS_TEXT = Object.freeze({
  ready: 'Press Start to play',
  running: 'Running',
  over: 'Game over',
});
const PAUSED_TEXT = 'Get ready…';
const CONNECTING_TEXT = 'Connecting…';
const DISCONNECTED_TEXT = 'Connection lost, reconnecting…';

const NOTICES = Object.freeze({
  unreachable: 'Could not reach the game server',
  'agent-running': 'Jev is already playing',
  'agent-not-running': 'Jev is not playing',
  'missing-key': 'Jev cannot play: JEV_MAF_LAB is not set on the server',
  'invalid-jev-base-url': "The server's JEV_BASE_URL setting is invalid",
  'invalid-maze-jev-timeout-ms': "The server's MAZE_JEV_TIMEOUT_MS setting is invalid",
});
const REFUSED_NOTICE = 'The game server refused the request';
// A direction sent while no game runs is refused with not-running; that is no news for the player.
const QUIET_ERRORS = new Set(['not-running']);

const DIRECTION_BY_KEY = Object.freeze({
  ArrowUp: 'up',
  w: 'up',
  W: 'up',
  ArrowDown: 'down',
  s: 'down',
  S: 'down',
  ArrowLeft: 'left',
  a: 'left',
  A: 'left',
  ArrowRight: 'right',
  d: 'right',
  D: 'right',
});
const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);
const OUTCOMES = new Set(['applied', 'late', 'timeout', 'http-error', 'network-error', 'invalid-answer', 'missing-key', 'invalid-state']);
const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function parseFrame(text, frameOf) {
  const data = parseObject(text);
  const frame = data === null ? null : frameOf(data);
  return frame === null ? { ok: false } : { ok: true, frame };
}

// The direction a key steers to, or null when the key is no steering key, belongs to a browser shortcut
// (Ctrl, Alt or Meta held), the maze tab is hidden or the board has the focus (the board reads its keys itself).
export function directionForKey({ key, withModifier, tab, boardFocused }) {
  if (withModifier || tab !== MAZE_TAB || boardFocused || !Object.hasOwn(DIRECTION_BY_KEY, key)) return null;
  return DIRECTION_BY_KEY[key];
}

function isLayout(data) {
  return (
    isCount(data.width) &&
    isCount(data.height) &&
    isCount(data.tickMs) &&
    Array.isArray(data.walls) &&
    data.walls.length === data.height &&
    data.walls.every((row) => typeof row === 'string' && row.length === data.width)
  );
}

export function parseLayoutData(text) {
  return parseFrame(text, (data) => {
    if (!isLayout(data)) return null;
    const { width, height, tickMs, walls } = data;
    return { width, height, tickMs, walls };
  });
}

function isMazeState(data) {
  return (
    isCount(data.tick) &&
    Object.hasOwn(STATUS_TEXT, data.status) &&
    isCount(data.level) &&
    isCount(data.lives) &&
    isCount(data.score) &&
    isCount(data.bestScore) &&
    isCount(data.pauseTicks)
  );
}

export function parseMazeData(text) {
  return parseFrame(text, (data) => {
    if (!isMazeState(data)) return null;
    const { tick, status, level, lives, score, bestScore, pauseTicks } = data;
    return { tick, status, level, lives, score, bestScore, pauseTicks };
  });
}

function endedFrameOf(data) {
  const counts = ['score', 'level', 'decisions', 'applied', 'failures'];
  if (typeof data.ok !== 'boolean' || !counts.every((name) => isCount(data[name]))) return null;
  const { run, ok, score, level, decisions, applied, failures } = data;
  const reason = typeof data.reason === 'string' ? data.reason : null;
  return { run, status: 'ended', ok, score, level, decisions, applied, failures, reason };
}

export function parseAgentData(text) {
  return parseFrame(text, (data) => {
    if (!isCount(data.run)) return null;
    if (data.status === 'started') return { run: data.run, status: 'started' };
    return data.status === 'ended' ? endedFrameOf(data) : null;
  });
}

function isDecision(data) {
  return (
    isCount(data.run) &&
    isCount(data.seq) &&
    isCount(data.tick) &&
    (data.direction === null || DIRECTIONS.has(data.direction)) &&
    (data.confidence === null || Number.isFinite(data.confidence)) &&
    (data.latencyMs === null || isCount(data.latencyMs)) &&
    OUTCOMES.has(data.outcome)
  );
}

export function parseDecisionData(text) {
  return parseFrame(text, (data) => {
    if (!isDecision(data)) return null;
    const { run, seq, tick, direction, confidence, latencyMs, outcome } = data;
    return { run, seq, tick, direction, confidence, latencyMs, outcome };
  });
}

export function initialView() {
  return { connected: false, game: null };
}

export function applyLayout(view) {
  return { ...view, connected: true };
}

export function applyMaze(view, frame) {
  return { ...view, connected: true, game: frame };
}

export function markConnected(view) {
  return { ...view, connected: true };
}

export function markDisconnected(view) {
  return { ...view, connected: false };
}

function statusTextOf(view) {
  if (view.game === null) return CONNECTING_TEXT;
  if (!view.connected) return DISCONNECTED_TEXT;
  const paused = view.game.status === 'running' && view.game.pauseTicks > 0;
  return paused ? PAUSED_TEXT : STATUS_TEXT[view.game.status];
}

export function describeHud(view) {
  const game = view.game ?? { score: 0, bestScore: 0, lives: 0, level: 0 };
  return {
    scoreText: `Score: ${game.score}`,
    bestText: `Max Score: ${game.bestScore}`,
    livesText: `Lives: ${game.lives}`,
    levelText: `Level: ${game.level}`,
    statusText: statusTextOf(view),
  };
}

// Fixed column widths keep every field of the monospace log at the same horizontal position.
const COLUMN_WIDTH = Object.freeze({ tick: 6, direction: 5, confidence: 4, latencyMs: 5 });
const NO_VALUE_TEXT = '-';

function valueOrDash(value, format = String) {
  return value === null ? NO_VALUE_TEXT : format(value);
}

export function decisionLine(decision) {
  const tick = String(decision.tick).padStart(COLUMN_WIDTH.tick);
  const direction = valueOrDash(decision.direction).padEnd(COLUMN_WIDTH.direction);
  const confidence = valueOrDash(decision.confidence, (value) => value.toFixed(2)).padStart(COLUMN_WIDTH.confidence);
  const latency = valueOrDash(decision.latencyMs).padStart(COLUMN_WIDTH.latencyMs);
  return `tick ${tick}  ${direction}  conf ${confidence}  ${latency} ms  ${decision.outcome}`;
}

export function agentLine(frame) {
  if (frame.status === 'started') return `-- run ${frame.run} started`;
  const summary = `score ${frame.score}, level ${frame.level}, ${frame.decisions} decisions (${frame.applied} applied, ${frame.failures} failed)`;
  const reason = frame.ok || frame.reason === null ? '' : `: ${frame.reason}`;
  return `-- run ${frame.run} ended${reason}; ${summary}`;
}

// The log shows the newest line first, like the Snake tab.
export function initialAgentLog() {
  return { running: false, pending: false, lines: [] };
}

function withLine(log, line) {
  return { ...log, lines: [line, ...log.lines].slice(0, MAX_DECISION_LINES) };
}

export function applyAgentEvent(log, frame) {
  return { ...withLine(log, agentLine(frame)), running: frame.status === 'started' };
}

export function applyDecision(log, decision) {
  return { ...withLine(log, decisionLine(decision)), running: true };
}

export function markRequested(log) {
  return { ...log, pending: true };
}

export function markStartAnswered(log, result) {
  return { ...log, pending: false, running: result.ok || result.error === 'agent-running' };
}

export function markStopAnswered(log, result) {
  const stopped = result.ok || result.error === 'agent-not-running';
  return { ...log, pending: false, running: stopped ? false : log.running };
}

// A stream that opens again cannot tell whether a run is still going; a decision or a refused start tells.
export function markStreamOpen(log) {
  return { ...log, running: false };
}

export function isPlayEnabled(log) {
  return !log.pending && !log.running;
}

export function isStopEnabled(log) {
  return !log.pending && log.running;
}

export function noticeFor(result) {
  if (result.ok || QUIET_ERRORS.has(result.error)) return '';
  return NOTICES[result.error] ?? REFUSED_NOTICE;
}

export function createMazeControls({ fetch }) {
  async function post(path, body) {
    const init = body === undefined ? { method: 'POST' } : { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) };
    let response;
    try {
      response = await fetch(path, init);
    } catch {
      return { ok: false, status: 0, error: 'unreachable' };
    }
    if (response.status >= 200 && response.status < 300) return { ok: true, status: response.status };
    const answer = parseObject(await response.text().catch(() => '')) ?? {};
    return { ok: false, status: response.status, error: typeof answer.error === 'string' ? answer.error : 'refused' };
  }

  return {
    startGame: () => post('/api/maze/game'),
    sendDirection: (direction) => post('/api/maze/direction', { direction }),
    startAgent: () => post('/api/maze/agent'),
    stopAgent: () => post('/api/maze/agent/stop'),
  };
}
