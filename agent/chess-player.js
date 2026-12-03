import { buildChessQuestion } from './chess-decision-state.js';
import { drawMove } from './chess-move-sampling.js';
import { FrameError, readFrames } from './event-frames.js';

export const CHESS_COLORS = Object.freeze(['white', 'black']);
const STATUSES = Object.freeze(['active', 'over']);
const CLIENT_FAILURE_REASONS = Object.freeze([
  'timeout',
  'http-error',
  'network-error',
  'invalid-answer',
  'missing-key',
  'invalid-state',
]);
// One position may fail this many times (Jev failures and refused moves together) before the run gives up.
const MAX_FAILURES_PER_POSITION = 3;
const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });

class RunFailure extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function reasonOf(error) {
  if (error instanceof RunFailure) return error.reason;
  if (error instanceof FrameError) return 'bad-stream';
  return 'internal-error';
}

function isText(value) {
  return typeof value === 'string';
}

function isPieceList(value) {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'object' && entry !== null && isText(entry.piece) && isText(entry.square));
}

function isLegalMove(move) {
  return (
    typeof move === 'object' &&
    move !== null &&
    [move.uci, move.san, move.piece, move.from, move.to].every(isText) &&
    typeof move.check === 'boolean' &&
    typeof move.mate === 'boolean' &&
    Number.isInteger(move.repetitions) &&
    isPieceList(move.attackedBy) &&
    isPieceList(move.defendedBy)
  );
}

function isChessFrame(data) {
  return (
    Number.isInteger(data.seq) &&
    STATUSES.includes(data.status) &&
    CHESS_COLORS.includes(data.turn) &&
    Number.isInteger(data.moveNumber) &&
    isText(data.fen) &&
    typeof data.inCheck === 'boolean' &&
    Array.isArray(data.board) &&
    data.board.length === 8 &&
    data.board.every(isText) &&
    Array.isArray(data.history) &&
    data.history.every(isText) &&
    Array.isArray(data.legalMoves) &&
    data.legalMoves.every(isLegalMove) &&
    isPieceList(data.undefendedPieces)
  );
}

// The reported confidence is Jev's for the move played: its confidence for its own choice, or the
// probability it gave a drawn move.
function confidenceFor(result, move) {
  const confidence = move === result.choice ? result.confidence : result.probabilities?.[move];
  return Number.isFinite(confidence) ? confidence : null;
}

function toAnswer(result, criteria, chooseMove) {
  if (typeof result === 'object' && result !== null) {
    if (result.ok === true && Object.hasOwn(criteria, result.choice)) {
      const move = chooseMove(result, Object.keys(criteria));
      return { ok: true, move, confidence: confidenceFor(result, move) };
    }
    if (result.ok === false && CLIENT_FAILURE_REASONS.includes(result.reason)) {
      return { ok: false, reason: result.reason };
    }
  }
  return { ok: false, reason: 'invalid-answer' };
}

function createTally() {
  let applied = 0;
  let failures = 0;
  return {
    countApplied: () => {
      applied += 1;
    },
    countFailure: () => {
      failures += 1;
    },
    summary: () => ({ decisions: applied + failures, applied, failures }),
  };
}

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

async function discardBody(response) {
  try {
    await response.body?.cancel();
  } catch {
    // The status already decided the outcome.
  }
}

