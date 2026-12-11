import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readConfig } from '../src/config.js';

test('TICK_MS sets the tick interval and its absence gives 500 ms', () => {
  const cases = [
    { env: {}, tickMs: 500 },
    { env: { TICK_MS: '' }, tickMs: 500 },
    { env: { TICK_MS: '40' }, tickMs: 40 },
    { env: { TICK_MS: '1' }, tickMs: 1 },
    { env: { TICK_MS: '2500' }, tickMs: 2500 },
  ];
  for (const { env, tickMs } of cases) {
    const result = readConfig(env);
    assert.equal(result.ok, true, JSON.stringify(env));
    assert.equal(result.config.tickMs, tickMs, JSON.stringify(env));
  }
});

test('an invalid TICK_MS is rejected as invalid-tick-ms', () => {
  const invalid = ['0', '-5', '1.5', 'abc', '12ms', ' 40', '40 ', '007', '1e3', '0x10'];
  for (const TICK_MS of invalid) {
    assert.deepEqual(readConfig({ TICK_MS }), { ok: false, reason: 'invalid-tick-ms' }, TICK_MS);
  }
});

test('PORT defaults to 3000, accepts 0 and rejects invalid values', () => {
  assert.equal(readConfig({}).config.port, 3000);
  assert.equal(readConfig({ PORT: '' }).config.port, 3000);
  assert.equal(readConfig({ PORT: '0' }).config.port, 0);
  assert.equal(readConfig({ PORT: '8080' }).config.port, 8080);
  assert.equal(readConfig({ PORT: '65535' }).config.port, 65535);
  const invalid = ['65536', '-1', '80.5', 'http', '8o80', ' 80'];
  for (const PORT of invalid) {
    assert.deepEqual(readConfig({ PORT }), { ok: false, reason: 'invalid-port' }, PORT);
  }
});

test('BEST_SCORE_FILE defaults to .race-lab/best-score.json under the repository root', () => {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const expected = join(repositoryRoot, '.race-lab', 'best-score.json');

  assert.equal(readConfig({}).config.bestScoreFile, expected);
  assert.equal(readConfig({ BEST_SCORE_FILE: '' }).config.bestScoreFile, expected);
});

test('SNAKE_BOARD_DIR defaults to the 3D board build under snake-unity and can be overridden', () => {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const expected = join(repositoryRoot, 'snake-unity', 'Builds', 'WebGL') + sep;

  assert.equal(readConfig({}).config.snakeBoardDirectory, expected);
  assert.equal(readConfig({ SNAKE_BOARD_DIR: '' }).config.snakeBoardDirectory, expected);
  assert.equal(readConfig({ SNAKE_BOARD_DIR: '/srv/board/' }).config.snakeBoardDirectory, '/srv/board/');
});

test('BEST_SCORE_FILE overrides the best score file location', () => {
  assert.equal(readConfig({ BEST_SCORE_FILE: '/var/lib/race-lab/best.json' }).config.bestScoreFile, '/var/lib/race-lab/best.json');
});

test('readConfig listens on this machine only unless HOST names another address', () => {
  assert.equal(readConfig({}).config.host, '127.0.0.1');
  assert.equal(readConfig({ HOST: '' }).config.host, '127.0.0.1');
  assert.equal(readConfig({ HOST: '0.0.0.0' }).config.host, '0.0.0.0');
});
