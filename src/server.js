import { realpathSync } from 'node:fs';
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

const HOST = '127.0.0.1';

const CONFIG_ERROR_MESSAGES = {
  'invalid-tick-ms': 'Invalid TICK_MS: expected a positive whole number of milliseconds',
  'invalid-port': 'Invalid PORT: expected a whole number from 0 to 65535',
  'invalid-chess-engine-port': 'Invalid CHESS_ENGINE_PORT: expected a whole number from 1 to 65535',
};

// TRACE_LOGS=1 logs every streamed frame and every Jev request and answer; without it they are not logged.
function traceLogger(env, log) {
  return env.TRACE_LOGS === '1' ? log : () => {};
}

function listen(app, port) {
  return new Promise((resolve) => {
    const onError = () => resolve({ listening: false });
    app.server.once('error', onError);
    app.server.listen(port, HOST, () => {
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
}) {
  const configResult = readConfig(env);
  const chessConfigResult = readChessConfig(env);
  const failedConfig = [configResult, chessConfigResult].find((result) => !result.ok);
  if (failedConfig) {
    log(CONFIG_ERROR_MESSAGES[failedConfig.reason]);
    return { ok: false };
  }
  const { tickMs, port, bestScoreFile, snakeBoardDirectory } = configResult.config;
  const bestScoreStore = openBestScoreStore(bestScoreFile);
  const initialBestScore = await bestScoreStore.load();
  const agent = (collaborators) => createAgentRunner({ env, ...collaborators });
  const trace = traceLogger(env, log);
  const { enginePort, engineBin, boardDirectory } = chessConfigResult.config;
  const engine = startEngine({ bin: engineBin, port: enginePort, log });
  const chess = ({ gameUrl }) =>
    createChessApp({
      engineUrl: `http://${HOST}:${enginePort}`,
      boardDirectory,
      log,
      trace,
      agent: (collaborators) => createChessAgentRunner({ env, gameUrl, ...collaborators }),
    });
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
    snakeBoard: createBoardAssets({
      directory: snakeBoardDirectory,
      prefix: '/snake3d/',
      notBuiltError: 'snake-board-not-built',
      log,
    }),
  });
  const app = withEngine(gameApp, engine);
  const outcome = await listen(app, port);
  if (!outcome.listening) {
    log(`Could not listen on port ${port}`);
    await app.close();
    return { ok: false };
  }
  log(`race-lab listening on http://${HOST}:${outcome.boundPort} (tick ${tickMs} ms)`);
  return { ok: true, app, port: outcome.boundPort };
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