function createChessRun({
  gameUrl,
  color,
  jev,
  fetch = globalThis.fetch,
  onDecision = () => {},
  now = () => performance.now(),
  sleep = abortableSleep,
  moveDelayMs = 0,
  sampling = false,
  random = Math.random,
  signal,
}) {
  const chooseMove = sampling ? (result, moves) => drawMove(result, moves, random) : (result) => result.choice;
  const tally = createTally();
  const controller = new AbortController();
  let settleOutcome;
  const outcome = new Promise((resolve) => {
    settleOutcome = resolve;
  });
  let closed = false;
  let latest = null;
  let latestAt = 0;
  let sawActiveGame = false;
  let asking = false;
  let askedCount = 0;
  let failingSeq = null;
  let failuresAtSeq = 0;
  let playedSeq = null;

  function settle(result) {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', stopByUser);
    controller.abort();
    settleOutcome({ ...result, summary: tally.summary() });
  }

  const fail = (reason) => settle({ ok: false, reason });

  function stopByUser() {
    fail('stopped-by-user');
  }

  function runTask(task) {
    task().catch((error) => fail(reasonOf(error)));
  }

  function report(call, answer, outcomeName) {
    try {
      onDecision({
        seq: call.seq,
        color,
        moveNumber: call.frame.moveNumber,
        move: answer?.move ?? null,
        san: answer?.san ?? null,
        confidence: answer?.confidence ?? null,
        latencyMs: answer === null ? null : Math.round(answer.answeredAt - call.askedAt),
        outcome: outcomeName,
      });
    } catch {
      // An observer failure must not end the run.
    }
  }

  function recordFailure(call, answer, outcomeName) {
    tally.countFailure();
    report(call, answer, outcomeName);
    if (failingSeq !== call.frame.seq) {
      failingSeq = call.frame.seq;
      failuresAtSeq = 0;
    }
    failuresAtSeq += 1;
    if (failuresAtSeq >= MAX_FAILURES_PER_POSITION) fail('no-move');
  }

  async function sendToGame(path, options) {
    try {
      return await fetch(new URL(path, gameUrl), { ...options, signal: controller.signal });
    } catch {
      throw new RunFailure('unreachable');
    }
  }

  async function openEventStream() {
    const response = await sendToGame('/api/chess/events', {});
    if (response.status !== 200 || !response.body) throw new RunFailure('bad-response');
    return response.body;
  }

  async function postMove(move) {
    const response = await sendToGame('/api/chess/move', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ color, move }),
    });
    await discardBody(response);
    if (response.status !== 200 && response.status !== 409) throw new RunFailure('bad-response');
    return response.status === 200;
  }

  // The position a move was played in stays the latest one until the engine's next frame arrives.
  function isMyTurn(frame) {
    return frame !== null && frame.status === 'active' && frame.turn === color && frame.seq !== playedSeq;
  }

  // A move is played no sooner than moveDelayMs after its position arrived; Jev's thinking time counts.
  async function waitForMoveTime(call) {
    const remaining = moveDelayMs - (now() - call.positionAt);
    if (remaining > 0) await sleep(remaining, controller.signal);
  }

  async function settleAnswer(call, answer) {
    if (!answer.ok) {
      recordFailure(call, { ...answer, move: null, san: null, confidence: null }, answer.reason);
      return;
    }
    const legal = call.frame.legalMoves.find((move) => move.uci === answer.move);
    const decided = { ...answer, san: legal.san };
    await waitForMoveTime(call);
    if (closed) return;
    if (latest.seq !== call.frame.seq) {
      tally.countFailure();
      report(call, decided, 'late');
      return;
    }
    if (await postMove(answer.move)) {
      playedSeq = call.frame.seq;
      tally.countApplied();
      report(call, decided, 'applied');
    } else {
      recordFailure(call, decided, 'rejected');
    }
  }

  async function ask(frame) {
    askedCount += 1;
    const call = { seq: askedCount, frame, positionAt: latestAt, askedAt: now() };
    const { state, question } = buildChessQuestion(frame, color);
    let result;
    try {
      result = await jev.chooseOption(state, question);
    } catch {
      throw new RunFailure('internal-error');
    }
    if (closed) return;
    const answer = { ...toAnswer(result, question.criteria, chooseMove), answeredAt: now() };
    await settleAnswer(call, answer);
  }

  function askIfMyTurn() {
    if (closed || asking || !isMyTurn(latest)) return;
    asking = true;
    runTask(async () => {
      try {
        await ask(latest);
      } finally {
        asking = false;
      }
      askIfMyTurn();
    });
  }

  function handleChess(data) {
    if (!isChessFrame(data)) throw new RunFailure('bad-stream');
    latest = data;
    latestAt = now();
    if (data.status === 'active') {
      sawActiveGame = true;
    } else if (sawActiveGame) {
      settle({ ok: true, result: data.result ?? null, termination: data.termination ?? null });
      return;
    }
    askIfMyTurn();
  }

  function handleFrame({ event, data }) {
    if (event === 'chess') handleChess(data);
  }

  async function readStream(body) {
    for await (const frame of readFrames(body)) {
      if (closed) return;
      handleFrame(frame);
    }
    throw new RunFailure('stream-ended');
  }

  function play() {
    if (signal?.aborted) {
      stopByUser();
      return outcome;
    }
    signal?.addEventListener('abort', stopByUser, { once: true });
    runTask(async () => {
      await readStream(await openEventStream());
    });
    return outcome;
  }

  return { play };
}

// Plays one colour of the current chess game, or of the next one when the current game is over,
// until that game ends. Jev chooses every move of the colour among the legal moves of the position;
// with sampling the move is drawn among Jev's best rated moves by the probabilities Jev gave them.
export async function playChessRun(options) {
  try {
    return await createChessRun(options).play();
  } catch {
    return { ok: false, reason: 'internal-error', summary: createTally().summary() };
  }
}
