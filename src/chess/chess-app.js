import { CHESS_COLORS } from '../../agent/chess-player.js';
import { formatFrame, createFrameStream } from '../event-stream.js';
import { readJsonBody } from '../request-body.js';
import { isWritable, sendJson, sendJsonText } from '../http-response.js';
import { createBoardAssets } from '../board-assets.js';
import { createChessRelay } from './chess-relay.js';

const API_PREFIX = '/api/chess/';
const BODY_LIMIT_BYTES = 1024;
const BODY_FAILURE_STATUS = Object.freeze({ 'invalid-body': 400, 'body-too-large': 413 });
// The engine routes that take a JSON body with the colour of the player.
const PLAYER_ROUTES = Object.freeze(['/move', '/claim-draw', '/resign', '/offer-draw', '/accept-draw']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function agentFailureStatus(reason) {
  return reason === 'agent-running' ? 409 : 503;
}

// The chess tab: the API under /api/chess/ and the Unity WebGL board under /chess/. The game itself
// lives in the Unity engine at engineUrl; this app forwards requests to it and relays its states.
// log takes the lines worth keeping; trace takes every streamed frame and every Jev exchange.
export function createChessApp({
  engineUrl,
  boardDirectory,
  agent,
  fetch = globalThis.fetch,
  readFile,
  log = () => {},
  trace = () => {},
}) {
  const stream = createFrameStream({ log: trace });
  const relay = createChessRelay({ engineUrl, fetch, log, onState: (state) => stream.broadcastEvent('chess', state) });
  const board = createBoardAssets({
    directory: boardDirectory,
    prefix: '/chess/',
    notBuiltError: 'chess-board-not-built',
    readFile,
    log,
  });
  const runner = typeof agent === 'function' ? agent({ broadcastEvent: stream.broadcastEvent, log: trace }) : agent;

  function handles(path) {
    return path.startsWith(API_PREFIX) || board.handles(path);
  }

  async function forward(method, enginePath, body, response) {
    let status;
    let text;
    try {
      const answer = await fetch(`${engineUrl}${enginePath}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body,
      });
      status = answer.status;
      text = await answer.text();
    } catch {
      if (isWritable(response)) sendJson(response, 503, { error: 'chess-engine-unavailable' });
      return;
    }
    if (isWritable(response)) sendJsonText(response, status, text);
  }

  // Resolves the parsed JSON object of the request, or null after answering the failure.
  async function readObjectBody(request, response) {
    const body = await readJsonBody(request, { limitBytes: BODY_LIMIT_BYTES });
    if (!isWritable(response)) return null;
    if (!body.ok) {
      sendJson(response, BODY_FAILURE_STATUS[body.reason], { error: body.reason });
      return null;
    }
    if (!isPlainObject(body.value)) {
      sendJson(response, 400, { error: 'invalid-body' });
      return null;
    }
    return body.value;
  }

  async function forwardPlayerRequest(request, response, enginePath) {
    const body = await readObjectBody(request, response);
    if (body !== null) await forward('POST', enginePath, JSON.stringify(body), response);
  }

  async function readAgentColor(request, response) {
    const body = await readObjectBody(request, response);
    if (body === null) return null;
    if (!CHESS_COLORS.includes(body.color)) {
      sendJson(response, 400, { error: 'invalid-color' });
      return null;
    }
    return body.color;
  }

  async function handleAgentStart(request, response) {
    const color = await readAgentColor(request, response);
    if (color === null) return;
    const started = runner.start(color);
    if (started.ok) sendJson(response, 202, { run: started.run, color, status: 'started' });
    else sendJson(response, agentFailureStatus(started.reason), { error: started.reason });
  }

  async function handleAgentStop(request, response) {
    const color = await readAgentColor(request, response);
    if (color === null) return;
    try {
      const stopped = await runner.stop(color);
      if (!isWritable(response)) return;
      if (stopped.ok) sendJson(response, 200, { run: stopped.run, color, status: 'stopped' });
      else sendJson(response, 409, { error: stopped.reason });
    } catch {
      log('chess agent stop failed');
      if (isWritable(response)) sendJson(response, 500, { error: 'internal-error' });
    }
  }

  function addEventClient(response) {
    const latest = relay.latestState();
    stream.add(response, latest === null ? '' : formatFrame('chess', latest));
  }

  function handleApi(request, response, route) {
    const { method } = request;
    if (method === 'GET' && route === '/events') return addEventClient(response);
    if (method === 'GET' && route === '/state') return forward('GET', '/state', undefined, response);
    if (method === 'POST' && route === '/game') return forward('POST', '/game', '{}', response);
    if (method === 'POST' && PLAYER_ROUTES.includes(route)) return forwardPlayerRequest(request, response, route);
    if (method === 'POST' && route === '/agent' && runner) return handleAgentStart(request, response);
    if (method === 'POST' && route === '/agent/stop' && runner) return handleAgentStop(request, response);
    return sendJson(response, 404, { error: 'not-found' });
  }

  function handle(request, response, path) {
    if (path.startsWith(API_PREFIX)) return handleApi(request, response, path.slice(API_PREFIX.length - 1));
    if (request.method === 'GET') return board.serve(path, response);
    return sendJson(response, 404, { error: 'not-found' });
  }

  async function close() {
    await relay.stop();
    stream.endAll();
    await runner?.settled();
  }

  return { handles, handle, close, streamClientCount: () => stream.size() };
}
