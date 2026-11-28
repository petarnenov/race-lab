import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { createGameApp } from '../src/game-app.js';
import { chooseDirection, playGame, runCli } from '../examples/play-game.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const TICK_MS = 20;
const MAX_YIELD_TURNS = 1000;
const SCRIPT_PATH = fileURLToPath(new URL('../examples/play-game.js', import.meta.url));
const FINAL_LINE = /^game over: score \d+$/;

function snakeAt(head, direction) {
  return { direction, segments: [head] };
}

function steer(direction, head, mouse, { score = 0, startScore = 0 } = {}) {
  return chooseDirection(snakeAt(head, direction), mouse, { score, startScore });
}

function recordingLog() {
  const lines = [];
  const log = (line) => lines.push(line);
  log.lines = lines;
  return log;
}

function trackSockets(server) {
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return sockets;
}

async function startRealClockApp(t) {
  const clock = { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (handle) => clearInterval(handle) };
  const app = createGameApp({ tickMs: TICK_MS, random: () => 0.5, clock });
  const sockets = trackSockets(app.server);
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  t.after(async () => {
    sockets.forEach((socket) => socket.destroy());
    await app.close();
  });
  return { app, baseUrl: `http://${HOST}:${app.server.address().port}` };
}

function sseFrame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function snakeEvent(tick, status, head, direction = 'right') {
  return sseFrame('snake', { tick, status, score: 0, direction, segments: [head] });
}

function mouseEvent(tick, x, y) {
  return sseFrame('mouse', { tick, x, y });
}

const CONNECT_FRAMES = snakeEvent(0, 'ready', { x: 10, y: 10 }) + mouseEvent(0, 11, 5);
const NEW_GAME_FRAMES =
  snakeEvent(0, 'running', { x: 10, y: 10 }) +
  mouseEvent(0, 11, 5) +
  snakeEvent(1, 'running', { x: 11, y: 10 }) +
  mouseEvent(1, 11, 5);
const OVER_FRAME = snakeEvent(2, 'over', { x: 11, y: 9 }, 'up');

// A stub that answers fixed statuses so the failure paths of the client are deterministic.
async function startStub(t, script = {}) {
  const {
    eventsStatus = 200,
    keepErrorStreamOpen = false,
    connectText = CONNECT_FRAMES,
    gameStatus = 200,
    afterNewGame = 'play',
    newGameText = NEW_GAME_FRAMES,
    directionStatus = 200,
  } = script;
  const directionRequests = [];
  let events = null;
  const server = http.createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/api/events') {
      if (eventsStatus !== 200) {
        response.writeHead(eventsStatus);
        if (keepErrorStreamOpen) {
          response.write('{"error":"busy"}');
        } else {
          response.end();
        }
        return;
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write(connectText);
      events = response;
    } else if (request.method === 'POST' && request.url === '/api/game') {
      response.writeHead(gameStatus).end('{}');
      if (gameStatus === 200 && afterNewGame === 'play') {
        events.write(newGameText);
      } else if (gameStatus === 200 && afterNewGame === 'end-stream') {
        events.end();
      } else if (gameStatus === 200 && afterNewGame === 'reset-stream') {
        events.socket.destroy();
      }
    } else if (request.method === 'POST' && request.url === '/api/direction') {
      let text = '';
      request.on('data', (chunk) => {
        text += chunk;
      });
      request.on('end', () => {
        directionRequests.push(JSON.parse(text));
        response.writeHead(directionStatus).end('{}');
        events.write(OVER_FRAME);
      });
    } else {
      response.writeHead(404).end();
    }
  });
  const sockets = trackSockets(server);
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(async () => {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  });
  return { baseUrl: `http://${HOST}:${server.address().port}`, directionRequests, sockets };
}

async function closedPortUrl() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, HOST, resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return `http://${HOST}:${port}`;
}

async function assertPlayFails(baseUrl, code) {
  const log = recordingLog();

  await assert.rejects(playGame({ baseUrl, log }), (error) => error.code === code && error.message === code);

  assert.deepEqual(log.lines, []);
}

