import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBestScoreStore } from '../src/best-score-store.js';
import { main } from '../src/server.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const LISTEN_WAIT_MS = 8_000;
const STREAM_WAIT_LIMIT_MS = 3_000;
const SERVER_PATH = fileURLToPath(new URL('../src/server.js', import.meta.url));

// main must not start the real Unity chess engine in these tests.
const NO_ENGINE = () => ({ started: false, stop: async () => {} });
const NO_ENGINE_BIN = '/nonexistent/race-lab-chess-engine';
// Port 1 refuses connections, so main never reaches a chess engine that happens to run on this machine.
const CLOSED_ENGINE_PORT = '1';

function mainWithoutChess(options) {
  return main({ startEngine: NO_ENGINE, openMazeBestScoreStore: openMemoryStore(), ...options, env: { CHESS_ENGINE_PORT: CLOSED_ENGINE_PORT, ...options.env } });
}

function manualClock() {
  const clock = {
    intervals: [],
    cleared: [],
    setInterval(fn, ms) {
      clock.intervals.push({ fn, ms });
      return `handle-${clock.intervals.length}`;
    },
    clearInterval(handle) {
      clock.cleared.push(handle);
    },
  };
  return clock;
}

function memoryBestScoreStore(initialBestScore = 0) {
  const store = {
    openedPaths: [],
    saved: [],
    load: async () => initialBestScore,
    save: (bestScore) => store.saved.push(bestScore),
    settled: async () => {},
  };
  return store;
}

function openMemoryStore(store = memoryBestScoreStore()) {
  return (path) => {
    store.openedPaths.push(path);
    return store;
  };
}

function recordingLog() {
  const lines = [];
  const log = (line) => lines.push(line);
  log.lines = lines;
  return log;
}

test('main schedules the tick with TICK_MS from the environment and logs the interval and port', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();

  const result = await mainWithoutChess({ env: { PORT: '0', TICK_MS: '40' }, log, random: () => 0, clock, openBestScoreStore: openMemoryStore() });

  try {
    assert.equal(result.ok, true);
    assert.equal(clock.intervals.length, 1);
    assert.equal(clock.intervals[0].ms, 40);
    assert.notEqual(result.port, 0);
    assert.deepEqual(log.lines, [`race-lab listening on http://${HOST}:${result.port} (tick 40 ms)`]);
    assert.equal(result.app.server.address().port, result.port);
  } finally {
    await result.app?.close();
  }
});

test('main logs streamed frames only when TRACE_LOGS is 1', TEST_OPTIONS, async () => {
  for (const [traceLogs, expected] of [[undefined, false], ['1', true]]) {
    const log = recordingLog();
    const env = { PORT: '0', ...(traceLogs === undefined ? {} : { TRACE_LOGS: traceLogs }) };
    const result = await mainWithoutChess({ env, log, random: () => 0, clock: manualClock(), openBestScoreStore: openMemoryStore() });
    try {
      await fetch(`http://${HOST}:${result.port}/api/game`, { method: 'POST' });
      assert.equal(log.lines.some((line) => line.startsWith('stream out:')), expected, `TRACE_LOGS=${traceLogs}`);
    } finally {
      await result.app?.close();
    }
  }
});

test('main without TICK_MS schedules the tick every 500 ms', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();

  const result = await mainWithoutChess({ env: { PORT: '0' }, log, random: () => 0, clock, openBestScoreStore: openMemoryStore() });

  try {
    assert.equal(result.ok, true);
    assert.equal(clock.intervals.length, 1);
    assert.equal(clock.intervals[0].ms, 500);
    assert.deepEqual(log.lines, [`race-lab listening on http://${HOST}:${result.port} (tick 500 ms)`]);
  } finally {
    await result.app?.close();
  }
});

test('main refuses to start with an invalid TICK_MS and logs a fixed message', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();

  const result = await mainWithoutChess({ env: { PORT: '0', TICK_MS: 'fast' }, log, random: () => 0, clock, openBestScoreStore: openMemoryStore() });

  assert.deepEqual(result, { ok: false });
  assert.deepEqual(log.lines, ['Invalid TICK_MS: expected a positive whole number of milliseconds']);
  assert.equal(clock.intervals.length, 0);
});

