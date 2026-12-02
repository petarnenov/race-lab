import { DEFAULT_BASE_URL, DEFAULT_MODEL, DEFAULT_TIMEOUT_MS } from './jev-client.js';

const DEFAULT_LIVES = 10;
const MAX_LIVES = 1000;
const DEFAULT_GAME_URL = 'http://127.0.0.1:3000';
const MAX_TIMEOUT_MS = 60000;
const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '[::1]']);

function isAbsent(value) {
  return value === undefined || value === '';
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function readInteger(value, { fallback, max }) {
  if (isAbsent(value)) return fallback;
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const number = Number(value);
  return number <= max ? number : null;
}

function readGameUrl(value) {
  if (isAbsent(value)) return DEFAULT_GAME_URL;
  const url = parseUrl(value);
  return url !== null && (url.protocol === 'http:' || url.protocol === 'https:') ? value : null;
}

function isSafeJevUrl(url) {
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
}

export function readJevBaseUrl(value) {
  if (isAbsent(value)) return DEFAULT_BASE_URL;
  const url = parseUrl(value);
  return url !== null && isSafeJevUrl(url) ? value : null;
}

export function readJevModel(value) {
  return isAbsent(value) ? DEFAULT_MODEL : value;
}

export function readPlayerConfig(env) {
  const lives = readInteger(env.LIVES, { fallback: DEFAULT_LIVES, max: MAX_LIVES });
  if (lives === null) return { ok: false, reason: 'invalid-lives' };
  const gameUrl = readGameUrl(env.GAME_URL);
  if (gameUrl === null) return { ok: false, reason: 'invalid-game-url' };
  const jevBaseUrl = readJevBaseUrl(env.JEV_BASE_URL);
  if (jevBaseUrl === null) return { ok: false, reason: 'invalid-jev-base-url' };
  const jevModel = readJevModel(env.JEV_MODEL);
  if (typeof jevModel !== 'string') return { ok: false, reason: 'invalid-jev-model' };
  const jevTimeoutMs = readInteger(env.JEV_TIMEOUT_MS, {
    fallback: DEFAULT_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  });
  if (jevTimeoutMs === null) return { ok: false, reason: 'invalid-jev-timeout-ms' };
  return { ok: true, config: { lives, gameUrl, jevBaseUrl, jevModel, jevTimeoutMs } };
}
