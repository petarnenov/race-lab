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

  assert.deepEqual(result, {
    ok: true,
    choice: 'g1f3',
    confidence: 0.4,
    probabilities: null,
    model: 'jev-1',
    usage: { inputTokens: 10, outputTokens: 2 },
  });
  assert.deepEqual(sent[0].questions, { move: { type: 'choice', instructions: 'Choose a move.', criteria: QUESTION.criteria } });
});

test('chooseOption returns the probability Jev gave each option', async () => {
  const body = answer('e2e4');
  body.answers.move.probabilities = { e2e4: 0.7, g1f3: 0.3 };
  const { client } = clientAnswering(body);

  const result = await client.chooseOption({}, QUESTION);

  assert.deepEqual(result.probabilities, { e2e4: 0.7, g1f3: 0.3 });
});

test('chooseOption ignores probabilities for unknown options or that are not numbers from 0 up', async () => {
  for (const probabilities of [{ e2e5: 0.5 }, { e2e4: -0.1 }, { e2e4: '0.5' }, { e2e4: null }, {}, [0.5], 'high']) {
    const body = answer('e2e4');
    body.answers.move.probabilities = probabilities;
    const { client } = clientAnswering(body);

    const result = await client.chooseOption({}, QUESTION);

    assert.equal(result.ok, true);
    assert.equal(result.probabilities, null, JSON.stringify(probabilities));
  }
});

test('chooseOption refuses a choice outside the criteria', async () => {
  const { client } = clientAnswering(answer('e2e5'));
  assert.deepEqual(await client.chooseOption({}, QUESTION), { ok: false, reason: 'invalid-answer' });
});
