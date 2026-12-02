import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHESS_NOTICE_TEXT,
  agentStatusText,
  applyChessAgentEvent,
  applyChessDecision,
  createChessControls,
  describeGame,
  formatChessDecision,
  initialChessAgentView,
  isStartEnabled,
  isStopEnabled,
  markRequested,
  markStartAnswered,
  markStopAnswered,
  markStreamOpen,
  parseChessAgentData,
  parseChessDecisionData,
  parseChessStateData,
} from '../public/chess-agent-view.js';
import { tabFromHash } from '../public/tabs.js';

const DECISION = { run: 2, seq: 7, color: 'black', moveNumber: 12, move: 'g8f6', san: 'Nf6', confidence: 0.5, latencyMs: 230, outcome: 'applied' };

test('decision frames are parsed and laid out in fixed columns', () => {
  const parsed = parseChessDecisionData(JSON.stringify(DECISION));
  assert.deepEqual(parsed, { ok: true, frame: DECISION });
  assert.equal(formatChessDecision(DECISION), 'black move  12  Nf6      g8f6   conf 0.50    230 ms  applied');
  assert.equal(
    formatChessDecision({ ...DECISION, move: null, san: null, confidence: null, latencyMs: null, outcome: 'timeout' }),
    'black move  12  -        -      conf    -      - ms  timeout',
  );
  assert.deepEqual(parseChessDecisionData(JSON.stringify({ ...DECISION, outcome: 'guessed' })), { ok: false });
  assert.deepEqual(parseChessDecisionData('not json'), { ok: false });
});

test('agent frames are parsed for both start and end', () => {
  assert.deepEqual(parseChessAgentData('{"run":1,"color":"white","status":"started"}'), {
    ok: true,
    frame: { status: 'started', run: 1, color: 'white' },
  });
  assert.deepEqual(
    parseChessAgentData('{"run":1,"color":"white","status":"ended","ok":true,"result":"1-0","termination":"checkmate"}').frame,
    { status: 'ended', run: 1, color: 'white', ok: true, reason: null, result: '1-0', termination: 'checkmate' },
  );
  assert.deepEqual(parseChessAgentData('{"run":1,"color":"red","status":"started"}'), { ok: false });
  assert.deepEqual(parseChessAgentData('[]'), { ok: false });
});

test('the view follows each colour on its own and logs newest first', () => {
  let view = initialChessAgentView();
  view = applyChessAgentEvent(view, { status: 'started', run: 1, color: 'white' });
  view = applyChessDecision(view, { ...DECISION, run: 2 });

  assert.equal(isStartEnabled(view, 'white'), false);
  assert.equal(isStopEnabled(view, 'black'), true);
  assert.equal(agentStatusText(view, 'white'), 'white: Jev agent');

  view = applyChessAgentEvent(view, { status: 'ended', run: 1, color: 'white', ok: true, result: '0-1', termination: 'checkmate' });
  view = applyChessAgentEvent(view, { status: 'ended', run: 2, color: 'black', ok: false, reason: 'stopped-by-user' });

  assert.equal(agentStatusText(view, 'white'), 'white: human');
  assert.deepEqual(view.lines, [
    'black agent run 2 ended, stopped: stopped-by-user',
    'white agent run 1 ended, game over 0-1 by checkmate',
    formatChessDecision({ ...DECISION, run: 2 }),
  ]);
});

test('button answers update the colour they belong to', () => {
  let view = markRequested(initialChessAgentView(), 'white');
  assert.equal(isStartEnabled(view, 'white'), false);
  view = markStartAnswered(view, 'white', { ok: true, run: 4 });
  assert.equal(view.agents.white.run, 4);
  view = markStartAnswered(markRequested(view, 'black'), 'black', { ok: false, error: 'agent-running' });
  assert.equal(isStopEnabled(view, 'black'), true);
  view = markStopAnswered(markRequested(view, 'black'), 'black', { ok: false, error: 'agent-not-running' });
  assert.equal(view.agents.black.run, null);
  view = markStopAnswered(markRequested(view, 'white'), 'white', { ok: false, error: null });
  assert.equal(view.agents.white.run, 4);
  assert.equal(markStreamOpen(view).agents.white.run, null);
});

test('the game line names the side to move or the result', () => {
  assert.equal(describeGame({ status: 'active', turn: 'black', moveNumber: 3, inCheck: true }), 'Move 3, Black to move (check)');
  assert.equal(describeGame({ status: 'over', result: '1/2-1/2', termination: 'stalemate' }), 'Game over: 1/2-1/2 by stalemate');
  assert.equal(parseChessStateData('{"status":"active","turn":"white"}').ok, true);
  assert.equal(parseChessStateData('{"status":"paused","turn":"white"}').ok, false);
});

test('the controls post the colour and turn refusals into notices', async () => {
  const requests = [];
  const answers = [
    new Response('{"run":3,"color":"white","status":"started"}', { status: 202 }),
    new Response('{"error":"missing-key"}', { status: 503 }),
    new Response('{"run":3,"color":"white","status":"stopped"}', { status: 200 }),
    new Response('not json', { status: 500 }),
    new Response('{}', { status: 200 }),
    new Response('{"error":"chess-engine-unavailable"}', { status: 503 }),
  ];
  const controls = createChessControls({
    fetch: async (path, options) => {
      requests.push({ path, body: options.body ?? null });
      return answers.shift();
    },
  });

  assert.deepEqual(await controls.startAgent('white'), { ok: true, run: 3, notice: null });
  assert.deepEqual(await controls.startAgent('black'), { ok: false, error: 'missing-key', notice: CHESS_NOTICE_TEXT.missingKey });
  assert.equal((await controls.stopAgent('white')).ok, true);
  assert.deepEqual(await controls.stopAgent('white'), { ok: false, error: null, notice: CHESS_NOTICE_TEXT.rejected });
  assert.deepEqual(await controls.newGame(), { ok: true, notice: null });
  assert.deepEqual(await controls.newGame(), { ok: false, notice: CHESS_NOTICE_TEXT.engineUnavailable });
  assert.deepEqual(requests.slice(0, 2), [
    { path: '/api/chess/agent', body: '{"color":"white"}' },
    { path: '/api/chess/agent', body: '{"color":"black"}' },
  ]);
});

test('unreachable server answers carry the unreachable notice', async () => {
  const controls = createChessControls({
    fetch: async () => {
      throw new TypeError('offline');
    },
  });
  assert.equal((await controls.startAgent('white')).notice, CHESS_NOTICE_TEXT.unreachable);
  assert.equal((await controls.newGame()).notice, CHESS_NOTICE_TEXT.unreachable);
});

test('the tab comes from the address hash and defaults to snake', () => {
  assert.equal(tabFromHash('#chess'), 'chess');
  assert.equal(tabFromHash(''), 'snake');
  assert.equal(tabFromHash('#poker'), 'snake');
});
