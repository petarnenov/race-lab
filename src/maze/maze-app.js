import { formatFrame, createFrameStream } from '../event-stream.js';
import { createBoardAssets } from '../board-assets.js';
import { readDirection, readJsonBody } from '../request-body.js';
import { isWritable, sendJson } from '../http-response.js';
import { createMazeGame, queueDirection, startMazeGame, tickMaze } from './maze-game.js';
import { toLayoutFrame, toMazeFrame, toMazeState } from './maze-wire.js';

const API_PREFIX = '/api/maze/';
const BOARD_PREFIX = '/maze/';
const BODY_LIMIT_BYTES = 1024;
const BODY_FAILURE_STATUS = Object.freeze({ 'invalid-body': 400, 'body-too-large': 413 });
const DIRECTION_FAILURE_STATUS = Object.freeze({ 'invalid-direction': 400, 'not-running': 409 });

function agentFailureStatus(reason) {
  return reason === 'agent-running' ? 409 : 503;
}

// The maze tab: the game under /api/maze/ and its Unity WebGL board under /maze/. A running game steps
// every tickMs and each step goes to every client as a "maze" event; the best score is kept in
// bestScoreStore. agent, when given, builds the Jev runner from { game, broadcastEvent, log }.
export function createMazeApp({
  tickMs,
  boardDirectory,
  clock = { setInterval, clearInterval },
  random = Math.random,
  initialBestScore = 0,
  bestScoreStore = null,
  agent,
  readFile,
  log = () => {},
  trace = () => {},
}) {
  let state = createMazeGame();
  let bestScore = initialBestScore;
  const listeners = new Set();
  const stream = createFrameStream({ log: trace });
  const board = createBoardAssets({ directory: boardDirectory, prefix: BOARD_PREFIX, notBuiltError: 'maze-board-not-built', readFile, log });
  const layoutFrame = toLayoutFrame(tickMs);
  const runner = agent ? agent({ game: agentGame(), broadcastEvent: stream.broadcastEvent, log: trace }) : null;

  function recordBestScore() {
    if (state.score <= bestScore) return;
    bestScore = state.score;
    bestScoreStore?.save(bestScore);
  }

  function publish() {
    recordBestScore();
    stream.broadcastEvent('maze', toMazeFrame(state, bestScore));
    for (const listener of [...listeners]) listener(state);
  }

  function onTick() {
    if (state.status !== 'running') return;
    state = tickMaze(state, { random });
    publish();
  }

  function startNewGame() {
    state = startMazeGame();
    publish();
    return state;
  }

  function changeDirection(direction) {
    const result = queueDirection(state, direction);
    if (result.ok) state = result.state;
    return result;
  }

  // The game as the Jev agent plays it: subscribe(listener) calls listener with every new state.
  function agentGame() {
    return {
      state: () => state,
      startNewGame,
      queueDirection: changeDirection,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }

  const intervalHandle = clock.setInterval(onTick, tickMs);

  async function handleDirection(request, response) {
    const body = await readJsonBody(request, { limitBytes: BODY_LIMIT_BYTES });
    if (!isWritable(response)) return;
    if (!body.ok) return sendJson(response, BODY_FAILURE_STATUS[body.reason], { error: body.reason });
    const requested = readDirection(body.value);
    if (!requested.ok) return sendJson(response, 400, { error: requested.reason });
    const result = changeDirection(requested.direction);
    if (!result.ok) return sendJson(response, DIRECTION_FAILURE_STATUS[result.reason], { error: result.reason });
    return sendJson(response, 200, toMazeState(state, bestScore));
  }

  function handleAgentStart(response) {
    const started = runner.start();
    if (!started.ok) return sendJson(response, agentFailureStatus(started.reason), { error: started.reason });
    return sendJson(response, 202, { run: started.run, status: 'started' });
  }

  async function handleAgentStop(response) {
    try {
      const stopped = await runner.stop();
      if (!isWritable(response)) return;
      if (!stopped.ok) return sendJson(response, 409, { error: stopped.reason });
      sendJson(response, 200, { run: stopped.run, status: 'stopped' });
    } catch {
      log('maze agent stop failed');
      if (isWritable(response)) sendJson(response, 500, { error: 'internal-error' });
    }
  }

  function addEventClient(response) {
    stream.add(response, formatFrame('maze-layout', layoutFrame) + formatFrame('maze', toMazeFrame(state, bestScore)));
  }

  const GET_ROUTES = Object.freeze({
    '/state': (request, response) => sendJson(response, 200, toMazeState(state, bestScore)),
    '/layout': (request, response) => sendJson(response, 200, layoutFrame),
    '/events': (request, response) => addEventClient(response),
  });
  const POST_ROUTES = Object.freeze({
    '/game': (request, response) => sendJson(response, 200, toMazeState(startNewGame(), bestScore)),
    '/direction': handleDirection,
  });
  const AGENT_ROUTES = Object.freeze({
    '/agent': (request, response) => handleAgentStart(response),
    '/agent/stop': (request, response) => handleAgentStop(response),
  });

  function routeFor(method, route) {
    if (method === 'GET' && Object.hasOwn(GET_ROUTES, route)) return GET_ROUTES[route];
    if (method === 'POST' && Object.hasOwn(POST_ROUTES, route)) return POST_ROUTES[route];
    if (method === 'POST' && runner !== null && Object.hasOwn(AGENT_ROUTES, route)) return AGENT_ROUTES[route];
    return (request, response) => sendJson(response, 404, { error: 'not-found' });
  }

  function handles(path) {
    return path.startsWith(API_PREFIX) || board.handles(path);
  }

  function handle(request, response, path) {
    if (path.startsWith(API_PREFIX)) return routeFor(request.method, path.slice(API_PREFIX.length - 1))(request, response);
    if (request.method === 'GET') return board.serve(path, response);
    return sendJson(response, 404, { error: 'not-found' });
  }

  async function close() {
    clock.clearInterval(intervalHandle);
    await runner?.stop();
    listeners.clear();
    stream.endAll();
    await bestScoreStore?.settled();
  }

  return { handles, handle, close, step: onTick, getState: () => state, streamClientCount: () => stream.size() };
}
