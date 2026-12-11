import { fileURLToPath } from 'node:url';

const DEFAULT_ENGINE_PORT = 3100;
const MAX_PORT = 65535;
// The engine is built for the platform of the Unity editor that built it (scripts/chess-unity.js).
const DEFAULT_ENGINE_BINS = {
  darwin: '../../chess-unity/Builds/Engine/RaceLabChess.app/Contents/MacOS/RaceLabChess',
  linux: '../../chess-unity/Builds/Engine/RaceLabChess.x86_64',
};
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

function defaultEngineBin(platform) {
  const relativePath = DEFAULT_ENGINE_BINS[platform] ?? DEFAULT_ENGINE_BINS.darwin;
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

export function readChessConfig(env, platform = process.platform) {
  const enginePort = readEnginePort(env.CHESS_ENGINE_PORT);
  if (enginePort === null) return { ok: false, reason: 'invalid-chess-engine-port' };
  return {
    ok: true,
    config: {
      enginePort,
      engineBin: isAbsent(env.CHESS_ENGINE_BIN) ? defaultEngineBin(platform) : env.CHESS_ENGINE_BIN,
      boardDirectory: isAbsent(env.CHESS_BOARD_DIR) ? DEFAULT_BOARD_DIRECTORY : env.CHESS_BOARD_DIR,
    },
  };
}
