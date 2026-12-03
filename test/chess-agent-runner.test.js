import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createChessAgentRunner } from '../src/chess/chess-agent-runner.js';

const CONFIG = { jevBaseUrl: 'https://jev.test', jevModel: 'jev-latest', jevTimeoutMs: 15000, moveDelayMs: 1000, jevSampling: true };

function setup({ env = { JEV_MAF_LAB: 'key' }, config = { ok: true, config: CONFIG } } = {}) {
  const events = [];
  const plays = [];
  const runner = createChessAgentRunner({
    env,
    gameUrl: () => 'http://127.0.0.1:3000',
    broadcastEvent: (name, data) => events.push({ name, data }),
    readChessPlayerConfig: () => config,
    createJevClient: (options) => ({ options }),
    playChessRun: (options) => {
      let finish;
      const done = new Promise((resolve) => {
        finish = resolve;
      });
      options.signal.addEventListener('abort', () =>
        finish({ ok: false, reason: 'stopped-by-user', summary: { decisions: 0, applied: 0, failures: 0 } }),
      );
      plays.push({ options, finish });
      return done;
    },
  });
  return { runner, events, plays };
}

test('one agent per colour can play at the same time', async () => {
  const { runner, events, plays } = setup();

  assert.deepEqual(runner.start('white'), { ok: true, run: 1 });
  assert.deepEqual(runner.start('black'), { ok: true, run: 2 });
  assert.deepEqual(runner.start('white'), { ok: false, reason: 'agent-running' });

  assert.deepEqual(plays.map((play) => play.options.color), ['white', 'black']);
  assert.equal(plays[0].options.gameUrl, 'http://127.0.0.1:3000');
  assert.equal(plays[0].options.jev.options.timeoutMs, 15000);
  assert.equal(plays[0].options.moveDelayMs, 1000);
  assert.equal(plays[0].options.sampling, true);
  assert.deepEqual(events.map((event) => event.data), [
    { run: 1, color: 'white', status: 'started' },
    { run: 2, color: 'black', status: 'started' },
  ]);
});

test('decisions and the end of a run are broadcast with the run and colour', async () => {
  const { runner, events, plays } = setup();
  runner.start('black');

  plays[0].options.onDecision({ seq: 1, color: 'black', outcome: 'applied' });
  plays[0].finish({ ok: true, result: '0-1', termination: 'checkmate', summary: { decisions: 1, applied: 1, failures: 0 } });
  await runner.settled();

  assert.deepEqual(events.slice(1), [
    { name: 'chess-decision', data: { run: 1, seq: 1, color: 'black', outcome: 'applied' } },
    {
      name: 'chess-agent',
      data: { run: 1, color: 'black', status: 'ended', ok: true, result: '0-1', termination: 'checkmate', decisions: 1, applied: 1, failures: 0 },
    },
  ]);
  assert.deepEqual(runner.start('black'), { ok: true, run: 2 });
});

test('stop ends the run of that colour only', async () => {
  const { runner, events } = setup();
  runner.start('white');
  runner.start('black');

  assert.deepEqual(await runner.stop('white'), { ok: true, run: 1 });
  assert.deepEqual(await runner.stop('white'), { ok: false, reason: 'agent-not-running' });

  assert.deepEqual(events.at(-1).data, {
    run: 1,
    color: 'white',
    status: 'ended',
    ok: false,
    reason: 'stopped-by-user',
    result: null,
    termination: null,
    decisions: 0,
    applied: 0,
    failures: 0,
  });
  assert.deepEqual(runner.start('black'), { ok: false, reason: 'agent-running' });
});

test('a run needs a valid configuration and the Jev key', () => {
  assert.deepEqual(setup({ config: { ok: false, reason: 'invalid-jev-base-url' } }).runner.start('white'), {
    ok: false,
    reason: 'invalid-jev-base-url',
  });
  assert.deepEqual(setup({ env: {} }).runner.start('white'), { ok: false, reason: 'missing-key' });
});
