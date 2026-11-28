import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { main } from '../src/server.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const LISTEN_WAIT_MS = 8_000;
const SERVER_PATH = fileURLToPath(new URL('../src/server.js', import.meta.url));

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

function recordingLog() {
  const lines = [];
  const log = (line) => lines.push(line);
  log.lines = lines;
  return log;
}

test('main schedules the tick with TICK_MS from the environment and logs the interval and port', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();

  const result = await main({ env: { PORT: '0', TICK_MS: '40' }, log, random: () => 0, clock });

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

test('main without TICK_MS schedules the tick every 500 ms', TEST_OPTIONS, async () => {
  const clock = manualClock();
  const log = recordingLog();

  const result = await main({ env: { PORT: '0' }, log, random: () => 0, clock });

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

  const result = await main({ env: { PORT: '0', TICK_MS: 'fast' }, log, random: () => 0, clock });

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
    const result = await main({ env: { PORT: String(port) }, log, random: () => 0, clock });

    assert.deepEqual(result, { ok: false });
    assert.deepEqual(log.lines, [`Could not listen on port ${port}`]);
    assert.deepEqual(clock.cleared, ['handle-1']);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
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

async function runServerEntry(entryPath) {
  const child = spawn(process.execPath, [entryPath], {
    env: { ...process.env, PORT: '0', TICK_MS: '40' },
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

test('running node src/server.js directly starts the server and logs the tick interval', TEST_OPTIONS, async () => {
  const line = await runServerEntry(SERVER_PATH);

  assert.match(line, LISTENING_LINE);
});

test('running node src/server without the extension starts the server and logs the tick interval', TEST_OPTIONS, async () => {
  const line = await runServerEntry(SERVER_PATH.replace(/\.js$/, ''));

  assert.match(line, LISTENING_LINE);
});
