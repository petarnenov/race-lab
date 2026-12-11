import { realpathSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';
import { createAgentRunner } from './agent-runner.js';
import { createBestScoreStore } from './best-score-store.js';
import { createBoardAssets } from './board-assets.js';
import { createGameApp } from './game-app.js';
import { createChessAgentRunner } from './chess/chess-agent-runner.js';
import { createChessApp } from './chess/chess-app.js';
import { readChessConfig } from './chess/chess-config.js';
import { startChessEngine } from './chess/chess-engine-process.js';
import { createJsonFileStore } from './json-file-store.js';
import { createMazeAgentRunner } from './maze/maze-agent-runner.js';
import { createMazeApp } from './maze/maze-app.js';
import { readMazeConfig } from './maze/maze-config.js';
import { readRanking } from './slither/ranking.js';
import { createSlitherAgentRunner } from './slither/slither-agent-runner.js';
import { createSlitherApp } from './slither/slither-app.js';
import { readSlitherConfig } from './slither/slither-config.js';

const LOOPBACK = '127.0.0.1';
const ALL_ADDRESSES = ['0.0.0.0', '::'];

const CONFIG_ERROR_MESSAGES = {
  'invalid-tick-ms': 'Invalid TICK_MS: expected a positive whole number of milliseconds',
  'invalid-port': 'Invalid PORT: expected a whole number from 0 to 65535',
  'invalid-chess-engine-port': 'Invalid CHESS_ENGINE_PORT: expected a whole number from 1 to 65535',
  'invalid-slither-tick-ms': 'Invalid SLITHER_TICK_MS: expected a whole number of milliseconds from 250 to 60000',
  'invalid-slither-bots': 'Invalid SLITHER_BOTS: expected a whole number from 0 to 15',
  'invalid-maze-tick-ms': 'Invalid MAZE_TICK_MS: expected a whole number of milliseconds from 100 to 60000',
};

// TRACE_LOGS=1 logs every streamed frame and every Jev request and answer; without it they are not logged.
function traceLogger(env, log) {
  return env.TRACE_LOGS === '1' ? log : () => {};
}

function listen(app, port, host) {
  return new Promise((resolve) => {
    const onError = () => resolve({ listening: false });
    app.server.once('error', onError);
    app.server.listen(port, host, () => {
      app.server.off('error', onError);
      resolve({ listening: true, boundPort: app.server.address().port });
    });
  });
}

export async function main({
  env,
  log,
  random = Math.random,
  poisonRandom = Math.random,
  clock = { setInterval, clearInterval },
  openBestScoreStore = (path) => createBestScoreStore({ path, log }),
  startEngine = startChessEngine,
  openRankingStore = (path) => createJsonFileStore({ path, onSaveFailed: () => log('Could not save the slither ranking') }),
  openMazeBestScoreStore = (path) => createBestScoreStore({ path, log, label: 'maze best score' }),
}) {
  const configResult = readConfig(env);
  const chessConfigResult = readChessConfig(env);
  const slitherConfigResult = readSlitherConfig(env);
  const mazeConfigResult = readMazeConfig(env);
  const failedConfig = [configResult, chessConfigResult, slitherConfigResult, mazeConfigResult].find((result) => !result.ok);
  if (failedConfig) {
    log(CONFIG_ERROR_MESSAGES[failedConfig.reason]);
    return { ok: false };
  }
  const { tickMs, port, host, bestScoreFile, snakeBoardDirectory } = configResult.config;
  const bestScoreStore = openBestScoreStore(bestScoreFile);
  const initialBestScore = await bestScoreStore.load();
  const agent = (collaborators) => createAgentRunner({ env, ...collaborators });
  const trace = traceLogger(env, log);
  const { enginePort, engineBin, boardDirectory } = chessConfigResult.config;
  const engine = startEngine({ bin: engineBin, port: enginePort, log });
  const chess = ({ gameUrl }) =>
    createChessApp({
      engineUrl: `http://${LOOPBACK}:${enginePort}`,
      boardDirectory,
      log,
      trace,
      agent: (collaborators) => createChessAgentRunner({ env, gameUrl, ...collaborators }),
    });
  const slither = await openSlither({ env, log, trace, config: slitherConfigResult.config, openRankingStore });
  const maze = await openMaze({ env, log, trace, config: mazeConfigResult.config, openMazeBestScoreStore });
  const gameApp = createGameApp({
    tickMs,
    random,
    poisonRandom,
    clock,
    log,
    trace,
    agent,
    initialBestScore,
    bestScoreStore,
    chess,
    slither,
    maze,
    snakeBoard: createBoardAssets({
      directory: snakeBoardDirectory,
      prefix: '/snake3d/',
      notBuiltError: 'snake-board-not-built',
      log,
    }),
  });
  const app = withEngine(gameApp, engine);
  const outcome = await listen(app, port, host);
  if (!outcome.listening) {
    log(`Could not listen on port ${port}`);
    await app.close();
    return { ok: false };
  }
  log(`race-lab listening on http://${host}:${outcome.boundPort} (tick ${tickMs} ms)`);
  if (ALL_ADDRESSES.includes(host)) networkAddresses().forEach((address) => log(`  on the local network: http://${address}:${outcome.boundPort}`));
  return { ok: true, app, port: outcome.boundPort };
}

async function loadRanking(store, log) {
  const loaded = await store.load();
  if (!loaded.ok) {
    if (loaded.reason !== 'missing') log('Slither ranking file could not be read; starting empty');
    return [];
  }
  const entries = readRanking(loaded.value);
  if (entries === null) log('Slither ranking file is invalid; starting empty');
  return entries ?? [];
}

async function openSlither({ env, log, trace, config, openRankingStore }) {
  const rankingStore = openRankingStore(config.rankingFile);
  return createSlitherApp({
    tickMs: config.tickMs,
    botCount: config.botCount,
    boardDirectory: config.boardDirectory,
    rankingStore,
    initialRanking: await loadRanking(rankingStore, log),
    log,
    trace,
    agent: (collaborators) => createSlitherAgentRunner({ env, ...collaborators }),
  });
}

async function openMaze({ env, log, trace, config, openMazeBestScoreStore }) {
  const bestScoreStore = openMazeBestScoreStore(config.bestScoreFile);
  return createMazeApp({
    tickMs: config.tickMs,
    boardDirectory: config.boardDirectory,
    bestScoreStore,
    initialBestScore: await bestScoreStore.load(),
    log,
    trace,
    agent: (collaborators) => createMazeAgentRunner({ env, ...collaborators }),
  });
}

// The IPv4 addresses other machines of the local network can reach this one at.
function networkAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
}

// Closing the app also stops the chess engine it started.
function withEngine(app, engine) {
  return {
    ...app,
    async close() {
      await app.close();
      await engine.stop();
    },
  };
}

function isThisModule(path) {
  try {
    return realpathSync(path) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

function isDirectExecution() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return isThisModule(entry) || isThisModule(`${entry}.js`);
}

if (isDirectExecution()) {
  const result = await main({ env: process.env, log: console.log });
  if (!result.ok) {
    process.exitCode = 1;
  }
}
