export const MOVE_QUESTION_NAME = 'move';

const FILES = 'a b c d e f g h';

function opponentOf(color) {
  return color === 'white' ? 'black' : 'white';
}

function numberedHistory(history) {
  const moves = [];
  for (let index = 0; index < history.length; index += 2) {
    const black = history[index + 1] === undefined ? '' : ` ${history[index + 1]}`;
    moves.push(`${index / 2 + 1}. ${history[index]}${black}`);
  }
  return moves.join(' ');
}

// Rank 8 first, as a player with the white pieces at the bottom sees the board.
function drawBoard(rows) {
  return [...rows.map((row, index) => `${8 - index} ${row.split('').join(' ')}`), `  ${FILES}`];
}

function article(word) {
  return /^[aeiou]/.test(word) ? 'an' : 'a';
}

function timesText(count) {
  return count === 1 ? 'once' : `${count} times`;
}

// The fifth appearance ends the game in a draw at once; from the third the player to move may claim one.
function describeRepetition(earlier) {
  const next = earlier + 1;
  const parts = [`It repeats an earlier position: that position has been on the board ${timesText(earlier)}, and this move makes it ${timesText(next)}.`];
  if (next >= 5) parts.push('That ends the game at once in a draw by fivefold repetition.');
  else if (next >= 3) parts.push('The opponent may then claim a draw by threefold repetition.');
  return parts.join(' ');
}

function describeMove(move, color) {
  const enemy = opponentOf(color);
  const parts = [`Play ${move.san} (${move.uci}): the ${color} ${move.piece} moves from ${move.from} to ${move.to}.`];
  if (move.castle !== null) parts.push(`This castles ${move.castle}.`);
  if (move.capture !== null) parts.push(`It captures the ${enemy} ${move.capture}.`);
  if (move.promotion !== null) parts.push(`The pawn is promoted to ${article(move.promotion)} ${move.promotion}.`);
  if (move.mate) parts.push(`It checkmates the ${enemy} king and wins the game.`);
  else if (move.check) parts.push(`It gives check to the ${enemy} king.`);
  if (move.repetitions > 0) parts.push(describeRepetition(move.repetitions));
  return parts.join(' ');
}

function instructionsFor(color) {
  return (
    `You play the ${color} pieces in a game of chess under the standard FIDE Laws of Chess. Choose your ` +
    'next move. Every criterion is one legal move in this position, keyed by its UCI notation; choose ' +
    'exactly one of them. The objective is to checkmate the opponent\'s king; a move described as ' +
    'checkmate wins at once. The state gives the board (rank 8 at the top, file a on the left, ' +
    'uppercase letters are white pieces, lowercase letters are black pieces, a dot is an empty square; ' +
    'K king, Q queen, R rook, B bishop, N knight, P pawn), the FEN, the moves so far in standard ' +
    'algebraic notation and whether your king is in check. Keep your pieces safe, capture undefended ' +
    'enemy pieces, and do not give away material without a reason. A move described as repeating an earlier ' +
    'position leads towards a draw by repetition, and the fifth appearance of a position ends the game in a ' +
    'draw; do not repeat positions unless a draw is the best result you can get, and prefer a move that makes ' +
    'progress.'
  );
}

export function buildChessQuestion(frame, color) {
  const state = {
    you: color,
    opponent: opponentOf(color),
    moveNumber: frame.moveNumber,
    fen: frame.fen,
    board: drawBoard(frame.board),
    inCheck: frame.inCheck,
    repetitionCount: frame.repetitionCount,
    lastMove: frame.history.length === 0 ? null : frame.history[frame.history.length - 1],
    moves: numberedHistory(frame.history),
    legalMoves: frame.legalMoves.map((move) => move.san),
  };
  const criteria = Object.fromEntries(frame.legalMoves.map((move) => [move.uci, describeMove(move, color)]));
  return { state, question: { name: MOVE_QUESTION_NAME, instructions: instructionsFor(color), criteria } };
}
