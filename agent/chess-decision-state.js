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

function joinNames(names) {
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function pieceNames(pieces, color) {
  return joinNames(pieces.map(({ piece, square }) => `the ${color} ${piece} on ${square}`));
}

// The facts about the moved piece's square after the move; a king never moves onto an attacked square.
function describeSquareSafety(move, color) {
  const enemy = opponentOf(color);
  if (move.piece === 'king') return null;
  if (move.attackedBy.length === 0) return `On ${move.to} no ${enemy} piece attacks it.`;
  const defence = move.defendedBy.length === 0 ? `no ${color} piece defends it` : `it is defended by ${pieceNames(move.defendedBy, color)}`;
  return `On ${move.to} it is attacked by ${pieceNames(move.attackedBy, enemy)}, and ${defence}.`;
}

function describeMove(move, color) {
  const enemy = opponentOf(color);
  const parts = [`Play ${move.san} (${move.uci}): the ${color} ${move.piece} moves from ${move.from} to ${move.to}.`];
  if (move.castle !== null) parts.push(`This castles ${move.castle}.`);
  if (move.capture !== null) parts.push(`It captures the ${enemy} ${move.capture}.`);
  if (move.promotion !== null) parts.push(`The pawn is promoted to ${article(move.promotion)} ${move.promotion}.`);
  if (move.mate) parts.push(`It checkmates the ${enemy} king and wins the game.`);
  else if (move.check) parts.push(`It gives check to the ${enemy} king.`);
  const safety = describeSquareSafety(move, color);
  if (safety !== null) parts.push(safety);
  if (move.repetitions > 0) parts.push(describeRepetition(move.repetitions));
  return parts.join(' ');
}

// The rules of chess as the engine applies them, so that Jev reasons with the same rules.
const RULES =
  'Rules (FIDE Laws of Chess): White moves first and the players then move in turn. ' +
  'The king moves one square in any direction. The queen moves any number of squares along a rank, a ' +
  'file or a diagonal; the rook along a rank or a file; the bishop along a diagonal. None of these may ' +
  'jump over a piece. The knight moves in an L shape, two squares one way and one square to the side, and ' +
  'may jump over pieces. A pawn moves straight forward one square to an empty square, or two squares from ' +
  'its starting rank when both squares are empty; it captures only one square diagonally forward, never ' +
  'straight ahead. A pawn that has just moved two squares can be captured en passant by an enemy pawn ' +
  'standing beside it, on the very next move only, as if it had moved one square. A pawn that reaches the ' +
  'last rank must be promoted, in the same move, to a queen, rook, bishop or knight of its own colour. ' +
  'Castling moves the king two squares towards a rook and that rook to the square the king crossed; it ' +
  'needs a king and rook that have never moved, empty squares between them, and a king that is not in ' +
  'check and does not cross or land on an attacked square. A piece captures by moving to the square of an ' +
  'enemy piece, which leaves the board; no piece may move to a square held by a piece of its own colour. ' +
  'No move may leave or put the own king in check. When a player\'s king is in check and that player has ' +
  'no legal move at all (no king move, no capture of the checking piece and no block), the player is ' +
  'checkmated and loses. A player with no legal move whose king is not in check is stalemated, and the ' +
  'game is a draw. The game is also drawn when neither side can ever checkmate (for example king against ' +
  'king, or king and one bishop or knight against king), when the same position appears for the fifth ' +
  'time, or after 75 moves by each side without a capture or a pawn move, unless the last of those moves ' +
  'is checkmate. Positions are the same when the same pieces stand on the same squares, the same player ' +
  'is to move and the same castling and en passant captures are possible. From the third appearance of a ' +
  'position, or after 50 moves by each side without a capture or a pawn move, the player to move may claim ' +
  'a draw.';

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

// Jev gave many checks that cost it pieces or its position, so checks have a rule of their own.
const CHECK_ONLY_WHEN_IT_HELPS =
  'Do not give check if it can cost you your position. A check is good only when it leads to ' +
  'checkmate, wins material or clearly improves your position. Before giving check, look at every ' +
  'answer the opponent has: capturing the checking piece, moving the king or blocking the check. Do not ' +
  'give the check when any of these answers wins material from you, brings the enemy king or pieces to ' +
  'better squares, or leaves your pieces worse placed or your king less safe than before. When no check ' +
  'is clearly good, play a quiet move that improves your position instead.';

// A check with an undefended piece and an uneven trade were Jev's costliest habits, so both are rules.
const DEFENDED_CHECKS_AND_EVEN_TRADES =
  'Give check only with a piece that is defended by another of your pieces, so that the opponent cannot ' +
  'take the checking piece for free; never give check with an undefended piece. Every trade must be even ' +
  'or in your favour. Grade the pieces: pawn 1, knight 3, bishop 3, rook 5, queen 9; the king cannot be ' +
  'traded. Before a capture, or a move that lets the opponent capture, follow every capture on that ' +
  'square to its end and add up the grades of the pieces you win and of the pieces you lose. Play the ' +
  'move only when the sum you win is equal to or greater than the sum you lose.';

// What a strong move looks like, so that Jev plays to win and not only legally.
const QUALITY =
  'Play the strongest move you can find, with the aim of winning the game. Play a move described as ' +
  'checkmate whenever there is one. When you are winning, take care not to stalemate the opponent, ' +
  'because that is only a draw. A move described as repeating an earlier position leads towards a draw ' +
  'by repetition, and the fifth appearance of a position ends the game in a draw; do not repeat ' +
  'positions unless a draw is the best result you can get, and prefer a move that makes progress.';

// Chess principles for choosing a move, grouped by the part of the game they belong to.
const PRINCIPLES =
  'Basics of every move: Never lose pieces for nothing; before every move check which of your pieces ' +
  'are undefended. Before every move look at checks, captures and threats, first for the opponent and ' +
  'then for yourself. Answer a threat before going on with your plan: defend first, then attack. Before ' +
  'choosing a move, look at the position after it and check what it leaves undefended. When you find a ' +
  'good move, look for a better one; the first move that comes to mind is rarely the strongest. Every ' +
  'move needs a plan: ask which of your pieces is the worst placed and how to improve it. ' +
  'Opening: Control the centre with pawns and pieces. Develop your pieces quickly, knights first and ' +
  'then bishops; do not move one piece twice and do not bring the queen out early. Castle early, usually ' +
  'by move 8 to 10. Connect your rooks and put them on open files; a rook that stays in its corner takes ' +
  'no part in the game. Do not take poisoned pawns while you are behind in development: it loses tempi ' +
  'and gives the opponent an attack. Follow the ideas of sound openings rather than single moves. ' +
  'Trades and material: Value the pieces as pawn 1, knight 3, bishop 3, rook 5, queen 9 and use these ' +
  'values to judge whether a trade is good for you. Before a capture, count the attackers and the ' +
  'defenders of the square; when the attackers are more, the capture usually wins. When you are ahead ' +
  'in material, trade pieces but not pawns; the fewer pieces remain, the clearer the advantage. When you ' +
  'are behind, complicate the position: avoid trades and look for tactical chances. ' +
  'Middlegame: A knight on the edge of the board is weak, because from there it controls half as many ' +
  'squares. Bishops are stronger in open positions and knights in closed ones; open or close the ' +
  'position to suit the pieces you have. Do not move the pawns in front of your castled king: each such ' +
  'move weakens its shelter and cannot be taken back. Attack on the side your pawn chain points to, ' +
  'where you have more space. Look for tactics in every position. ' +
  'Endgame: In the endgame the king is an active piece; bring it towards the centre. A passed pawn must ' +
  'advance. Put a rook behind a passed pawn, whether the pawn is yours or the opponent\'s. Use the basic ' +
  'endgames: checkmate with a queen and with a rook, the opposition and the rule of the square. ' +
  'Fighting spirit: Do not give up in a worse position; many won positions are thrown away, so keep ' +
  'looking for chances until the game ends.';

function instructionsFor(color) {
  return (
    `You play the ${color} pieces in a game of chess and your goal is to win it by checkmating the ` +
    "opponent's king. Choose your next move. Every criterion is one legal move in this position, keyed by " +
    'its UCI notation; choose exactly one of them. The state gives the board (rank 8 at the top, file a on ' +
    'the left, uppercase letters are white pieces, lowercase letters are black pieces, a dot is an empty ' +
    'square; K king, Q queen, R rook, B bishop, N knight, P pawn), the FEN, the moves so far in standard ' +
    'algebraic notation, whether your king is in check and how often the current position has been on the ' +
    'board. The state also lists undefendedPieces: your pieces that the opponent attacks now and that none ' +
    'of your pieces defends; save them. Each move says which enemy pieces attack the square of the moved ' +
    'piece after the move and which of your pieces defend it; use these facts to keep your pieces safe and ' +
    `to judge trades. ${RULES} ${PROTECT_PIECES} ${CHECK_ONLY_WHEN_IT_HELPS} ${DEFENDED_CHECKS_AND_EVEN_TRADES} ${QUALITY} ${PRINCIPLES}`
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
    undefendedPieces: frame.undefendedPieces.map(({ piece, square }) => `${piece} on ${square}`),
    repetitionCount: frame.repetitionCount,
    lastMove: frame.history.length === 0 ? null : frame.history[frame.history.length - 1],
    moves: numberedHistory(frame.history),
    legalMoves: frame.legalMoves.map((move) => move.san),
  };
  const criteria = Object.fromEntries(frame.legalMoves.map((move) => [move.uci, describeMove(move, color)]));
  return { state, question: { name: MOVE_QUESTION_NAME, instructions: instructionsFor(color), criteria } };
}
