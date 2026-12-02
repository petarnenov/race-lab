import { readInteger, readJevBaseUrl, readJevModel } from './player-config.js';

// A chess move takes more thought than a snake turn and no tick hurries it, so the default is longer.
const DEFAULT_CHESS_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 60000;

export function readChessPlayerConfig(env) {
  const jevBaseUrl = readJevBaseUrl(env.JEV_BASE_URL);
  if (jevBaseUrl === null) return { ok: false, reason: 'invalid-jev-base-url' };
  const jevModel = readJevModel(env.JEV_MODEL);
  const jevTimeoutMs = readInteger(env.CHESS_JEV_TIMEOUT_MS, { fallback: DEFAULT_CHESS_TIMEOUT_MS, max: MAX_TIMEOUT_MS });
  if (jevTimeoutMs === null) return { ok: false, reason: 'invalid-chess-jev-timeout-ms' };
  return { ok: true, config: { jevBaseUrl, jevModel, jevTimeoutMs } };
}
