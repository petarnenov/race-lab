export const COLORS = Object.freeze(['white', 'black']);

export const CHESS_NOTICE_TEXT = Object.freeze({
  running: 'An agent already plays that colour',
  notRunning: 'No agent plays that colour',
  missingKey: 'The server has no Jev key',
  invalidJevBaseUrl: "The server's JEV_BASE_URL setting is invalid",
  invalidChessJevTimeoutMs: "The server's CHESS_JEV_TIMEOUT_MS setting is invalid",
  invalidChessMoveDelayMs: "The server's CHESS_MOVE_DELAY_MS setting is invalid",
  invalidChessJevSampling: "The server's CHESS_JEV_SAMPLING setting is invalid",
  engineUnavailable: 'The chess engine is not running',
  rejected: 'The server refused the request',
  unreachable: 'The server cannot be reached',
});

const NOTICE_BY_ERROR = new Map([
  ['agent-running', CHESS_NOTICE_TEXT.running],
  ['agent-not-running', CHESS_NOTICE_TEXT.notRunning],
  ['missing-key', CHESS_NOTICE_TEXT.missingKey],
  ['invalid-jev-base-url', CHESS_NOTICE_TEXT.invalidJevBaseUrl],
  ['invalid-chess-jev-timeout-ms', CHESS_NOTICE_TEXT.invalidChessJevTimeoutMs],
  ['invalid-chess-move-delay-ms', CHESS_NOTICE_TEXT.invalidChessMoveDelayMs],
  ['invalid-chess-jev-sampling', CHESS_NOTICE_TEXT.invalidChessJevSampling],
  ['chess-engine-unavailable', CHESS_NOTICE_TEXT.engineUnavailable],
]);

const OUTCOMES = new Set([
  'applied',
  'late',
  'rejected',
  'timeout',
  'http-error',
  'network-error',
  'invalid-answer',
  'missing-key',
  'invalid-state',
]);
const UNKNOWN_RUN = 'unknown';
const MAX_LINES = 500;
const NO_VALUE_TEXT = '-';

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isTextOrNull(value) {
  return value === null || typeof value === 'string';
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
  if (!isCount(data.run) || !COLORS.includes(data.color)) return null;
  if (data.status === 'started') return { status: 'started', run: data.run, color: data.color };
  if (data.status !== 'ended' || typeof data.ok !== 'boolean') return null;
  return {
    status: 'ended',
    run: data.run,
    color: data.color,
    ok: data.ok,
    reason: typeof data.reason === 'string' ? data.reason : null,
    result: isTextOrNull(data.result) ? data.result : null,
    termination: isTextOrNull(data.termination) ? data.termination : null,
  };
}

export function parseChessAgentData(text) {
  const data = parseJsonObject(text);
  const frame = data === null ? null : agentFrameOf(data);
  return frame === null ? { ok: false } : { ok: true, frame };
}

function isDecision(data) {
  return (
    isCount(data.run) &&
    isCount(data.seq) &&
    COLORS.includes(data.color) &&
    isCount(data.moveNumber) &&
    isTextOrNull(data.move) &&
    isTextOrNull(data.san) &&
    (data.confidence === null || Number.isFinite(data.confidence)) &&
    (data.latencyMs === null || isCount(data.latencyMs)) &&
    OUTCOMES.has(data.outcome)
  );
}

export function parseChessDecisionData(text) {
  const data = parseJsonObject(text);
  if (data === null || !isDecision(data)) return { ok: false };
  const { run, seq, color, moveNumber, move, san, confidence, latencyMs, outcome } = data;
  return { ok: true, frame: { run, seq, color, moveNumber, move, san, confidence, latencyMs, outcome } };
}

function valueOrDash(value, format = String) {
  return value === null ? NO_VALUE_TEXT : format(value);
}

// Fixed column widths keep every field of the monospace log at the same horizontal position.
export function formatChessDecision(decision) {
  const color = decision.color.padEnd(5);
  const moveNumber = String(decision.moveNumber).padStart(3);
  const san = valueOrDash(decision.san).padEnd(8);
  const uci = valueOrDash(decision.move).padEnd(5);
  const confidence = valueOrDash(decision.confidence, (value) => value.toFixed(2)).padStart(4);
  const latency = valueOrDash(decision.latencyMs).padStart(5);
  return `${color} move ${moveNumber}  ${san} ${uci}  conf ${confidence}  ${latency} ms  ${decision.outcome}`;
}

