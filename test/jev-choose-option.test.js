import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createJevClient } from '../agent/jev-client.js';

const QUESTION = { name: 'move', instructions: 'Choose a move.', criteria: { e2e4: 'Play e4', g1f3: 'Play Nf3' } };

function clientAnswering(body) {
  const sent = [];
  const client = createJevClient({
    env: { JEV_MAF_LAB: 'key' },
    fetch: async (url, options) => {
      sent.push(JSON.parse(options.body));
      return new Response(JSON.stringify(body), { status: 200 });
    },
  });
  return { client, sent };
}

const answer = (choice) => ({
  model: 'jev-1',
  answers: { move: { type: 'choice', choice, confidence: 0.4 } },
  usage: { input_tokens: 10, output_tokens: 2 },
});

test('chooseOption asks the named question and returns the chosen criterion', async () => {
  const { client, sent } = clientAnswering(answer('g1f3'));

  const result = await client.chooseOption({ fen: 'x' }, QUESTION);

  assert.deepEqual(result, { ok: true, choice: 'g1f3', confidence: 0.4, model: 'jev-1', usage: { inputTokens: 10, outputTokens: 2 } });
  assert.deepEqual(sent[0].questions, { move: { type: 'choice', instructions: 'Choose a move.', criteria: QUESTION.criteria } });
});

test('chooseOption refuses a choice outside the criteria', async () => {
  const { client } = clientAnswering(answer('e2e5'));
  assert.deepEqual(await client.chooseOption({}, QUESTION), { ok: false, reason: 'invalid-answer' });
});
