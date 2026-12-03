import { test } from 'node:test';
import assert from 'node:assert/strict';

import { playChessRun } from '../agent/chess-player.js';
import { chessFrame, sseText } from './chess-fixtures.js';

const GAME_URL = 'http://127.0.0.1:9';
const TEST_OPTIONS = { timeout: 5_000 };

function fakeGame() {
  const encoder = new TextEncoder();
  let streamController;
  const body = new ReadableStream({
    start(controller) {
      streamController = controller;
    },
  });
  const game = {
    posts: [],
    moveStatus: 200,
    async fetch(url, options = {}) {
      const path = new URL(url).pathname;
      if (path === '/api/chess/events') return new Response(body, { status: 200 });
      if (path === '/api/chess/move') {
        game.posts.push(JSON.parse(options.body));
        return new Response('{}', { status: game.moveStatus });
      }
      throw new Error(`unexpected request to ${path}`);
    },
    send(frame) {
      streamController.enqueue(encoder.encode(sseText('chess', frame)));
    },
    sendText(text) {
      streamController.enqueue(encoder.encode(text));
    },
    end() {
      streamController.close();
    },
  };
  return game;
}

function scriptedJev(answers) {
  const jev = {
    calls: [],
    async chooseOption(state, question) {
      jev.calls.push({ state, question });
      const next = answers.length > 1 ? answers.shift() : answers[0];
      return typeof next === 'function' ? next() : next;
    },
  };
  return jev;
}

const choose = (choice) => ({ ok: true, choice, confidence: 0.5, model: 'jev', usage: { inputTokens: 1, outputTokens: 1 } });

async function waitFor(condition) {
  for (let turn = 0; turn < 200; turn += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error('condition not reached');
}

function start(game, jev, extra = {}) {
  const decisions = [];
  let clock = 0;
  const outcome = playChessRun({
    gameUrl: GAME_URL,
    color: 'white',
    jev,
    fetch: game.fetch,
    onDecision: (decision) => decisions.push(decision),
    now: () => (clock += 10),
    ...extra,
  });
  return { outcome, decisions };
}

test('on its turn the agent plays the move Jev chose and the run ends with the game', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = scriptedJev([choose('g1f3')]);
  const { outcome, decisions } = start(game, jev);

  game.send(chessFrame());
  await waitFor(() => game.posts.length === 1);
  game.send(chessFrame({ seq: 2, turn: 'black' }));
  game.send(chessFrame({ seq: 3, status: 'over', result: '1-0', termination: 'checkmate', legalMoves: [] }));
  const result = await outcome;

  assert.deepEqual(game.posts, [{ color: 'white', move: 'g1f3' }]);
  assert.deepEqual(decisions, [
    { seq: 1, color: 'white', moveNumber: 1, move: 'g1f3', san: 'Nf3', confidence: 0.5, latencyMs: 10, outcome: 'applied' },
  ]);
  assert.deepEqual(result, {
    ok: true,
    result: '1-0',
    termination: 'checkmate',
    summary: { decisions: 1, applied: 1, failures: 0 },
  });
  assert.equal(jev.calls[0].question.name, 'move');
});

const chooseWithProbabilities = (choice, probabilities) => ({ ...choose(choice), probabilities });

async function playedMove(extra) {
  const game = fakeGame();
  const jev = scriptedJev([chooseWithProbabilities('e2e4', { e2e4: 0.6, g1f3: 0.4 })]);
  const { outcome, decisions } = start(game, jev, extra);
  game.send(chessFrame());
  await waitFor(() => game.posts.length === 1);
  game.end();
  await outcome;
  return { move: game.posts[0].move, confidence: decisions[0].confidence };
}

test('with sampling the agent plays a move drawn by the probabilities Jev gave', TEST_OPTIONS, async () => {
  assert.deepEqual(await playedMove({ sampling: true, random: () => 0.9 }), { move: 'g1f3', confidence: 0.4 });
  assert.deepEqual(await playedMove({ sampling: true, random: () => 0.1 }), { move: 'e2e4', confidence: 0.5 });
});

