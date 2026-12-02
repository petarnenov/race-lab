import { fileURLToPath } from 'node:url';

const DEFAULT_ENGINE_PORT = 3100;
const MAX_PORT = 65535;
const DEFAULT_ENGINE_BIN = fileURLToPath(
  new URL('../../chess-unity/Builds/Engine/RaceLabChess.app/Contents/MacOS/RaceLabChess', import.meta.url),
);
const DEFAULT_BOARD_DIRECTORY = fileURLToPath(new URL('../../chess-unity/Builds/WebGL/', import.meta.url));

function isAbsent(value) {
  return value === undefined || value === '';
}

function readEnginePort(value) {
  if (isAbsent(value)) return DEFAULT_ENGINE_PORT;
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const port = Number(value);
  return port <= MAX_PORT ? port : null;
}

export function readChessConfig(env) {
  const enginePort = readEnginePort(env.CHESS_ENGINE_PORT);
  if (enginePort === null) return { ok: false, reason: 'invalid-chess-engine-port' };
  return {
    ok: true,
    config: {
      enginePort,
      engineBin: isAbsent(env.CHESS_ENGINE_BIN) ? DEFAULT_ENGINE_BIN : env.CHESS_ENGINE_BIN,
      boardDirectory: isAbsent(env.CHESS_BOARD_DIR) ? DEFAULT_BOARD_DIRECTORY : env.CHESS_BOARD_DIR,
    },
  };
}
