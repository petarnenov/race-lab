import { fileURLToPath } from 'node:url';

const DEFAULT_TICK_MS = 200;
const MIN_TICK_MS = 100;
const MAX_TICK_MS = 60000;
const DEFAULT_BEST_SCORE_FILE = fileURLToPath(new URL('../../.race-lab/maze-best-score.json', import.meta.url));
const DEFAULT_BOARD_DIRECTORY = fileURLToPath(new URL('../../maze-unity/Builds/WebGL/', import.meta.url));

function isAbsent(value) {
  return value === undefined || value === '';
}

function readTickMs(value) {
  if (isAbsent(value)) return DEFAULT_TICK_MS;
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const tickMs = Number(value);
  return tickMs >= MIN_TICK_MS && tickMs <= MAX_TICK_MS ? tickMs : null;
}

export function readMazeConfig(env) {
  const tickMs = readTickMs(env.MAZE_TICK_MS);
  if (tickMs === null) return { ok: false, reason: 'invalid-maze-tick-ms' };
  return {
    ok: true,
    config: {
      tickMs,
      boardDirectory: isAbsent(env.MAZE_BOARD_DIR) ? DEFAULT_BOARD_DIRECTORY : env.MAZE_BOARD_DIR,
      bestScoreFile: isAbsent(env.MAZE_BEST_SCORE_FILE) ? DEFAULT_BEST_SCORE_FILE : env.MAZE_BEST_SCORE_FILE,
    },
  };
}