test('without sampling the agent plays the move Jev chose whatever the probabilities', TEST_OPTIONS, async () => {
  assert.deepEqual(await playedMove({ random: () => 0.9 }), { move: 'e2e4', confidence: 0.5 });
});

test('a move is held until the move delay has passed since its position arrived', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const sleeps = [];
  let release;
  const { outcome } = start(game, scriptedJev([choose('e2e4')]), {
    moveDelayMs: 1000,
    sleep: (ms) => {
      sleeps.push(ms);
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  });

  game.send(chessFrame());
  await waitFor(() => sleeps.length === 1);
  assert.equal(game.posts.length, 0);
  release();
  await waitFor(() => game.posts.length === 1);
  game.send(chessFrame({ seq: 2, status: 'over', result: '1-0', termination: 'resignation', legalMoves: [] }));
  await outcome;

  // The clock moved 30 ms between the frame and Jev's answer (frame, ask, answer), so 970 ms are left.
  assert.deepEqual(sleeps, [970]);
});

test('a position that changes during the move delay makes the answer late', TEST_OPTIONS, async () => {
  const game = fakeGame();
  let release;
  const { decisions } = start(game, scriptedJev([choose('e2e4'), choose('g1f3')]), {
    moveDelayMs: 1000,
    sleep: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });

  game.send(chessFrame());
  await waitFor(() => release !== undefined);
  const first = release;
  game.send(chessFrame({ seq: 2 }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  first();
  await waitFor(() => decisions.length === 1);
  assert.equal(decisions[0].outcome, 'late');
  assert.equal(game.posts.length, 0);
});

test('stopping during the move delay plays nothing', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const controller = new AbortController();
  const { outcome } = start(game, scriptedJev([choose('e2e4')]), { moveDelayMs: 60_000, signal: controller.signal });

  game.send(chessFrame());
  await new Promise((resolve) => setTimeout(resolve, 20));
  controller.abort();

  assert.equal((await outcome).reason, 'stopped-by-user');
  assert.equal(game.posts.length, 0);
});

test('the agent does not ask Jev while the other colour is to move', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = scriptedJev([choose('e2e4')]);
  const controller = new AbortController();
  const { outcome } = start(game, jev, { signal: controller.signal });

  game.send(chessFrame({ turn: 'black' }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  controller.abort();

  assert.equal((await outcome).reason, 'stopped-by-user');
  assert.equal(jev.calls.length, 0);
});

test('a run started after the end of a game waits for the next game', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = scriptedJev([choose('e2e4')]);
  const { outcome } = start(game, jev);

  game.send(chessFrame({ status: 'over', result: '0-1', termination: 'resignation', legalMoves: [] }));
  game.send(chessFrame({ seq: 2 }));
  await waitFor(() => game.posts.length === 1);
  game.send(chessFrame({ seq: 3, status: 'over', result: '1/2-1/2', termination: 'agreement', legalMoves: [] }));

  assert.equal((await outcome).termination, 'agreement');
});

test('three failures in one position end the run with no-move', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = scriptedJev([{ ok: false, reason: 'timeout' }]);
  const { outcome, decisions } = start(game, jev);

  game.send(chessFrame());
  const result = await outcome;

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'no-move');
  assert.deepEqual(result.summary, { decisions: 3, applied: 0, failures: 3 });
  assert.deepEqual(decisions.map((decision) => [decision.outcome, decision.move]), [
    ['timeout', null],
    ['timeout', null],
    ['timeout', null],
  ]);
});

test('an answer that is not one of the legal moves counts as invalid-answer', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = scriptedJev([choose('e2e5'), 'not an answer', choose('e2e4')]);
  const { decisions } = start(game, jev);

  game.send(chessFrame());
  await waitFor(() => game.posts.length === 1);

  assert.deepEqual(decisions.map((decision) => decision.outcome), ['invalid-answer', 'invalid-answer', 'applied']);
});

