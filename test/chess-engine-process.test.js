import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { startChessEngine } from '../src/chess/chess-engine-process.js';

function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kills = [];
  child.kill = (signal) => child.kills.push(signal);
  child.stdin.on('finish', () => setImmediate(() => child.emit('exit', 0)));
  return child;
}

test('a missing engine build is logged and nothing is started', async () => {
  const lines = [];
  const engine = startChessEngine({ bin: '/missing', port: 3100, log: (line) => lines.push(line), exists: () => false });

  assert.equal(engine.started, false);
  assert.deepEqual(lines, ['Chess engine not found at /missing; run npm run chess:build']);
  await engine.stop();
});

test('the engine runs headless on the given port and stops when its input closes', async () => {
  const child = fakeChild();
  const spawned = [];
  const lines = [];
  const engine = startChessEngine({
    bin: '/engine',
    port: 3101,
    log: (line) => lines.push(line),
    exists: () => true,
    spawn: (bin, args, options) => {
      spawned.push({ bin, args, stdio: options.stdio });
      return child;
    },
  });
  child.stdout.write('Unity noise\nchess engine listening on http://127.0.0.1:3101\n');
  await new Promise((resolve) => setImmediate(resolve));

  await engine.stop();

  assert.equal(engine.started, true);
  assert.deepEqual(spawned, [
    {
      bin: '/engine',
      args: ['-batchmode', '-nographics', '-logFile', '-', '-chess-port', '3101', '-quit-on-stdin-eof'],
      stdio: ['pipe', 'pipe', 'ignore'],
    },
  ]);
  assert.deepEqual(lines, ['chess engine listening on http://127.0.0.1:3101']);
  assert.deepEqual(child.kills, []);
});

test('an engine that cannot start is logged', async () => {
  const child = fakeChild();
  const lines = [];
  const engine = startChessEngine({ bin: '/engine', port: 3101, log: (line) => lines.push(line), exists: () => true, spawn: () => child });

  child.emit('error', Object.assign(new Error('nope'), { code: 'EACCES' }));
  await engine.stop();

  assert.deepEqual(lines, ['Chess engine failed to start: EACCES']);
});