export function formatChessAgentEnd(event) {
  const outcome = event.ok ? `game over ${event.result ?? '?'} by ${event.termination ?? '?'}` : `stopped: ${event.reason}`;
  return `${event.color.padEnd(5)} agent run ${event.run} ended, ${outcome}`;
}

export function initialChessAgentView() {
  return {
    agents: {
      white: { run: null, pending: false },
      black: { run: null, pending: false },
    },
    lines: [],
  };
}

function withAgent(view, color, change) {
  return { ...view, agents: { ...view.agents, [color]: { ...view.agents[color], ...change } } };
}

function withLine(view, text) {
  return { ...view, lines: [text, ...view.lines].slice(0, MAX_LINES) };
}

export function isStartEnabled(view, color) {
  const agent = view.agents[color];
  return !agent.pending && agent.run === null;
}

export function isStopEnabled(view, color) {
  const agent = view.agents[color];
  return !agent.pending && agent.run !== null;
}

export function agentStatusText(view, color) {
  return view.agents[color].run === null ? `${color}: human` : `${color}: Jev agent`;
}

export function applyChessAgentEvent(view, event) {
  if (event.status === 'started') return withAgent(view, event.color, { run: event.run });
  const current = view.agents[event.color].run;
  const cleared = current === event.run || current === UNKNOWN_RUN ? withAgent(view, event.color, { run: null }) : view;
  return withLine(cleared, formatChessAgentEnd(event));
}

export function applyChessDecision(view, decision) {
  const known = view.agents[decision.color].run === null ? withAgent(view, decision.color, { run: decision.run }) : view;
  return withLine(known, formatChessDecision(decision));
}

export function markRequested(view, color) {
  return withAgent(view, color, { pending: true });
}

export function markStartAnswered(view, color, answer) {
  const settled = withAgent(view, color, { pending: false });
  if (answer.ok) return view.agents[color].run === null ? withAgent(settled, color, { run: answer.run }) : settled;
  return answer.error === 'agent-running' ? withAgent(settled, color, { run: UNKNOWN_RUN }) : settled;
}

export function markStopAnswered(view, color, answer) {
  const settled = withAgent(view, color, { pending: false });
  return answer.ok || answer.error === 'agent-not-running' ? withAgent(settled, color, { run: null }) : settled;
}

// Nothing is replayed on a new connection, so no agent is known to run until its next event.
export function markStreamOpen(view) {
  return withAgent(withAgent(view, 'white', { run: null }), 'black', { run: null });
}

export function describeGame(state) {
  if (state.status === 'over') return `Game over: ${state.result} by ${state.termination}`;
  const side = state.turn === 'white' ? 'White' : 'Black';
  return `Move ${state.moveNumber}, ${side} to move${state.inCheck ? ' (check)' : ''}`;
}

export function parseChessStateData(text) {
  const data = parseJsonObject(text);
  if (data === null || !['active', 'over'].includes(data.status) || !COLORS.includes(data.turn)) return { ok: false };
  return { ok: true, frame: data };
}

async function readAnswer(response, okStatus) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    // An unreadable body is treated as a refusal below.
  }
  if (response.status === okStatus && isCount(body?.run)) return { ok: true, run: body.run, notice: null };
  const error = typeof body?.error === 'string' ? body.error : null;
  return { ok: false, error, notice: NOTICE_BY_ERROR.get(error) ?? CHESS_NOTICE_TEXT.rejected };
}

export function createChessControls({ fetch }) {
  async function post(path, body, okStatus) {
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return await readAnswer(response, okStatus);
    } catch {
      return { ok: false, error: null, notice: CHESS_NOTICE_TEXT.unreachable };
    }
  }

  return {
    startAgent: (color) => post('/api/chess/agent', { color }, 202),
    stopAgent: (color) => post('/api/chess/agent/stop', { color }, 200),
    async newGame() {
      try {
        const response = await fetch('/api/chess/game', { method: 'POST' });
        if (response.status === 200) return { ok: true, notice: null };
        const answer = await readAnswer(response, 200);
        return { ok: false, notice: answer.notice };
      } catch {
        return { ok: false, notice: CHESS_NOTICE_TEXT.unreachable };
      }
    },
  };
}