test('an answer for a position that changed meanwhile is late and not played', TEST_OPTIONS, async () => {
  const game = fakeGame();
  let release;
  const answered = new Promise((resolve) => {
    release = resolve;
  });
  const jev = scriptedJev([() => answered.then(() => choose('e2e4')), choose('g1f3')]);
  const { decisions } = start(game, jev);

  game.send(chessFrame());
  await waitFor(() => jev.calls.length === 1);
  game.send(chessFrame({ seq: 2 }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  await waitFor(() => game.posts.length === 1);

  assert.deepEqual(decisions.map((decision) => decision.outcome), ['late', 'applied']);
  assert.deepEqual(game.posts, [{ color: 'white', move: 'g1f3' }]);
});

test('a move the engine refuses is reported as rejected and Jev is asked again', TEST_OPTIONS, async () => {
  const game = fakeGame();
  game.moveStatus = 409;
  const jev = scriptedJev([choose('e2e4')]);
  const { outcome, decisions } = start(game, jev);

  game.send(chessFrame());
  const result = await outcome;

  assert.equal(result.reason, 'no-move');
  assert.deepEqual(decisions.map((decision) => decision.outcome), ['rejected', 'rejected', 'rejected']);
});

test('an unexpected answer to a move ends the run with bad-response', TEST_OPTIONS, async () => {
  const game = fakeGame();
  game.moveStatus = 500;
  const { outcome } = start(game, scriptedJev([choose('e2e4')]));

  game.send(chessFrame());

  assert.equal((await outcome).reason, 'bad-response');
});

test('a malformed chess frame ends the run with bad-stream', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const { outcome } = start(game, scriptedJev([choose('e2e4')]));

  game.send({ seq: 'one' });

  assert.equal((await outcome).reason, 'bad-stream');
});

test('a frame without the attack facts of its moves or its undefended pieces ends the run with bad-stream', TEST_OPTIONS, async () => {
  const withoutAttackers = { ...chessFrame().legalMoves[0], attackedBy: undefined };
  const badFrames = [
    chessFrame({ undefendedPieces: undefined }),
    chessFrame({ undefendedPieces: [{ piece: 'knight' }] }),
    chessFrame({ legalMoves: [withoutAttackers] }),
    chessFrame({ legalMoves: [{ ...withoutAttackers, attackedBy: [], defendedBy: 'none' }] }),
  ];
  for (const frame of badFrames) {
    const game = fakeGame();
    const { outcome } = start(game, scriptedJev([choose('e2e4')]));

    game.send(frame);

    assert.equal((await outcome).reason, 'bad-stream');
  }
});

test('frames of other events are ignored and an ended stream ends the run', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const { outcome } = start(game, scriptedJev([choose('e2e4')]));

  game.sendText(sseText('chess-agent', { run: 1 }));
  game.end();

  assert.equal((await outcome).reason, 'stream-ended');
});

test('an unreachable server ends the run with unreachable', TEST_OPTIONS, async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };
  const result = await playChessRun({ gameUrl: GAME_URL, color: 'black', jev: scriptedJev([]), fetch });
  assert.equal(result.reason, 'unreachable');
});

test('a refused event stream ends the run with bad-response', TEST_OPTIONS, async () => {
  const fetch = async () => new Response('{}', { status: 503 });
  const result = await playChessRun({ gameUrl: GAME_URL, color: 'black', jev: scriptedJev([]), fetch });
  assert.equal(result.reason, 'bad-response');
});

test('a run whose signal is already aborted stops at once', TEST_OPTIONS, async () => {
  const result = await playChessRun({
    gameUrl: GAME_URL,
    color: 'white',
    jev: scriptedJev([]),
    fetch: fakeGame().fetch,
    signal: AbortSignal.abort(),
  });
  assert.equal(result.reason, 'stopped-by-user');
});

test('a Jev client that throws ends the run with internal-error', TEST_OPTIONS, async () => {
  const game = fakeGame();
  const jev = {
    chooseOption: async () => {
      throw new Error('broken');
    },
  };
  const { outcome } = start(game, jev);

  game.send(chessFrame());

  assert.equal((await outcome).reason, 'internal-error');
});
