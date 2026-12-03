import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildChessQuestion, MOVE_QUESTION_NAME } from '../agent/chess-decision-state.js';
import { chessFrame, legalMove } from './chess-fixtures.js';

test('the question offers exactly the legal moves, keyed by UCI', () => {
  const { question } = buildChessQuestion(chessFrame(), 'white');

  assert.equal(question.name, MOVE_QUESTION_NAME);
  assert.deepEqual(Object.keys(question.criteria), ['e2e4', 'g1f3']);
  assert.equal(question.criteria.g1f3, 'Play Nf3 (g1f3): the white knight moves from g1 to f3. On f3 no black piece attacks it.');
  assert.match(question.instructions, /^You play the white pieces in a game of chess and your goal is to win it by checkmating/);
});

test('the instructions state the rules of chess and ask for strong moves that aim to win', () => {
  const { instructions } = buildChessQuestion(chessFrame(), 'black').question;

  assert.match(instructions, /^You play the black pieces/);
  for (const rule of [/Rules \(FIDE Laws of Chess\)/, /en passant/, /must be promoted, in the same move, to a queen, rook, bishop or knight of its own colour/, /Castling moves the king two squares/, /No move may leave or put the own king in check/, /stalemated, and the game is a draw/, /fifth time/, /75 moves/, /claim a draw/, /no legal move at all \(no king move, no capture of the checking piece and no block\)/, /unless the last of those moves is checkmate/, /it captures only one square diagonally forward, never straight ahead/, /of its own colour/, /the same castling and en passant captures are possible/]) {
    assert.match(instructions, rule);
  }
  for (const advice of [/Play the strongest move you can find, with the aim of winning the game/, /not to stalemate the opponent/, /do not repeat positions/]) {
    assert.match(instructions, advice);
  }
});

test('the instructions require Jev to keep its pieces safe from capture', () => {
  const { instructions } = buildChessQuestion(chessFrame(), 'white').question;

  assert.match(instructions, /Protect your pieces as much as you can; this is a requirement\./);
  assert.match(instructions, /Never move a piece to a square where the opponent can capture it for free/);
  assert.match(instructions, /When one of your pieces is attacked, save it/);
  assert.match(instructions, /Do not give check with a piece that the enemy king or another enemy piece can simply capture/);
  assert.ok(instructions.indexOf('Protect your pieces') < instructions.indexOf('Play the strongest move'));
});

test('the instructions forbid a check that can cost the position', () => {
  const { instructions } = buildChessQuestion(chessFrame(), 'black').question;

  assert.match(instructions, /Do not give check if it can cost you your position\./);
  assert.match(instructions, /A check is good only when it leads to checkmate, wins material or clearly improves your position\./);
  assert.match(instructions, /capturing the checking piece, moving the king or blocking the check/);
  assert.ok(instructions.indexOf('Protect your pieces') < instructions.indexOf('Do not give check if'));
  assert.ok(instructions.indexOf('Do not give check if') < instructions.indexOf('Play the strongest move'));
});

test('the instructions require a defended checking piece and trades that are even or better', () => {
  const { instructions } = buildChessQuestion(chessFrame(), 'white').question;

  assert.match(instructions, /Give check only with a piece that is defended by another of your pieces/);
  assert.match(instructions, /never give check with an undefended piece/);
  assert.match(instructions, /Grade the pieces: pawn 1, knight 3, bishop 3, rook 5, queen 9; the king cannot be traded\./);
  assert.match(instructions, /Play the move only when the sum you win is equal to or greater than the sum you lose\./);
  assert.ok(instructions.indexOf('Do not give check if') < instructions.indexOf('Give check only with a piece'));
  assert.ok(instructions.indexOf('Give check only with a piece') < instructions.indexOf('Play the strongest move'));
});

test('the instructions give the chess principles for every part of the game', () => {
  const { instructions } = buildChessQuestion(chessFrame(), 'white').question;

  for (const section of ['Basics of every move:', 'Opening:', 'Trades and material:', 'Middlegame:', 'Endgame:', 'Fighting spirit:']) {
    assert.ok(instructions.includes(section), section);
  }
  for (const principle of [
    /first for the opponent and then for yourself/,
    /defend first, then attack/,
    /the first move that comes to mind is rarely the strongest/,
    /Castle early, usually by move 8 to 10/,
    /Do not take poisoned pawns while you are behind in development/,
    /pawn 1, knight 3, bishop 3, rook 5, queen 9/,
    /count the attackers and the defenders of the square/,
    /trade pieces but not pawns/,
    /A knight on the edge of the board is weak/,
    /Do not move the pawns in front of your castled king/,
    /Put a rook behind a passed pawn, whether the pawn is yours or the opponent's/,
    /the opposition and the rule of the square/,
  ]) {
    assert.match(instructions, principle);
  }
  assert.ok(instructions.indexOf('Play the strongest move') < instructions.indexOf('Basics of every move:'));
});

