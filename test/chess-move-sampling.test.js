import { test } from 'node:test';
import assert from 'node:assert/strict';

import { drawMove, MIN_SHARE_OF_BEST } from '../agent/chess-move-sampling.js';

const MOVES = ['e2e4', 'd2d4', 'g1f3', 'h2h4'];
const ANSWER = { choice: 'e2e4', probabilities: { e2e4: 0.5, d2d4: 0.3, g1f3: 0.15, h2h4: 0.04 } };

test('a move is drawn in proportion to the probability Jev gave it', () => {
  // Candidates e2e4, d2d4 and g1f3 share a total of 0.95.
  assert.equal(drawMove(ANSWER, MOVES, () => 0), 'e2e4');
  assert.equal(drawMove(ANSWER, MOVES, () => 0.5 / 0.95), 'd2d4');
  assert.equal(drawMove(ANSWER, MOVES, () => 0.85 / 0.95), 'g1f3');
  assert.equal(drawMove(ANSWER, MOVES, () => 0.999999), 'g1f3');
});

test('a move below a tenth of the best move is never drawn', () => {
  assert.equal(MIN_SHARE_OF_BEST, 0.1);
  const drawn = new Set([0, 0.2, 0.4, 0.6, 0.8, 0.99].map((point) => drawMove(ANSWER, MOVES, () => point)));
  assert.equal(drawn.has('h2h4'), false);
  assert.equal(drawMove({ choice: 'e2e4', probabilities: { e2e4: 0.5, h2h4: 0.05 } }, MOVES, () => 0.99), 'h2h4');
});

test('only the given moves can be drawn', () => {
  assert.equal(drawMove({ choice: 'e2e4', probabilities: { e2e4: 0.1, e7e5: 0.9 } }, MOVES, () => 0.99), 'e2e4');
});

test("without usable probabilities Jev's own choice is played", () => {
  for (const probabilities of [null, undefined, {}, { e2e4: 0, d2d4: 0 }, { e7e5: 1 }]) {
    assert.equal(drawMove({ choice: 'g1f3', probabilities }, MOVES, () => 0.5), 'g1f3');
  }
});
