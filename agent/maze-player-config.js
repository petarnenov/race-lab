import { readInteger, readJevBaseUrl, readJevModel } from './player-config.js';

const DEFAULT_MAZE_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 60000;

export function readMazePlayerConfig(env) {
  const jevBaseUrl = readJevBaseUrl(env.JEV_BASE_URL);
  if (jevBaseUrl === null) return { ok: false, reason: 'invalid-jev-base-url' };
  const jevModel = readJevModel(env.JEV_MODEL);
  const jevTimeoutMs = readInteger(env.MAZE_JEV_TIMEOUT_MS, { fallback: DEFAULT_MAZE_TIMEOUT_MS, max: MAX_TIMEOUT_MS });
  if (jevTimeoutMs === null) return { ok: false, reason: 'invalid-maze-jev-timeout-ms' };
  return { ok: true, config: { jevBaseUrl, jevModel, jevTimeoutMs } };
}
