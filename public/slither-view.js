// The slither tab without the DOM: the player kept for this browser tab, the requests to the arena, the
// ranking rows and the lines of Jev's decisions.

export const BOARD_URL = '/slither/';
export const PLAYER_KEY = 'race-lab:slither-player';
export const NAME_KEY = 'race-lab:slither-name';
export const MAX_NAME_LENGTH = 16;
export const MAX_DECISION_LINES = 200;
const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });

const NOTICES = Object.freeze({
  'invalid-name': 'Enter a name of 1 to 16 characters',
  'arena-full': 'The arena is full; try again later',
  'missing-key': 'Jev cannot play: JEV_MAF_LAB is not set on the server',
  'agent-running': 'Jev is already playing for you',
  'agent-not-running': 'Jev is not playing for you',
  'agent-driving': 'Jev is playing for you; stop Jev first',
  'not-admin': 'Only the admin, on the server machine, can reset the arena',
  unreachable: 'Server unreachable',
});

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

// The trimmed name, or null when the arena would refuse it.
export function readName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (name === '' || [...name].length > MAX_NAME_LENGTH || /\p{Cc}/u.test(name)) return null;
  return name;
}

// The player this browser tab joined as, from its stored text, or null.
export function readStoredPlayer(text) {
  const value = typeof text === 'string' ? parseObject(text) : null;
  if (value === null) return null;
  const { playerId, token, name } = value;
  if (typeof playerId !== 'string' || typeof token !== 'string' || readName(name) === null) return null;
  return { playerId, token, name };
}

export function noticeFor(error) {
  return NOTICES[error] ?? 'The arena refused the request';
}

export function createSlitherControls({ fetch }) {
  async function post(path, body) {
    let response;
    try {
      response = await fetch(path, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
    } catch {
      return { ok: false, status: 0, error: 'unreachable' };
    }
    const answer = parseObject(await response.text().catch(() => '')) ?? {};
    if (response.status >= 200 && response.status < 300) return { ok: true, status: response.status, answer };
    return { ok: false, status: response.status, error: typeof answer.error === 'string' ? answer.error : 'refused' };
  }

  const credentials = (player) => ({ playerId: player.playerId, token: player.token });

  return {
    join: (name) => post('/api/slither/join', { name }),
    spawn: (player) => post('/api/slither/spawn', credentials(player)),
    leave: (player) => post('/api/slither/leave', credentials(player)),
    startAgent: (player) => post('/api/slither/agent', credentials(player)),
    stopAgent: (player) => post('/api/slither/agent/stop', credentials(player)),
    resetArena: () => post('/api/slither/reset', {}),
    isAdmin: async () => {
      try {
        const response = await fetch('/api/slither/admin');
        return parseObject(await response.text())?.admin === true;
      } catch {
        return false;
      }
    },
  };
}

// Answers whether the player is no longer known to the arena, so the page must join again.
export function isForgotten(result) {
  return !result.ok && (result.error === 'unknown-player' || result.error === 'bad-token');
}

function parseFrame(text, isValid) {
  const value = parseObject(text);
  return value !== null && isValid(value) ? { ok: true, frame: value } : { ok: false };
}

const DRIVERS = Object.freeze(['human', 'jev']);

function isRankingEntry(entry) {
  return (
    isPlainObject(entry) &&
    Number.isInteger(entry.rank) &&
    typeof entry.name === 'string' &&
    DRIVERS.includes(entry.driver) &&
    Number.isInteger(entry.best) &&
    Number.isInteger(entry.games)
  );
}

export function parseRankingData(text) {
  return parseFrame(text, (value) => Array.isArray(value.entries) && value.entries.every(isRankingEntry));
}

export function parseDeathData(text) {
  return parseFrame(text, (value) => typeof value.playerId === 'string' && Number.isInteger(value.score));
}

export function parseAgentData(text) {
  return parseFrame(text, (value) => typeof value.playerId === 'string' && (value.status === 'started' || value.status === 'ended'));
}

export function parseDecisionData(text) {
  return parseFrame(text, (value) => typeof value.playerId === 'string' && Number.isInteger(value.seq) && typeof value.outcome === 'string');
}

// The ranking as table rows: rank, name, who played (the person or Jev), best score and games.
export function rankingRows(entries) {
  return entries.map((entry) => [String(entry.rank), entry.name, entry.driver === 'jev' ? 'Jev' : 'self', String(entry.best), String(entry.games)]);
}

export function decisionLine(decision) {
  const choice = decision.choice ?? '-';
  const confidence = Number.isFinite(decision.confidence) ? decision.confidence.toFixed(2) : '-';
  const latency = Number.isInteger(decision.latencyMs) ? `${decision.latencyMs} ms` : '-';
  return `#${decision.seq} ${choice.padEnd(10)} conf ${confidence}  ${latency.padStart(7)}  ${decision.outcome}`;
}

export function appendLine(lines, line) {
  return [...lines, line].slice(-MAX_DECISION_LINES);
}

// The status line of the tab.
export function describePlayer({ player, agentRunning, lastScore, wasReset = false }) {
  if (player === null) return 'Not in the arena: enter a name and play';
  if (agentRunning) return `Jev plays as ${player.name}`;
  if (wasReset) return `The admin reset the arena; press Play, ${player.name}`;
  if (lastScore !== null) return `${player.name}: game over with ${lastScore} points; press Play`;
  return `Playing as ${player.name}`;
}
