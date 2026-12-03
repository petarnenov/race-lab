// Chess frames in the shape the Unity engine sends them, for the chess tests.
export function legalMove(uci, san, overrides = {}) {
  return {
    uci,
    san,
    piece: 'pawn',
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    capture: null,
    promotion: null,
    castle: null,
    check: false,
    mate: false,
    repetitions: 0,
    attackedBy: [],
    defendedBy: [],
    ...overrides,
  };
}

export const INITIAL_BOARD = Object.freeze([
  'rnbqkbnr',
  'pppppppp',
  '........',
  '........',
  '........',
  '........',
  'PPPPPPPP',
  'RNBQKBNR',
]);

export function chessFrame(overrides = {}) {
  return {
    seq: 1,
    status: 'active',
    turn: 'white',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    moveNumber: 1,
    halfmoveClock: 0,
    repetitionCount: 1,
    inCheck: false,
    undefendedPieces: [],
    board: [...INITIAL_BOARD],
    lastMove: null,
    history: [],
    historyUci: [],
    legalMoves: [legalMove('e2e4', 'e4'), legalMove('g1f3', 'Nf3', { piece: 'knight' })],
    drawOffer: null,
    threefoldClaimable: false,
    fiftyMoveClaimable: false,
    result: null,
    termination: null,
    ...overrides,
  };
}

export function sseText(name, data) {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}
