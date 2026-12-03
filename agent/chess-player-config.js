import { readInteger, readJevBaseUrl, readJevModel } from './player-config.js';

// A chess move takes more thought than a snake turn and no tick hurries it, so the default is longer.
const DEFAULT_CHESS_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 60000;
// The least time from a position to the agent's move in it, so that a person can follow the game.
const DEFAULT_MOVE_DELAY_MS = 1000;
const MAX_MOVE_DELAY_MS = 60000;

// Drawing among Jev's best moves varies the games; CHESS_JEV_SAMPLING=0 always plays Jev's own choice.
function readSampling(value) {
  if (value === undefined || value === '' || value === '1') return true;
  return value === '0' ? false : null;
}

function readMoveDelayMs(value) {
  if (value === undefined || value === '') return DEFAULT_MOVE_DELAY_MS;
  if (!/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const delay = Number(value);
  return delay <= MAX_MOVE_DELAY_MS ? delay : null;
}

export function readChessPlayerConfig(env) {
  const jevBaseUrl = readJevBaseUrl(env.JEV_BASE_URL);
  if (jevBaseUrl === null) return { ok: false, reason: 'invalid-jev-base-url' };
  const jevModel = readJevModel(env.JEV_MODEL);
  const jevTimeoutMs = readInteger(env.CHESS_JEV_TIMEOUT_MS, { fallback: DEFAULT_CHESS_TIMEOUT_MS, max: MAX_TIMEOUT_MS });
  if (jevTimeoutMs === null) return { ok: false, reason: 'invalid-chess-jev-timeout-ms' };
  const moveDelayMs = readMoveDelayMs(env.CHESS_MOVE_DELAY_MS);
  if (moveDelayMs === null) return { ok: false, reason: 'invalid-chess-move-delay-ms' };
  const jevSampling = readSampling(env.CHESS_JEV_SAMPLING);
  if (jevSampling === null) return { ok: false, reason: 'invalid-chess-jev-sampling' };
  return { ok: true, config: { jevBaseUrl, jevModel, jevTimeoutMs, moveDelayMs, jevSampling } };
}
