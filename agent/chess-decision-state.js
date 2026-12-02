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

// The rules of chess as the engine applies them, so that Jev reasons with the same rules.
const RULES =
  'Rules (FIDE Laws of Chess): White moves first and the players then move in turn. ' +
  'The king moves one square in any direction. The queen moves any number of squares along a rank, a ' +
  'file or a diagonal; the rook along a rank or a file; the bishop along a diagonal. None of these may ' +
  'jump over a piece. The knight moves in an L shape, two squares one way and one square to the side, and ' +
  'may jump over pieces. A pawn moves one square forward, or two from its starting rank when both squares ' +
  'are empty, and captures one square diagonally forward. A pawn that has just moved two squares can be ' +
  'captured en passant by an enemy pawn beside it, on the very next move only, as if it had moved one ' +
  'square. A pawn that reaches the last rank is promoted to a queen, rook, bishop or knight. Castling moves ' +
  'the king two squares towards a rook and that rook to the square the king crossed; it needs a king and ' +
  'rook that have never moved, empty squares between them, and a king that is not in check and does not ' +
  'cross or land on an attacked square. A piece captures by moving to the square of an enemy piece. ' +
  'No move may leave or put the own king in check. A king in check with no legal move is checkmated and ' +
  'loses. A player with no legal move whose king is not in check is stalemated, and the game is a draw. ' +
  'The game is also drawn when neither side can ever checkmate (for example king against king, or king ' +
  'and one bishop or knight against king), when the same position appears for the fifth time, or after ' +
  '75 moves by each side without a capture or a pawn move; from the third appearance of a position or ' +
  'after 50 such moves the player to move may claim a draw.';

// Losing pieces for nothing was Jev's most common mistake, so keeping them safe is a requirement of its own.
const PROTECT_PIECES =
  'Protect your pieces as much as you can; this is a requirement. Never move a piece to a square where ' +
  'the opponent can capture it for free, and never leave a piece standing where it can be taken without ' +
  'you winning back at least as much. Before every move, check for each of your pieces, the moved one ' +
  'and the ones left behind, which enemy pieces could capture it next and whether it is defended: a ' +
  'piece attacked by a cheaper enemy piece, or attacked more often than it is defended, is in danger. ' +
  'When one of your pieces is attacked, save it: move it to a safe square, defend it, block the attack ' +
  'or capture the attacker. Do not give check with a piece that the enemy king or another enemy piece ' +
  'can simply capture. Give up material only for checkmate or for a clear larger gain.';

// What a strong move looks like, so that Jev plays to win and not only legally.
const QUALITY =
  'Play the strongest move you can find, with the aim of winning the game. Before choosing, look for ' +
  'every check, capture and threat, for you and for the opponent. Play a move described as checkmate ' +
  'whenever there is one. Win material when you safely can and never leave a piece where it can be ' +
  'captured for free; count material as pawn 1, knight 3, bishop 3, rook 5, queen 9, and only trade ' +
  'when the trade is equal or better for you. In the opening, control the centre, develop the knights ' +
  'and bishops, castle early and do not move the same piece many times or bring the queen out early. ' +
  'Keep your king safe and attack the enemy king when it is exposed. When you are ahead in material, ' +
  'trade pieces, push passed pawns towards promotion and drive the enemy king to the edge to checkmate ' +
  'it; take care not to stalemate the opponent, because that is only a draw. When you are behind, ' +
  'create threats and look for tactics. A move described as repeating an earlier position leads towards ' +
  'a draw by repetition, and the fifth appearance of a position ends the game in a draw; do not repeat ' +
  'positions unless a draw is the best result you can get, and prefer a move that makes progress.';

function instructionsFor(color) {
  return (
    `You play the ${color} pieces in a game of chess and your goal is to win it by checkmating the ` +
    "opponent's king. Choose your next move. Every criterion is one legal move in this position, keyed by " +
    'its UCI notation; choose exactly one of them. The state gives the board (rank 8 at the top, file a on ' +
    'the left, uppercase letters are white pieces, lowercase letters are black pieces, a dot is an empty ' +
    'square; K king, Q queen, R rook, B bishop, N knight, P pawn), the FEN, the moves so far in standard ' +
    'algebraic notation, whether your king is in check and how often the current position has been on the ' +
    `board. ${RULES} ${PROTECT_PIECES} ${QUALITY}`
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