test('a move says which enemy pieces attack its square afterwards and which own pieces defend it', () => {
  const frame = chessFrame({
    legalMoves: [
      legalMove('f3e5', 'Ne5', { piece: 'knight', attackedBy: [{ piece: 'rook', square: 'e8' }], defendedBy: [{ piece: 'rook', square: 'e1' }] }),
      legalMove('f3g5', 'Ng5', { piece: 'knight', attackedBy: [{ piece: 'pawn', square: 'h6' }, { piece: 'pawn', square: 'f6' }, { piece: 'queen', square: 'd8' }] }),
      legalMove('e1f1', 'Kf1', { piece: 'king' }),
    ],
  });

  const { criteria } = buildChessQuestion(frame, 'white').question;

  assert.equal(
    criteria.f3e5,
    'Play Ne5 (f3e5): the white knight moves from f3 to e5. On e5 it is attacked by the black rook on e8, and it is defended by the white rook on e1.',
  );
  assert.equal(
    criteria.f3g5,
    'Play Ng5 (f3g5): the white knight moves from f3 to g5. On g5 it is attacked by the black pawn on h6, the black pawn on f6 and the black queen on d8, and no white piece defends it.',
  );
  assert.equal(criteria.e1f1, 'Play Kf1 (e1f1): the white king moves from e1 to f1.');
});

test('the state lists the undefended pieces the opponent attacks and the instructions explain the facts', () => {
  const { state, question } = buildChessQuestion(chessFrame({ undefendedPieces: [{ piece: 'knight', square: 'c4' }] }), 'white');

  assert.deepEqual(state.undefendedPieces, ['knight on c4']);
  assert.match(question.instructions, /undefendedPieces: your pieces that the opponent attacks now and that none of your pieces defends/);
  assert.match(question.instructions, /Each move says which enemy pieces attack the square of the moved piece after the move/);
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

  assert.equal(criteria.d4e3, 'Play dxe3 (d4e3): the black pawn moves from d4 to e3. It captures the white pawn. On e3 no white piece attacks it.');
  assert.equal(criteria.e8g8, 'Play O-O (e8g8): the black king moves from e8 to g8. This castles kingside.');
  assert.equal(
    criteria.a2a1q,
    'Play a1=Q+ (a2a1q): the black pawn moves from a2 to a1. The pawn is promoted to a queen. It gives check to the white king. On a1 no white piece attacks it.',
  );
  assert.equal(
    criteria.h4f2,
    'Play Qxf2# (h4f2): the black queen moves from h4 to f2. It captures the white bishop. It checkmates the white king and wins the game. On f2 no white piece attacks it.',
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

test('a move back to an earlier position says how often it was on the board and what that means', () => {
  const frame = chessFrame({
    repetitionCount: 2,
    legalMoves: [
      legalMove('g1f3', 'Nf3', { piece: 'knight', repetitions: 1 }),
      legalMove('b1c3', 'Nc3', { piece: 'knight', repetitions: 2 }),
      legalMove('h1g1', 'Rg1', { piece: 'rook', repetitions: 4 }),
      legalMove('e2e4', 'e4'),
    ],
  });

  const { state, question } = buildChessQuestion(frame, 'white');

  assert.equal(state.repetitionCount, 2);
  assert.equal(
    question.criteria.g1f3,
    'Play Nf3 (g1f3): the white knight moves from g1 to f3. On f3 no black piece attacks it. It repeats an earlier position: that position has been on the board once, and this move makes it 2 times.',
  );
  assert.match(question.criteria.b1c3, /makes it 3 times\. The opponent may then claim a draw by threefold repetition\.$/);
  assert.match(question.criteria.h1g1, /makes it 5 times\. That ends the game at once in a draw by fivefold repetition\.$/);
  assert.equal(question.criteria.e2e4, 'Play e4 (e2e4): the white pawn moves from e2 to e4. On e4 no black piece attacks it.');
  assert.match(question.instructions, /do not repeat positions unless a draw is the best result you can get/);
});

test('before the first move the last move is null and the move list is empty', () => {
  const { state } = buildChessQuestion(chessFrame(), 'white');
  assert.equal(state.lastMove, null);
  assert.equal(state.moves, '');
});
