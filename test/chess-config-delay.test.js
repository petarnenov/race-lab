import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readChessPlayerConfig } from '../agent/chess-player-config.js';

test("the agent draws among Jev's best moves unless CHESS_JEV_SAMPLING is 0", () => {
  assert.equal(readChessPlayerConfig({}).config.jevSampling, true);
  assert.equal(readChessPlayerConfig({ CHESS_JEV_SAMPLING: '1' }).config.jevSampling, true);
  assert.equal(readChessPlayerConfig({ CHESS_JEV_SAMPLING: '0' }).config.jevSampling, false);
  for (const value of ['yes', 'false', '2', ' 0']) {
    assert.deepEqual(readChessPlayerConfig({ CHESS_JEV_SAMPLING: value }), { ok: false, reason: 'invalid-chess-jev-sampling' });
  }
});

test('the chess move delay is 1000 ms unless CHESS_MOVE_DELAY_MS says otherwise, and 0 turns it off', () => {
  assert.equal(readChessPlayerConfig({ CHESS_MOVE_DELAY_MS: '2500' }).config.moveDelayMs, 2500);
  assert.equal(readChessPlayerConfig({ CHESS_MOVE_DELAY_MS: '0' }).config.moveDelayMs, 0);
  for (const value of ['-1', '1.5', 'fast', '60001', '007']) {
    assert.deepEqual(readChessPlayerConfig({ CHESS_MOVE_DELAY_MS: value }), { ok: false, reason: 'invalid-chess-move-delay-ms' });
  }
});
