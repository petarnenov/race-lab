import http from 'node:http';
import { changeDirection as changeGameDirection, createGame, restartGame, startGame, tick } from './game.js';
import { createEventStream } from './event-stream.js';
import { createStaticAssets } from './static-assets.js';
import { readDirection, readJsonBody } from './request-body.js';
import { isWritable, sendJson } from './http-response.js';

const BODY_LIMIT_BYTES = 1024;

const BODY_FAILURE_STATUS = Object.freeze({ 'invalid-body': 400, 'body-too-large': 413 });
const DIRECTION_FAILURE_STATUS = Object.freeze({ 'invalid-direction': 400, 'not-running': 409 });

function agentFailureStatus(reason) {
  return reason === 'agent-running' ? 409 : 503;
}

function pathOf(url) {
  return url.split('?')[0];
}

function toRestState({ poison, ...restState }) {
  return restState;
}

export function createGameApp({
  tickMs,
  random,
  poisonRandom,
  clock,
  log = () => {},
  trace = () => {},
  readAsset,
  agent,
  initialBestScore = 0,
  bestScoreStore = null,
  chess,
  slither = null,
  maze = null,
  snakeBoard = null,
}) {
  const assets = createStaticAssets({ readFile: readAsset, log });
  let state = createGame({ random });
  let bestScore = initialBestScore;
  const stream = createEventStream({ log: trace });
  const runner =
    typeof agent === 'function'
      ? agent({
          gameUrl: ownUrl,
          broadcastEvent: stream.broadcastEvent,
          log: trace,
        })
      : agent;
  const chessApp = typeof chess === 'function' ? chess({ gameUrl: ownUrl }) : (chess ?? null);

  function ownUrl() {
    return `http://127.0.0.1:${server.address().port}`;
  }

  function handleAgentRequest(response) {
    const started = runner.start();
    if (started.ok) {
      sendJson(response, 202, { run: started.run, status: 'started', lives: started.lives });
    } else {
      sendJson(response, agentFailureStatus(started.reason), { error: started.reason });
    }
  }

  async function handleAgentStopRequest(response) {
    try {
      const stopped = await runner.stop();
      if (!isWritable(response)) return;
      if (stopped.ok) {
        sendJson(response, 200, { run: stopped.run, status: 'stopped' });
      } else {
        sendJson(response, 409, { error: stopped.reason });
      }
    } catch {
      log('agent stop failed');
      if (isWritable(response)) sendJson(response, 500, { error: 'internal-error' });
    }
  }

  function recordBestScore() {
    if (state.score > bestScore) {
      bestScore = state.score;
      bestScoreStore?.save(bestScore);
    }
  }

  function onTick() {
    const next = tick(state, { random, poisonRandom });
    if (next.tick !== state.tick) {
      state = next;
      recordBestScore();
      stream.broadcast(state, bestScore);
    }
  }

  async function handleDirectionRequest(request, response) {
    const body = await readJsonBody(request, { limitBytes: BODY_LIMIT_BYTES });
    if (!isWritable(response)) {
      return;
    }
    if (!body.ok) {
      sendJson(response, BODY_FAILURE_STATUS[body.reason], { error: body.reason });
      return;
    }
    const requested = readDirection(body.value);
    if (!requested.ok) {
      sendJson(response, BODY_FAILURE_STATUS[requested.reason], { error: requested.reason });
      return;
    }
    const result = changeDirection(requested.direction);
    if (result.ok) {
      sendJson(response, 200, toRestState(result.state));
    } else {
      sendJson(response, DIRECTION_FAILURE_STATUS[result.reason], { error: result.reason });
    }
  }

  function handleRequest(request, response) {
    const path = pathOf(request.url);
    if (request.method === 'GET' && path === '/api/state') {
      sendJson(response, 200, toRestState(state));
    } else if (request.method === 'GET' && path === '/api/events') {
      stream.add(response, state, bestScore);
    } else if (request.method === 'POST' && path === '/api/game') {
      sendJson(response, 200, toRestState(startNewGame()));
    } else if (request.method === 'POST' && path === '/api/direction') {
      handleDirectionRequest(request, response);
    } else if (request.method === 'POST' && path === '/api/agent' && runner) {
      handleAgentRequest(response);
    } else if (request.method === 'POST' && path === '/api/agent/stop' && runner) {
      handleAgentStopRequest(response);
    } else if (request.method === 'GET' && snakeBoard?.handles(path)) {
      snakeBoard.serve(path, response);
    } else if (maze?.handles(path)) {
      maze.handle(request, response, path);
    } else if (slither?.handles(path)) {
      slither.handle(request, response, path);
    } else if (chessApp?.handles(path)) {
      chessApp.handle(request, response, path);
    } else if (request.method === 'GET' && assets.handles(path)) {
      assets.serve(path, response);
    } else {
      sendJson(response, 404, { error: 'not-found' });
    }
  }

  const server = http.createServer(handleRequest);
  const intervalHandle = clock.setInterval(onTick, tickMs);

  function startNewGame() {
    state = startGame(restartGame({ random }));
    recordBestScore();
    stream.broadcast(state, bestScore);
    return state;
  }

  function changeDirection(direction) {
    const result = changeGameDirection(state, direction);
    if (result.ok) {
      state = result.state;
      recordBestScore();
    }
    return result;
  }

  async function close() {
    clock.clearInterval(intervalHandle);
    stream.endAll();
    await runner?.settled();
    await chessApp?.close();
    await slither?.close();
    await maze?.close();
    await bestScoreStore?.settled();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return {
    server,
    getState: () => state,
    startNewGame,
    changeDirection,
    streamClientCount: () => stream.size(),
    close,
  };
}