test('main reports a port that is already in use with a fixed message', TEST_OPTIONS, async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, HOST, resolve));
  const { port } = blocker.address();
  const clock = manualClock();
  const log = recordingLog();

  try {
    const result = await mainWithoutChess({ env: { PORT: String(port) }, log, random: () => 0, clock, openBestScoreStore: openMemoryStore() });

    assert.deepEqual(result, { ok: false });
    assert.deepEqual(log.lines, [`Could not listen on port ${port}`]);
    assert.deepEqual(clock.cleared, ['handle-1']);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
  }
});

function postGameRequest(port) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: HOST, port, method: 'POST', path: '/api/game', agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.end();
  });
}

function streamText(port) {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: HOST, port, path: '/api/events', agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      const stream = { text: '', destroy: () => request.destroy() };
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        stream.text += chunk;
      });
      response.on('error', () => {});
      stream.waitFor = (needle) =>
        new Promise((resolveWait, rejectWait) => {
          const deadline = setTimeout(() => {
            response.off('data', check);
            rejectWait(new Error(`stream never carried ${needle}`));
          }, STREAM_WAIT_LIMIT_MS);
          function check() {
            if (stream.text.includes(needle)) {
              clearTimeout(deadline);
              response.off('data', check);
              resolveWait(stream.text);
            }
          }
          response.on('data', check);
          check();
        });
      resolve(stream);
    });
  });
}

test('main passes an injected poisonRandom to the game so the stream shows a poison after ticks', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();
  const poisonValues = [0, 0];
  const poisonRandom = () => poisonValues.shift();

  const result = await mainWithoutChess({ env: { PORT: '0', TICK_MS: '40' }, log, random: () => 0, poisonRandom, clock, openBestScoreStore: openMemoryStore() });
  const stream = await streamText(result.port);

  try {
    assert.equal(result.ok, true);
    await stream.waitFor('event: mouse\ndata: {"tick":0,"x":0,"y":0,"poison":null}\n\n');
    assert.equal(await postGameRequest(result.port), 200);
    clock.intervals[0].fn();
    const text = await stream.waitFor('"tick":1,"x":0,"y":0,"poison":{"x":1,"y":0}}');
    assert.equal(text.includes('"ticksLeft"'), false);
    assert.deepEqual(poisonValues, []);
  } finally {
    stream.destroy();
    await result.app?.close();
  }
});

function waitForListeningLine(child, readStderr) {
  return new Promise((resolve, reject) => {
    let output = '';
    const fail = (reason) => reject(new Error(`${reason}; stderr: ${readStderr()}`));
    const timer = setTimeout(() => fail('no listening line within the wait limit'), LISTEN_WAIT_MS);
    const settle = (settleWith) => (value) => {
      clearTimeout(timer);
      settleWith(value);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const complete = output.split('\n').find((candidate) => candidate.includes('listening'));
      if (complete !== undefined && output.includes('\n')) {
        settle(resolve)(complete);
      }
    });
    child.stdout.on('close', () => settle(fail)('stdout closed before the listening line'));
    child.on('error', () => settle(fail)('child could not be spawned'));
    child.on('exit', (code) => settle(fail)(`child exited early with code ${code}`));
  });
}

