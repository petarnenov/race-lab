import { fileURLToPath } from 'node:url';

const DEFAULT_TICK_MS = 500;
const DEFAULT_BEST_SCORE_FILE = fileURLToPath(new URL('../.race-lab/best-score.json', import.meta.url));
const DEFAULT_SNAKE_BOARD_DIRECTORY = fileURLToPath(new URL('../snake-unity/Builds/WebGL/', import.meta.url));
const DEFAULT_PORT = 3000;
// Only this machine can reach the server unless HOST names another address, such as 0.0.0.0 for the local network.
const DEFAULT_HOST = '127.0.0.1';
const MAX_PORT = 65535;

function isAbsent(value) {
  return value === undefined || value === '';
}

function readTickMs(value) {
  if (isAbsent(value)) {
    return DEFAULT_TICK_MS;
  }
  return /^[1-9][0-9]*$/.test(value) ? Number(value) : null;
}

function readPort(value) {
  if (isAbsent(value)) {
    return DEFAULT_PORT;
  }
  if (!/^[0-9]+$/.test(value)) {
    return null;
  }
  const port = Number(value);
  return port <= MAX_PORT ? port : null;
}

export function readConfig(env) {
  const tickMs = readTickMs(env.TICK_MS);
  if (tickMs === null) {
    return { ok: false, reason: 'invalid-tick-ms' };
  }
  const port = readPort(env.PORT);
  if (port === null) {
    return { ok: false, reason: 'invalid-port' };
  }
  const bestScoreFile = isAbsent(env.BEST_SCORE_FILE) ? DEFAULT_BEST_SCORE_FILE : env.BEST_SCORE_FILE;
  const snakeBoardDirectory = isAbsent(env.SNAKE_BOARD_DIR) ? DEFAULT_SNAKE_BOARD_DIRECTORY : env.SNAKE_BOARD_DIR;
  const host = isAbsent(env.HOST) ? DEFAULT_HOST : env.HOST;
  return { ok: true, config: { tickMs, port, host, bestScoreFile, snakeBoardDirectory } };
}
