import { readInteger, readJevBaseUrl, readJevModel } from './player-config.js';

// Jev steers a slither snake many times a second, so a late answer is worth little; the default is short.
const DEFAULT_SLITHER_TIMEOUT_MS = 1500;
const MAX_TIMEOUT_MS = 60000;

export function readSlitherPlayerConfig(env) {
  const jevBaseUrl = readJevBaseUrl(env.JEV_BASE_URL);
  if (jevBaseUrl === null) return { ok: false, reason: 'invalid-jev-base-url' };
  const jevModel = readJevModel(env.JEV_MODEL);
  const jevTimeoutMs = readInteger(env.SLITHER_JEV_TIMEOUT_MS, { fallback: DEFAULT_SLITHER_TIMEOUT_MS, max: MAX_TIMEOUT_MS });
  if (jevTimeoutMs === null) return { ok: false, reason: 'invalid-slither-jev-timeout-ms' };
  return { ok: true, config: { jevBaseUrl, jevModel, jevTimeoutMs } };
}