async function runServerEntry(entryPath, bestScoreFile) {
  const child = spawn(process.execPath, [entryPath], {
    env: { ...process.env, PORT: '0', TICK_MS: '40', BEST_SCORE_FILE: bestScoreFile, CHESS_ENGINE_BIN: NO_ENGINE_BIN, CHESS_ENGINE_PORT: CLOSED_ENGINE_PORT },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  try {
    return await waitForListeningLine(child, () => stderr);
  } finally {
    const exited = child.exitCode !== null || child.signalCode !== null;
    const exit = exited ? Promise.resolve() : once(child, 'exit');
    child.kill();
    await exit;
  }
}

const LISTENING_LINE = /^race-lab listening on http:\/\/127\.0\.0\.1:\d+ \(tick 40 ms\)$/;

async function temporaryBestScoreFile(t) {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-best-score-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'best-score.json');
}

test('running node src/server.js directly starts the server and logs the tick interval', TEST_OPTIONS, async (t) => {
  const line = await runServerEntry(SERVER_PATH, await temporaryBestScoreFile(t));

  assert.match(line, LISTENING_LINE);
});

test('running node src/server without the extension starts the server and logs the tick interval', TEST_OPTIONS, async (t) => {
  const line = await runServerEntry(SERVER_PATH.replace(/\.js$/, ''), await temporaryBestScoreFile(t));

  assert.match(line, LISTENING_LINE);
});

// ================================================================ B7: the best score survives a restart

test('main opens the store at BEST_SCORE_FILE and the first frame carries the loaded best score', TEST_OPTIONS, async () => {
  const store = memoryBestScoreStore(7);
  const env = { PORT: '0', BEST_SCORE_FILE: '/stores/best.json' };

  const result = await mainWithoutChess({ env, log: recordingLog(), random: () => 0, clock: manualClock(), openBestScoreStore: openMemoryStore(store) });
  const stream = await streamText(result.port);

  try {
    assert.deepEqual(store.openedPaths, ['/stores/best.json']);
    await stream.waitFor('"bestScore":7}');
    assert.deepEqual(store.saved, []);
  } finally {
    stream.destroy();
    await result.app?.close();
  }
});

test('main with a missing best score file logs the fixed line before listening and starts from 0', TEST_OPTIONS, async (t) => {
  const log = recordingLog();
  const env = { PORT: '0', BEST_SCORE_FILE: await temporaryBestScoreFile(t) };

  const result = await mainWithoutChess({ env, log, random: () => 0, clock: manualClock() });
  const stream = await streamText(result.port);

  try {
    assert.equal(result.ok, true);
    const startupLines = log.lines.filter((line) => !line.startsWith('stream out:'));
    assert.deepEqual(startupLines, [
      'Best score file not found; starting from 0',
      `race-lab listening on http://${HOST}:${result.port} (tick 500 ms)`,
    ]);
    await stream.waitFor('"bestScore":0}');
  } finally {
    stream.destroy();
    await result.app?.close();
  }
});

test('main on a BEST_SCORE_FILE saved by an earlier server starts from that best score', TEST_OPTIONS, async (t) => {
  const bestScoreFile = await temporaryBestScoreFile(t);
  const earlierStore = createBestScoreStore({ path: bestScoreFile, log: () => {} });
  earlierStore.save(4);
  await earlierStore.settled();

  const result = await mainWithoutChess({ env: { PORT: '0', BEST_SCORE_FILE: bestScoreFile }, log: recordingLog(), random: () => 0, clock: manualClock() });
  const stream = await streamText(result.port);

  try {
    await stream.waitFor('"bestScore":4}');
    assert.deepEqual(JSON.parse(await readFile(bestScoreFile, 'utf8')), { bestScore: 4 });
  } finally {
    stream.destroy();
    await result.app?.close();
  }
});

// ================================================================ the maze tab

test('main refuses to start with an invalid MAZE_TICK_MS and logs a fixed message', TEST_OPTIONS, async () => {
  const log = recordingLog();

  const result = await mainWithoutChess({ env: { PORT: '0', MAZE_TICK_MS: '50' }, log, random: () => 0, clock: manualClock(), openBestScoreStore: openMemoryStore() });

  assert.deepEqual(result, { ok: false });
  assert.deepEqual(log.lines, ['Invalid MAZE_TICK_MS: expected a whole number of milliseconds from 100 to 60000']);
});

test('main serves the maze game with MAZE_TICK_MS and the best score of its own store at MAZE_BEST_SCORE_FILE', TEST_OPTIONS, async () => {
  const mazeStore = memoryBestScoreStore(90);
  const env = { PORT: '0', MAZE_TICK_MS: '250', MAZE_BEST_SCORE_FILE: '/stores/maze.json' };

  const result = await mainWithoutChess({ env, log: recordingLog(), random: () => 0, clock: manualClock(), openBestScoreStore: openMemoryStore(), openMazeBestScoreStore: openMemoryStore(mazeStore) });

  try {
    assert.deepEqual(mazeStore.openedPaths, ['/stores/maze.json']);
    const state = await (await fetch(`http://${HOST}:${result.port}/api/maze/state`)).json();
    assert.deepEqual([state.status, state.bestScore], ['ready', 90]);
    const layout = await (await fetch(`http://${HOST}:${result.port}/api/maze/layout`)).json();
    assert.equal(layout.tickMs, 250);
  } finally {
    await result.app?.close();
  }
});
