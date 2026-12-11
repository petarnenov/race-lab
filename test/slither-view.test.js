import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_DECISION_LINES,
  appendLine,
  createSlitherControls,
  decisionLine,
  describePlayer,
  isForgotten,
  noticeFor,
  parseAgentData,
  parseDeathData,
  parseDecisionData,
  parseRankingData,
  rankingRows,
  readName,
  readStoredPlayer,
} from '../public/slither-view.js';
import { TABS, tabFromHash } from '../public/tabs.js';

test('the slither tab is one of the tabs', () => {
  assert.deepEqual(TABS, ['snake', 'chess', 'slither']);
  assert.equal(tabFromHash('#slither'), 'slither');
});

test('readName follows the rules of the arena', () => {
  assert.equal(readName(' Ana '), 'Ana');
  assert.equal(readName(''), null);
  assert.equal(readName('x'.repeat(17)), null);
  assert.equal(readName(null), null);
});

test('readStoredPlayer takes only a whole stored player', () => {
  assert.deepEqual(readStoredPlayer('{"playerId":"p","token":"t","name":"Ana"}'), { playerId: 'p', token: 't', name: 'Ana' });
  assert.equal(readStoredPlayer('{"playerId":"p","name":"Ana"}'), null);
  assert.equal(readStoredPlayer('nope'), null);
  assert.equal(readStoredPlayer(null), null);
});

test('the controls post the player to the arena and read its answers', async () => {
  const calls = [];
  const answers = [
    { status: 201, text: '{"playerId":"p","token":"t"}' },
    { status: 409, text: '{"error":"already-playing"}' },
    { status: 500, text: 'oops' },
  ];
  const fetch = async (path, options) => {
    calls.push([path, JSON.parse(options.body)]);
    const answer = answers.shift();
    return { status: answer.status, text: async () => answer.text };
  };
  const controls = createSlitherControls({ fetch });
  const player = { playerId: 'p', token: 't', name: 'Ana' };

  assert.deepEqual(await controls.join('Ana'), { ok: true, status: 201, answer: { playerId: 'p', token: 't' } });
  assert.deepEqual(await controls.spawn(player), { ok: false, status: 409, error: 'already-playing' });
  assert.deepEqual(await controls.startAgent(player), { ok: false, status: 500, error: 'refused' });
  assert.deepEqual(calls, [
    ['/api/slither/join', { name: 'Ana' }],
    ['/api/slither/spawn', { playerId: 'p', token: 't' }],
    ['/api/slither/agent', { playerId: 'p', token: 't' }],
  ]);
  const offline = createSlitherControls({ fetch: async () => { throw new Error('down'); } });
  assert.deepEqual(await offline.stopAgent(player), { ok: false, status: 0, error: 'unreachable' });
  assert.deepEqual(await offline.leave(player), { ok: false, status: 0, error: 'unreachable' });
});

test('the controls reset the arena and ask whether this page is the admin', async () => {
  const calls = [];
  const answers = { '/api/slither/reset': { status: 403, text: '{"error":"not-admin"}' }, '/api/slither/admin': { status: 200, text: '{"admin":true}' } };
  const fetch = async (path, options) => {
    calls.push([path, options?.method ?? 'GET']);
    return { status: answers[path].status, text: async () => answers[path].text };
  };
  const controls = createSlitherControls({ fetch });
  assert.deepEqual(await controls.resetArena(), { ok: false, status: 403, error: 'not-admin' });
  assert.equal(await controls.isAdmin(), true);
  assert.deepEqual(calls, [['/api/slither/reset', 'POST'], ['/api/slither/admin', 'GET']]);
  assert.equal(await createSlitherControls({ fetch: async () => { throw new Error('down'); } }).isAdmin(), false);
  assert.equal(noticeFor('not-admin'), 'Only the admin, on the server machine, can reset the arena');
});

test('isForgotten and noticeFor explain refusals', () => {
  assert.equal(isForgotten({ ok: false, error: 'unknown-player' }), true);
  assert.equal(isForgotten({ ok: false, error: 'bad-token' }), true);
  assert.equal(isForgotten({ ok: false, error: 'arena-full' }), false);
  assert.equal(isForgotten({ ok: true }), false);
  assert.equal(noticeFor('missing-key'), 'Jev cannot play: JEV_MAF_LAB is not set on the server');
  assert.equal(noticeFor('whatever'), 'The arena refused the request');
});

test('the event parsers take valid frames only', () => {
  const ranking = '{"entries":[{"rank":1,"name":"Ana","driver":"jev","best":9,"games":2}]}';
  assert.equal(parseRankingData(ranking).ok, true);
  assert.equal(parseRankingData('{"entries":[{"rank":1,"name":"Ana","driver":"x","best":9,"games":2}]}').ok, false);
  assert.equal(parseRankingData('nope').ok, false);
  assert.equal(parseDeathData('{"playerId":"p","score":3}').ok, true);
  assert.equal(parseDeathData('{"playerId":"p"}').ok, false);
  assert.equal(parseAgentData('{"playerId":"p","status":"started"}').ok, true);
  assert.equal(parseAgentData('{"playerId":"p","status":"odd"}').ok, false);
  assert.equal(parseDecisionData('{"playerId":"p","seq":1,"outcome":"applied"}').ok, true);
  assert.equal(parseDecisionData('[]').ok, false);
});

test('rankingRows names who played and decisionLine shows a decision', () => {
  assert.deepEqual(rankingRows([{ rank: 1, name: 'Ana', driver: 'jev', best: 9, games: 2 }, { rank: 2, name: 'Bo', driver: 'human', best: 3, games: 1 }]), [
    ['1', 'Ana', 'Jev', '9', '2'],
    ['2', 'Bo', 'self', '3', '1'],
  ]);
  assert.equal(decisionLine({ seq: 4, choice: 'left', confidence: 0.912, latencyMs: 230, outcome: 'applied' }), '#4 left       conf 0.91   230 ms  applied');
  assert.equal(decisionLine({ seq: 5, choice: null, confidence: null, latencyMs: null, outcome: 'timeout' }), '#5 -          conf -        -  timeout');
});

test('appendLine keeps the newest lines', () => {
  let lines = [];
  for (let index = 0; index < MAX_DECISION_LINES + 5; index += 1) lines = appendLine(lines, String(index));
  assert.equal(lines.length, MAX_DECISION_LINES);
  assert.equal(lines.at(-1), String(MAX_DECISION_LINES + 4));
});

test('describePlayer tells who plays', () => {
  const player = { playerId: 'p', token: 't', name: 'Ana' };
  assert.equal(describePlayer({ player: null, agentRunning: false, lastScore: null }), 'Not in the arena: enter a name and play');
  assert.equal(describePlayer({ player, agentRunning: true, lastScore: null }), 'Jev plays as Ana');
  assert.equal(describePlayer({ player, agentRunning: false, lastScore: 7 }), 'Ana: game over with 7 points; press Play');
  assert.equal(describePlayer({ player, agentRunning: false, lastScore: null }), 'Playing as Ana');
  assert.equal(describePlayer({ player, agentRunning: false, lastScore: null, wasReset: true }), 'The admin reset the arena; press Play, Ana');
  assert.equal(describePlayer({ player, agentRunning: true, lastScore: null, wasReset: true }), 'Jev plays as Ana');
});
