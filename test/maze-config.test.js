import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readMazeConfig } from '../src/maze/maze-config.js';

test('readMazeConfig defaults to a 200 ms tick, the committed board and the .race-lab best score file', () => {
  const { ok, config } = readMazeConfig({});
  assert.equal(ok, true);
  assert.equal(config.tickMs, 200);
  assert.match(config.boardDirectory, /maze-unity\/Builds\/WebGL\/$/);
  assert.match(config.bestScoreFile, /\.race-lab\/maze-best-score\.json$/);
  assert.equal(readMazeConfig({ MAZE_TICK_MS: '' }).config.tickMs, 200);
});

test('readMazeConfig reads MAZE_TICK_MS, MAZE_BOARD_DIR and MAZE_BEST_SCORE_FILE', () => {
  const env = { MAZE_TICK_MS: '150', MAZE_BOARD_DIR: '/boards/maze/', MAZE_BEST_SCORE_FILE: '/scores/maze.json' };
  assert.deepEqual(readMazeConfig(env), { ok: true, config: { tickMs: 150, boardDirectory: '/boards/maze/', bestScoreFile: '/scores/maze.json' } });
  assert.equal(readMazeConfig({ MAZE_TICK_MS: '100' }).config.tickMs, 100);
  assert.equal(readMazeConfig({ MAZE_TICK_MS: '60000' }).config.tickMs, 60000);
});

test('readMazeConfig refuses a MAZE_TICK_MS that is not a whole number from 100 to 60000', () => {
  for (const value of ['99', '60001', 'fast', '0', '-200', '1.5', '0200']) {
    assert.deepEqual(readMazeConfig({ MAZE_TICK_MS: value }), { ok: false, reason: 'invalid-maze-tick-ms' }, value);
  }
});
