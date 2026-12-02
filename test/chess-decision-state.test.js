import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildChessQuestion, MOVE_QUESTION_NAME } from '../agent/chess-decision-state.js';
import { chessFrame, legalMove } from './chess-fixtures.js';

test('the question offers exactly the legal moves, keyed by UCI', () => {
  const { question } = buildChessQuestion(chessFrame(), 'white');

  assert.equal(question.name, MOVE_QUESTION_NAME);
  assert.deepEqual(Object.keys(question.criteria), ['e2e4', 'g1f3']);
  assert.equal(question.criteria.g1f3, 'Play Nf3 (g1f3): the white knight moves from g1 to f3.');
  assert.match(question.instructions, /^You play the white pieces in a game of chess under the standard FIDE Laws of Chess\./);
});

test('a move description names its capture, castling, promotion and check or mate', () => {
  const frame = chessFrame({
    turn: 'black',
    legalMoves: [
      legalMove('d4e3', 'dxe3', { capture: 'pawn' }),
      legalMove('e8g8', 'O-O', { piece: 'king', castle: 'kingside' }),
      legalMove('a2a1q', 'a1=Q+', { promotion: 'queen', check: true }),
      legalMove('h4f2', 'Qxf2#', { piece: 'queen', capture: 'bishop', check: true, mate: true }),
    ],
  });

  const { criteria } = buildChessQuestion(frame, 'black').question;

  assert.equal(criteria.d4e3, 'Play dxe3 (d4e3): the black pawn moves from d4 to e3. It captures the white pawn.');
  assert.equal(criteria.e8g8, 'Play O-O (e8g8): the black king moves from e8 to g8. This castles kingside.');
  assert.equal(
    criteria.a2a1q,
    'Play a1=Q+ (a2a1q): the black pawn moves from a2 to a1. The pawn is promoted to a queen. It gives check to the white king.',
  );
  assert.equal(
    criteria.h4f2,
    'Play Qxf2# (h4f2): the black queen moves from h4 to f2. It captures the white bishop. It checkmates the white king and wins the game.',
  );
});

test('the state shows the board with coordinates, the numbered moves and the side to play', () => {
  const frame = chessFrame({ turn: 'black', moveNumber: 2, history: ['e4', 'e5', 'Nf3'], inCheck: true });

  const { state } = buildChessQuestion(frame, 'black');

  assert.equal(state.you, 'black');
  assert.equal(state.opponent, 'white');
  assert.equal(state.moves, '1. e4 e5 2. Nf3');
  assert.equal(state.lastMove, 'Nf3');
  assert.equal(state.inCheck, true);
  assert.equal(state.board[0], '8 r n b q k b n r');
  assert.equal(state.board[8], '  a b c d e f g h');
  assert.deepEqual(state.legalMoves, ['e4', 'Nf3']);
});

test('before the first move the last move is null and the move list is empty', () => {
  const { state } = buildChessQuestion(chessFrame(), 'white');
  assert.equal(state.lastMove, null);
  assert.equal(state.moves, '');
});
