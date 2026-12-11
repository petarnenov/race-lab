import { fileURLToPath } from 'node:url';
import { MIN_TICK_MS } from './world.js';
import { MAX_BOTS } from './bots.js';

const DEFAULT_BOTS = 6;

const DEFAULT_RANKING_FILE = fileURLToPath(new URL('../../.race-lab/slither-ranking.json', import.meta.url));
const DEFAULT_BOARD_DIRECTORY = fileURLToPath(new URL('../../slither-unity/Builds/WebGL/', import.meta.url));

function isAbsent(value) {
  return value === undefined || value === '';
}

// A tick shorter than MIN_TICK_MS is refused: the arena never steps faster than four times a second.
function readTickMs(value) {
  if (isAbsent(value)) return MIN_TICK_MS;
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const tickMs = Number(value);
  return tickMs >= MIN_TICK_MS && tickMs <= 60000 ? tickMs : null;
}

function readBotCount(value) {
  if (isAbsent(value)) return DEFAULT_BOTS;
  if (!/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const count = Number(value);
  return count <= MAX_BOTS ? count : null;
}

export function readSlitherConfig(env) {
  const tickMs = readTickMs(env.SLITHER_TICK_MS);
  if (tickMs === null) return { ok: false, reason: 'invalid-slither-tick-ms' };
  const botCount = readBotCount(env.SLITHER_BOTS);
  if (botCount === null) return { ok: false, reason: 'invalid-slither-bots' };
  return {
    ok: true,
    config: {
      tickMs,
      botCount,
      rankingFile: isAbsent(env.SLITHER_RANKING_FILE) ? DEFAULT_RANKING_FILE : env.SLITHER_RANKING_FILE,
      boardDirectory: isAbsent(env.SLITHER_BOARD_DIR) ? DEFAULT_BOARD_DIRECTORY : env.SLITHER_BOARD_DIR,
    },
  };
}