const STEERING_TABLE = [
  { name: 'horizontal first when the mouse is to the right', direction: 'right', head: { x: 5, y: 5 }, mouse: { x: 8, y: 8 }, expected: 'right' },
  { name: 'horizontal first when the mouse is to the left of a vertical snake', direction: 'up', head: { x: 5, y: 5 }, mouse: { x: 2, y: 2 }, expected: 'left' },
  { name: 'vertical when the mouse is in the same column below', direction: 'right', head: { x: 5, y: 5 }, mouse: { x: 5, y: 8 }, expected: 'down' },
  { name: 'vertical when the mouse is in the same column above', direction: 'left', head: { x: 5, y: 5 }, mouse: { x: 5, y: 2 }, expected: 'up' },
  { name: 'vertical after skipping a horizontal reversal', direction: 'right', head: { x: 5, y: 5 }, mouse: { x: 2, y: 8 }, expected: 'down' },
  { name: 'vertical up after skipping a horizontal reversal', direction: 'left', head: { x: 5, y: 5 }, mouse: { x: 8, y: 2 }, expected: 'up' },
  { name: 'horizontal after skipping a vertical reversal', direction: 'up', head: { x: 5, y: 5 }, mouse: { x: 8, y: 8 }, expected: 'right' },
  { name: 'horizontal left after skipping a vertical reversal', direction: 'down', head: { x: 5, y: 5 }, mouse: { x: 2, y: 2 }, expected: 'left' },
  { name: 'the current direction when the head is on the mouse', direction: 'down', head: { x: 5, y: 5 }, mouse: { x: 5, y: 5 }, expected: 'down' },
];

test('chooseDirection steers toward the mouse and never reverses', TEST_OPTIONS, () => {
  for (const { name, direction, head, mouse, expected } of STEERING_TABLE) {
    const chosen = steer(direction, head, mouse);

    assert.equal(chosen, expected, name);
    assert.notEqual(chosen, { up: 'down', down: 'up', left: 'right', right: 'left' }[direction], name);
  }
});

const BEHIND_TABLE = [
  { name: 'right with the mouse behind turns up', direction: 'right', head: { x: 5, y: 5 }, mouse: { x: 2, y: 5 }, expected: 'up' },
  { name: 'left with the mouse behind turns up', direction: 'left', head: { x: 5, y: 5 }, mouse: { x: 8, y: 5 }, expected: 'up' },
  { name: 'right on the top row turns down', direction: 'right', head: { x: 5, y: 0 }, mouse: { x: 2, y: 0 }, expected: 'down' },
  { name: 'up with the mouse behind turns left', direction: 'up', head: { x: 5, y: 5 }, mouse: { x: 5, y: 8 }, expected: 'left' },
  { name: 'down with the mouse behind turns left', direction: 'down', head: { x: 5, y: 5 }, mouse: { x: 5, y: 2 }, expected: 'left' },
  { name: 'down in the left column turns right', direction: 'down', head: { x: 0, y: 5 }, mouse: { x: 0, y: 2 }, expected: 'right' },
];

test('chooseDirection turns aside when the mouse is directly behind', TEST_OPTIONS, () => {
  for (const { name, direction, head, mouse, expected } of BEHIND_TABLE) {
    assert.equal(steer(direction, head, mouse), expected, name);
  }
});

test('chooseDirection keeps going straight after the first mouse is eaten', TEST_OPTIONS, () => {
  for (const direction of ['up', 'down', 'left', 'right']) {
    const chosen = steer(direction, { x: 5, y: 5 }, { x: 1, y: 9 }, { score: 1, startScore: 0 });

    assert.equal(chosen, direction);
  }
  assert.equal(steer('left', { x: 5, y: 5 }, { x: 9, y: 5 }, { score: 4, startScore: 3 }), 'left');
  assert.equal(steer('left', { x: 5, y: 5 }, { x: 9, y: 5 }, { score: 3, startScore: 3 }), 'up');
});

test('playGame plays a game to the end through the API and logs the final score', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startRealClockApp(t);
  const log = recordingLog();

  const finalFrame = await playGame({ baseUrl, log });

  assert.equal(finalFrame.status, 'over');
  assert.equal(log.lines.length, 1);
  assert.match(log.lines[0], FINAL_LINE);
  assert.equal(log.lines[0], `game over: score ${finalFrame.score}`);
});

test('runCli exits 0 after a finished game', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startRealClockApp(t);
  const log = recordingLog();

  const exitCode = await runCli({ env: { BASE_URL: baseUrl }, log });

  assert.equal(exitCode, 0);
  assert.equal(log.lines.length, 1);
  assert.match(log.lines[0], FINAL_LINE);
});

test('runCli without a server logs a fixed line and exits 1', TEST_OPTIONS, async () => {
  const log = recordingLog();

  const exitCode = await runCli({ env: { BASE_URL: await closedPortUrl() }, log });

  assert.equal(exitCode, 1);
  assert.deepEqual(log.lines, ['Could not play: unreachable']);
});

test('playGame fails with bad-response when the event stream does not answer 200', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { eventsStatus: 500 });

  await assertPlayFails(baseUrl, 'bad-response');
});

