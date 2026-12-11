import { formatFrame, createFrameStream } from '../event-stream.js';
import { createBoardAssets } from '../board-assets.js';
import { readJsonBody } from '../request-body.js';
import { isWritable, sendJson } from '../http-response.js';
import { createWorld } from './world.js';
import { createBots } from './bots.js';
import { createPlayers, readName } from './players.js';
import { recordGame, topEntries } from './ranking.js';
import { toWorldFrame } from './wire.js';

const API_PREFIX = '/api/slither/';
const BOARD_PREFIX = '/slither/';
const BODY_LIMIT_BYTES = 1024;
const BODY_FAILURE_STATUS = Object.freeze({ 'invalid-body': 400, 'body-too-large': 413 });
const PLAYER_FAILURE_STATUS = Object.freeze({ 'unknown-player': 404, 'bad-token': 403 });
const LOOPBACK_ADDRESSES = Object.freeze(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
// A person who sends nothing for this long has left; their snake leaves the arena with them.
export const IDLE_MS = 60_000;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The admin is whoever plays on the machine the server runs on; requests from the network are not.
export function isAdminRequest(request) {
  return LOOPBACK_ADDRESSES.includes(request.socket.remoteAddress);
}

function agentFailureStatus(reason) {
  return reason === 'agent-running' ? 409 : 503;
}

// The slither tab: the arena under /api/slither/ and its Unity WebGL board under /slither/. The arena
// steps every tickMs; each step goes to every client as a "world" event, each finished game updates the
// ranking that rankingStore keeps. Players join by name and play themselves or let Jev play for them;
// botCount snakes played by the server keep them company and stay out of the ranking.
export function createSlitherApp({
  tickMs,
  boardDirectory,
  botCount = 0,
  clock = { setInterval, clearInterval },
  random = Math.random,
  players = createPlayers(),
  initialRanking = [],
  rankingStore = null,
  agent,
  isAdmin = isAdminRequest,
  readFile,
  log = () => {},
  trace = () => {},
}) {
  const world = createWorld({ random, tickMs });
  const bots = createBots({ world, count: botCount, random });
  const stream = createFrameStream({ log: trace });
  const board = createBoardAssets({ directory: boardDirectory, prefix: BOARD_PREFIX, notBuiltError: 'slither-board-not-built', readFile, log });
  let ranking = initialRanking;
  const runner = typeof agent === 'function' ? agent({ gameFor, broadcastEvent: stream.broadcastEvent, log: trace }) : (agent ?? null);

  function driverOf(id) {
    if (bots.has(id)) return 'bot';
    return players.get(id)?.driver ?? 'human';
  }

  function worldFrame() {
    return toWorldFrame(world.snapshot(), driverOf);
  }

  function rankingFrame() {
    return { entries: topEntries(ranking) };
  }

  function viewFor(playerId) {
    const { snakes, food, radius } = world.snapshot();
    const self = snakes.find((snake) => snake.id === playerId);
    if (self === undefined) return null;
    return { self, snakes: snakes.filter((snake) => snake !== self), food, radius };
  }

  function spawn(player) {
    world.spawn(player.id, { name: player.name, hue: player.hue });
  }

  // The snake of one player as the Jev agent drives it.
  function gameFor(playerId) {
    return {
      view: () => viewFor(playerId),
      respawn: () => {
        const player = players.get(playerId);
        if (player !== null && !world.has(playerId)) spawn(player);
      },
      steer: (angle) => world.steer(playerId, angle, false),
    };
  }

  function recordDeaths(dead) {
    for (const { id, score } of dead) {
      const player = players.get(id);
      if (player === null) continue;
      ranking = recordGame(ranking, { name: player.name, driver: player.driver, score });
      stream.broadcastEvent('slither-death', { playerId: id, name: player.name, driver: player.driver, score });
    }
    if (dead.length > 0) {
      rankingStore?.save({ entries: ranking });
      stream.broadcastEvent('slither-ranking', rankingFrame());
    }
  }

  function dropIdlePlayers() {
    for (const player of players.idle(IDLE_MS)) {
      world.remove(player.id);
      players.remove(player.id);
    }
  }

  function onTick() {
    bots.play();
    recordDeaths(world.step());
    dropIdlePlayers();
    if (stream.size() > 0) stream.broadcastEvent('world', worldFrame());
  }

  const intervalHandle = clock.setInterval(onTick, tickMs);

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

  // Resolves { body, player } for a request that names a player by id and token, or null after answering.
  async function readPlayerRequest(request, response) {
    const body = await readObjectBody(request, response);
    if (body === null) return null;
    const known = players.authenticate(body.playerId, body.token);
    if (!known.ok) {
      sendJson(response, PLAYER_FAILURE_STATUS[known.reason], { error: known.reason });
      return null;
    }
    handBackAfterAgent(known.player);
    return { body, player: known.player };
  }

  async function handleJoin(request, response) {
    const body = await readObjectBody(request, response);
    if (body === null) return;
    const name = readName(body.name);
    if (name === null) return sendJson(response, 400, { error: 'invalid-name' });
    const joined = players.join(name);
    if (!joined.ok) return sendJson(response, 409, { error: joined.reason });
    const { id, token, hue } = joined.player;
    return sendJson(response, 201, { playerId: id, token, name, hue });
  }

  async function handleSpawn(request, response) {
    const known = await readPlayerRequest(request, response);
    if (known === null) return;
    const { player } = known;
    if (player.driver === 'jev') return sendJson(response, 409, { error: 'agent-driving' });
    if (world.has(player.id)) return sendJson(response, 409, { error: 'already-playing' });
    spawn(player);
    return sendJson(response, 200, { playerId: player.id, status: 'playing' });
  }

  async function handleSteer(request, response) {
    const known = await readPlayerRequest(request, response);
    if (known === null) return;
    const { body, player } = known;
    if (!Number.isFinite(body.angle) || typeof body.boost !== 'boolean') return sendJson(response, 400, { error: 'invalid-steer' });
    if (player.driver === 'jev') return sendJson(response, 409, { error: 'agent-driving' });
    if (!world.steer(player.id, body.angle, body.boost)) return sendJson(response, 409, { error: 'not-playing' });
    return sendJson(response, 200, { status: 'steered' });
  }

  async function handleLeave(request, response) {
    const known = await readPlayerRequest(request, response);
    if (known === null) return;
    await runner?.stop(known.player.id);
    world.remove(known.player.id);
    players.remove(known.player.id);
    if (isWritable(response)) sendJson(response, 200, { status: 'left' });
  }

  async function handleAgentStart(request, response) {
    const known = await readPlayerRequest(request, response);
    if (known === null) return;
    const { player } = known;
    if (runner.isRunning(player.id)) return sendJson(response, 409, { error: 'agent-running' });
    world.remove(player.id);
    players.setDriver(player.id, 'jev');
    const started = runner.start(player);
    if (!started.ok) {
      players.setDriver(player.id, 'human');
      return sendJson(response, agentFailureStatus(started.reason), { error: started.reason });
    }
    return sendJson(response, 202, { run: started.run, playerId: player.id, status: 'started' });
  }

  async function handleAgentStop(request, response) {
    const known = await readPlayerRequest(request, response);
    if (known === null) return;
    const { player } = known;
    try {
      const stopped = await runner.stop(player.id);
      if (!isWritable(response)) return;
      if (!stopped.ok) return sendJson(response, 409, { error: stopped.reason });
      players.setDriver(player.id, 'human');
      world.remove(player.id);
      sendJson(response, 200, { run: stopped.run, playerId: player.id, status: 'stopped' });
    } catch {
      log('slither agent stop failed');
      if (isWritable(response)) sendJson(response, 500, { error: 'internal-error' });
    }
  }

  // An agent run that ended by itself leaves the snake to its player again.
  function handBackAfterAgent(player) {
    if (player.driver === 'jev' && !runner?.isRunning(player.id)) players.setDriver(player.id, 'human');
  }

  // Empties the arena for everyone. Players stay joined and press Play again; bots and Jev come back by themselves.
  function handleReset(request, response) {
    if (!isAdmin(request)) return sendJson(response, 403, { error: 'not-admin' });
    world.reset();
    stream.broadcastEvent('slither-reset', {});
    stream.broadcastEvent('world', worldFrame());
    return sendJson(response, 200, { status: 'reset' });
  }

  function addEventClient(response) {
    stream.add(response, formatFrame('slither-ranking', rankingFrame()) + formatFrame('world', worldFrame()));
  }

  const POST_ROUTES = Object.freeze({
    '/join': handleJoin,
    '/spawn': handleSpawn,
    '/steer': handleSteer,
    '/leave': handleLeave,
  });
  const AGENT_ROUTES = Object.freeze({ '/agent': handleAgentStart, '/agent/stop': handleAgentStop });

  function handleApi(request, response, route) {
    const { method } = request;
    if (method === 'GET' && route === '/events') return addEventClient(response);
    if (method === 'GET' && route === '/ranking') return sendJson(response, 200, rankingFrame());
    if (method === 'GET' && route === '/admin') return sendJson(response, 200, { admin: isAdmin(request) });
    if (method === 'POST' && route === '/reset') return handleReset(request, response);
    if (method === 'POST' && Object.hasOwn(POST_ROUTES, route)) return POST_ROUTES[route](request, response);
    if (method === 'POST' && Object.hasOwn(AGENT_ROUTES, route) && runner) return AGENT_ROUTES[route](request, response);
    return sendJson(response, 404, { error: 'not-found' });
  }

  function handles(path) {
    return path.startsWith(API_PREFIX) || board.handles(path);
  }

  function handle(request, response, path) {
    if (path.startsWith(API_PREFIX)) return handleApi(request, response, path.slice(API_PREFIX.length - 1));
    if (request.method === 'GET') return board.serve(path, response);
    return sendJson(response, 404, { error: 'not-found' });
  }

  async function close() {
    clock.clearInterval(intervalHandle);
    await runner?.stopAll();
    stream.endAll();
    await rankingStore?.settled();
  }

  return { handles, handle, close, step: onTick, streamClientCount: () => stream.size() };
}
