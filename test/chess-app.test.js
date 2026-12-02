import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createGameApp } from '../src/game-app.js';
import { createChessApp } from '../src/chess/chess-app.js';
import { chessFrame, sseText } from './chess-fixtures.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };

function listen(server) {
  return new Promise((resolve) => server.listen(0, HOST, () => resolve(server.address().port)));
}

function readBody(request) {
  return new Promise((resolve) => {
    let text = '';
    request.on('data', (chunk) => {
      text += chunk;
    });
    request.on('end', () => resolve(text));
  });
}

// A stand-in for the Unity engine: it answers with fixed states and records what it was sent.
async function startFakeEngine(t) {
  const engine = { requests: [], streams: [], state: chessFrame() };
  const server = http.createServer(async (request, response) => {
    if (request.url === '/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write(sseText('chess', engine.state));
      engine.streams.push(response);
      return;
    }
    const body = await readBody(request);
    engine.requests.push({ method: request.method, path: request.url, body });
    const status = request.url === '/move' && JSON.parse(body).move === 'e2e5' ? 409 : 200;
    const text = status === 200 ? JSON.stringify(engine.state) : '{"error":"illegal-move"}';
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(text);
  });
  const port = await listen(server);
  engine.url = `http://${HOST}:${port}`;
  engine.publish = (state) => {
    engine.state = state;
    for (const stream of engine.streams) stream.write(sseText('chess', state));
  };
  t.after(async () => {
    for (const stream of engine.streams) stream.end();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return engine;
}

function fakeRunner() {
  const runner = {
    starts: [],
    stops: [],
    startAnswer: { ok: true, run: 1 },
    stopAnswer: { ok: true, run: 1 },
    start: (color) => {
      runner.starts.push(color);
      return runner.startAnswer;
    },
    stop: async (color) => {
      runner.stops.push(color);
      return runner.stopAnswer;
    },
    settled: async () => {},
  };
  return runner;
}

function manualClock() {
  return { setInterval: () => 'handle', clearInterval: () => {} };
}

async function startApp(t, { engineUrl, boardDirectory = '/nonexistent-board/', runner = fakeRunner() } = {}) {
  const chess = () => createChessApp({ engineUrl, boardDirectory, agent: runner });
  const app = createGameApp({ tickMs: 1000, random: () => 0, clock: manualClock(), chess });
  const port = await listen(app.server);
  t.after(() => app.close());
  return { port, runner, base: `http://${HOST}:${port}` };
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function readFirstFrames(url, count) {
  const response = await fetch(url);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (text.split('\n\n').length <= count) {
    const { value } = await reader.read();
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text.split('\n\n').slice(0, count).map((block) => block + '\n\n');
}

async function waitFor(condition) {
  for (let turn = 0; turn < 300; turn += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('condition not reached');
}

test('a move goes to the engine with its body and the engine answer comes back', TEST_OPTIONS, async (t) => {
  const engine = await startFakeEngine(t);
  const { base } = await startApp(t, { engineUrl: engine.url });

  const played = await postJson(`${base}/api/chess/move`, { color: 'white', move: 'e2e4' });
  const refused = await postJson(`${base}/api/chess/move`, { color: 'white', move: 'e2e5' });

  assert.equal(played.status, 200);
  assert.equal(played.body.seq, 1);
  assert.deepEqual(refused, { status: 409, body: { error: 'illegal-move' } });
  assert.deepEqual(engine.requests[0], { method: 'POST', path: '/move', body: '{"color":"white","move":"e2e4"}' });
});

test('the game, state and draw routes reach the engine', TEST_OPTIONS, async (t) => {
  const engine = await startFakeEngine(t);
  const { base } = await startApp(t, { engineUrl: engine.url });

  assert.equal((await fetch(`${base}/api/chess/state`)).status, 200);
  assert.equal((await fetch(`${base}/api/chess/game`, { method: 'POST' })).status, 200);
  for (const route of ['claim-draw', 'resign', 'offer-draw', 'accept-draw']) {
    assert.equal((await postJson(`${base}/api/chess/${route}`, { color: 'black' })).status, 200);
  }

  assert.deepEqual(
    engine.requests.map((request) => `${request.method} ${request.path} ${request.body}`),
    [
      'GET /state ',
      'POST /game {}',
      'POST /claim-draw {"color":"black"}',
      'POST /resign {"color":"black"}',
      'POST /offer-draw {"color":"black"}',
      'POST /accept-draw {"color":"black"}',
    ],
  );
});

test('a body that is not a JSON object is refused before the engine', TEST_OPTIONS, async (t) => {
  const engine = await startFakeEngine(t);
  const { base } = await startApp(t, { engineUrl: engine.url });

  assert.deepEqual(await postJson(`${base}/api/chess/move`, '[1]'), { status: 400, body: { error: 'invalid-body' } });
  assert.deepEqual(await postJson(`${base}/api/chess/move`, '{'), { status: 400, body: { error: 'invalid-body' } });
  assert.equal(
    (await postJson(`${base}/api/chess/move`, JSON.stringify({ move: 'x'.repeat(2000) }))).status,
    413,
  );
  assert.equal(engine.requests.length, 0);
});

test('without an engine the API answers chess-engine-unavailable', TEST_OPTIONS, async (t) => {
  const { base } = await startApp(t, { engineUrl: `http://${HOST}:1` });

  assert.deepEqual(await postJson(`${base}/api/chess/move`, { color: 'white', move: 'e2e4' }), {
    status: 503,
    body: { error: 'chess-engine-unavailable' },
  });
});

test('the event stream relays the engine states to every client', TEST_OPTIONS, async (t) => {
  const engine = await startFakeEngine(t);
  const { base } = await startApp(t, { engineUrl: engine.url });
  await waitFor(() => engine.streams.length === 1);

  const framesPromise = readFirstFrames(`${base}/api/chess/events`, 2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  engine.publish(chessFrame({ seq: 2, turn: 'black' }));
  const frames = await framesPromise;

  assert.deepEqual(frames, [sseText('chess', chessFrame()), sseText('chess', chessFrame({ seq: 2, turn: 'black' }))]);
});

test('agents start and stop per colour', TEST_OPTIONS, async (t) => {
  const { base, runner } = await startApp(t, { engineUrl: `http://${HOST}:1` });

  assert.deepEqual(await postJson(`${base}/api/chess/agent`, { color: 'black' }), {
    status: 202,
    body: { run: 1, color: 'black', status: 'started' },
  });
  runner.startAnswer = { ok: false, reason: 'agent-running' };
  assert.deepEqual(await postJson(`${base}/api/chess/agent`, { color: 'black' }), {
    status: 409,
    body: { error: 'agent-running' },
  });
  runner.startAnswer = { ok: false, reason: 'missing-key' };
  assert.equal((await postJson(`${base}/api/chess/agent`, { color: 'white' })).status, 503);
  assert.deepEqual(await postJson(`${base}/api/chess/agent`, { color: 'green' }), {
    status: 400,
    body: { error: 'invalid-color' },
  });
  assert.deepEqual(await postJson(`${base}/api/chess/agent/stop`, { color: 'black' }), {
    status: 200,
    body: { run: 1, color: 'black', status: 'stopped' },
  });
  runner.stopAnswer = { ok: false, reason: 'agent-not-running' };
  assert.deepEqual(await postJson(`${base}/api/chess/agent/stop`, { color: 'black' }), {
    status: 409,
    body: { error: 'agent-not-running' },
  });
  runner.stop = async () => {
    throw new Error('broken');
  };
  assert.deepEqual(await postJson(`${base}/api/chess/agent/stop`, { color: 'white' }), {
    status: 500,
    body: { error: 'internal-error' },
  });
  assert.deepEqual(runner.starts, ['black', 'black', 'white']);
});

test('unknown chess routes and methods answer not-found', TEST_OPTIONS, async (t) => {
  const { base } = await startApp(t, { engineUrl: `http://${HOST}:1` });

  assert.equal((await fetch(`${base}/api/chess/move`)).status, 404);
  assert.equal((await fetch(`${base}/api/chess/nothing`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${base}/chess/index.html`, { method: 'POST' })).status, 404);
});

test('the board files are served from the board directory with the WebGL content types', TEST_OPTIONS, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-board-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'Build'));
  await writeFile(join(directory, 'index.html'), '<canvas></canvas>');
  await writeFile(join(directory, 'Build', 'WebGL.wasm'), Buffer.from([0, 97, 115, 109]));
  const { base } = await startApp(t, { engineUrl: `http://${HOST}:1`, boardDirectory: directory });

  const page = await fetch(`${base}/chess/`);
  const wasm = await fetch(`${base}/chess/Build/WebGL.wasm`);

  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(page.headers.get('content-security-policy'), /'wasm-unsafe-eval'/);
  assert.equal(await page.text(), '<canvas></canvas>');
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  assert.equal((await fetch(`${base}/chess/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/chess/..%2F..%2Fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/chess/%E0%A4%A`)).status, 404);
  assert.equal((await fetch(`${base}/chess/notes.txt`)).status, 404);
});

test('a board that is not built answers chess-board-not-built', TEST_OPTIONS, async (t) => {
  const { base } = await startApp(t, { engineUrl: `http://${HOST}:1` });

  const response = await fetch(`${base}/chess/`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'chess-board-not-built' });
});