test('playGame fails with bad-response when POST /api/game does not answer 200', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { gameStatus: 500 });

  await assertPlayFails(baseUrl, 'bad-response');
});

test('playGame fails with bad-response when POST /api/direction answers anything but 200 or 409', TEST_OPTIONS, async (t) => {
  const { baseUrl, directionRequests } = await startStub(t, { directionStatus: 400 });

  await assertPlayFails(baseUrl, 'bad-response');

  assert.deepEqual(directionRequests, [{ direction: 'up' }]);
});

test('playGame fails with bad-response when the stream carries a malformed frame', TEST_OPTIONS, async (t) => {
  const malformedFrames = [
    'hello\n\n',
    'event: snake\ndata: {nope\n\n',
    'data: {}\n\n',
    'event: snake\ndata: null\n\n',
    'event: snake\ndata: [1]\n\n',
  ];
  for (const connectText of malformedFrames) {
    const { baseUrl } = await startStub(t, { connectText });

    await assertPlayFails(baseUrl, 'bad-response');
  }
});

test('playGame fails with stream-ended when the stream ends before the game is over', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { afterNewGame: 'end-stream' });

  await assertPlayFails(baseUrl, 'stream-ended');
});

test('playGame fails with stream-ended when the server resets the stream mid-game', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { afterNewGame: 'reset-stream' });

  await assertPlayFails(baseUrl, 'stream-ended');
});

test('playGame releases an event stream that answers an error and stays open without waiting for garbage collection', TEST_OPTIONS, async (t) => {
  const { baseUrl, sockets } = await startStub(t, { eventsStatus: 500, keepErrorStreamOpen: true });

  await assertPlayFails(baseUrl, 'bad-response');
  for (let turn = 0; turn < MAX_YIELD_TURNS && sockets.size > 0; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  assert.equal(sockets.size, 0);
});

test('runCli logs a fixed line and exits 1 when the server resets the stream', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { afterNewGame: 'reset-stream' });
  const log = recordingLog();

  const exitCode = await runCli({ env: { BASE_URL: baseUrl }, log });

  assert.equal(exitCode, 1);
  assert.deepEqual(log.lines, ['Could not play: stream-ended']);
  assert.doesNotMatch(log.lines.join('\n'), /TypeError|terminated/);
});

test('playGame tolerates a 409 answer to a direction and finishes when the game is over', TEST_OPTIONS, async (t) => {
  const { baseUrl, directionRequests } = await startStub(t, { directionStatus: 409 });
  const log = recordingLog();

  const finalFrame = await playGame({ baseUrl, log });

  assert.equal(finalFrame.status, 'over');
  assert.deepEqual(directionRequests, [{ direction: 'up' }]);
  assert.deepEqual(log.lines, ['game over: score 0']);
});

test('playGame ignores the frames of the previous game until the new game starts', TEST_OPTIONS, async (t) => {
  const staleSnake = sseFrame('snake', { tick: 9, status: 'over', score: 2, direction: 'right', segments: [{ x: 4, y: 4 }] });
  const staleFrames = staleSnake + mouseEvent(9, 1, 1);
  const { baseUrl } = await startStub(t, {
    connectText: staleFrames,
    newGameText: staleFrames + staleFrames + NEW_GAME_FRAMES,
  });
  const log = recordingLog();

  const finalFrame = await playGame({ baseUrl, log });

  assert.equal(finalFrame.status, 'over');
  assert.ok(finalFrame.tick >= 1, `resolved on a frame of the previous game: tick ${finalFrame.tick}`);
  assert.deepEqual(log.lines, ['game over: score 0']);
});

test('runCli logs a fixed line and exits 1 when the server answers with a bad response', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startStub(t, { gameStatus: 500 });
  const log = recordingLog();

  const exitCode = await runCli({ env: { BASE_URL: baseUrl }, log });

  assert.equal(exitCode, 1);
  assert.deepEqual(log.lines, ['Could not play: bad-response']);
});

test('running node examples/play-game.js against a server finishes a game and exits 0', TEST_OPTIONS, async (t) => {
  const { baseUrl } = await startRealClockApp(t);
  const child = spawn(process.execPath, [SCRIPT_PATH], {
    env: { ...process.env, BASE_URL: baseUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  try {
    const [code] = await exited;

    assert.equal(code, 0, `exit code ${code}; stdout: ${stdout}; stderr: ${stderr}`);
    assert.match(stdout.trim(), FINAL_LINE, `stderr: ${stderr}`);
  } finally {
    const hasExited = child.exitCode !== null || child.signalCode !== null;
    child.kill();
    if (!hasExited) {
      await exited;
    }
  }
});
