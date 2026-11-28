import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_TIMEOUT_MS,
  createJevClient,
} from '../agent/jev-client.js';

const FAKE_KEY = 'fake-test-key-not-real';
const SECOND_FAKE_KEY = 'second-fake-test-key-not-real';
const NEWLINE_KEY = 'fake-test-key\nnot-real';
const LOOPBACK = '127.0.0.1';
const STATE = { snake: [{ x: 1, y: 1 }], mouse: { x: 3, y: 4 }, score: 2 };
const TIMEOUT_MS = 50;
const TEST_BOUND_MS = 5000;
const FOUR_DIRECTIONS = ['up', 'down', 'left', 'right'];
const VENDOR_TEXT = 'vendor-detail-marker-7f3a';

const validAnswer = (choice) => ({
  model: 'jev-test-model',
  answers: { direction: { type: 'choice', choice, confidence: 0.75 } },
  usage: { input_tokens: 12, output_tokens: 3 },
});

const withAnswer = (change) => {
  const answer = validAnswer('up');
  change(answer);
  return answer;
};

const sendJson = (status, payload) => (_request, response) => {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(text);
};

async function startFakeServer(t, handler) {
  const requests = [];
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      requests.push({
        method: request.method,
        path: request.url,
        headers: request.headers,
        body: raw === '' ? undefined : JSON.parse(raw),
      });
      handler(request, response);
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, LOOPBACK, resolve));
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const { port } = server.address();
  return { requests, port, baseUrl: `http://${LOOPBACK}:${port}` };
}

async function closedPortBaseUrl() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, LOOPBACK, resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return { port, baseUrl: `http://${LOOPBACK}:${port}` };
}

const clientFor = (baseUrl, options = {}) =>
  createJevClient({ env: { JEV_MAF_LAB: FAKE_KEY }, baseUrl, ...options });

async function resultOf(client, ...stateArgument) {
  const state = stateArgument.length === 0 ? STATE : stateArgument[0];
  let result;
  await assert.doesNotReject(async () => {
    result = await client.chooseDirection(state);
  });
  return result;
}

function recordingFetch(response) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return response();
  };
  return { fetch, calls };
}

const jsonResponse = (payload) =>
  new Response(JSON.stringify(payload), { status: 200 });

// AC2, C1, C2

test('sends one choice request with the four directions and the bearer key', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('left')));

  await resultOf(clientFor(server.baseUrl, { model: 'jev-override' }));

  assert.equal(server.requests.length, 1);
  const [request] = server.requests;
  assert.equal(request.method, 'POST');
  assert.equal(request.path, '/v1/systemone');
  assert.equal(request.headers.authorization, `Bearer ${FAKE_KEY}`);
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.body.model, 'jev-override');
  assert.deepEqual(request.body.state, STATE);
  assert.equal(request.body.questions.direction.type, 'choice');
  assert.deepEqual(
    Object.keys(request.body.questions.direction.criteria).sort(),
    [...FOUR_DIRECTIONS].sort(),
  );
  assert.deepEqual(Object.keys(request.body.questions), ['direction']);
});

// AC1 (A4)

const OBJECTIVE_INSTRUCTIONS =
  "Choose the snake's next move. The objective is to eat the mouse as often as possible " +
  'without losing the life. snakeParts lists every part of the snake as "x,y dx,dy", the ' +
  'head first and the tail last; dx,dy is the offset from the head, dx the columns to the ' +
  'right (negative means left) and dy the rows down (negative means up). mouseFromHead gives ' +
  'where the mouse is from the head in the same terms. poison is the cell of the red ' +
  'poisonous mouse, null when there is none, and poisonFromHead gives where it is from the ' +
  'head in the same terms; eating it ends the life. The moves field gives each direction: ' +
  'result free is safe, wall and body end the life, poison means the move enters the ' +
  'poisonous mouse and ends the life, trap leads into an area closed by the ' +
  'body and smaller than the snake, where the snake bites itself later, and reverse is ' +
  'ignored; reachableCells is the number of cells the head can still reach after the move. ' +
  'Choose the move with result free and closer true that has the smallest distanceToMouse. ' +
  'If no free move is closer, choose the free move with the smallest distanceToMouse. Never ' +
  'choose wall, body, poison or trap.';

const MOVE_CRITERIA = {
  up: 'Move the snake one cell up: y decreases, x stays the same.',
  down: 'Move the snake one cell down: y increases, x stays the same.',
  left: 'Move the snake one cell left: x decreases, y stays the same.',
  right: 'Move the snake one cell right: x increases, y stays the same.',
};

test('the question states the objective, how to read snakeParts and mouseFromHead, and the move rule', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('down')));

  await resultOf(clientFor(server.baseUrl));

  assert.equal(server.requests.length, 1);
  assert.deepEqual(server.requests[0].body.questions, {
    direction: { type: 'choice', instructions: OBJECTIVE_INSTRUCTIONS, criteria: MOVE_CRITERIA },
  });
});

test('uses the default base URL, model and manual redirects without any network', async () => {
  const { fetch, calls } = recordingFetch(() => jsonResponse(validAnswer('up')));
  const client = createJevClient({ env: { JEV_MAF_LAB: FAKE_KEY }, fetch });

  await resultOf(client);

  assert.equal(DEFAULT_BASE_URL, 'https://api.typesafe.ai');
  assert.equal(DEFAULT_MODEL, 'jev-latest');
  assert.equal(DEFAULT_TIMEOUT_MS, 1000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(JSON.parse(calls[0].init.body).model, 'jev-latest');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(calls[0].init.method, 'POST');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test('joins the endpoint to a base URL with trailing slashes without a double slash', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));

  await resultOf(clientFor(`${server.baseUrl}///`));

  assert.deepEqual(server.requests.map((request) => request.path), ['/v1/systemone']);
});

test('keeps a path prefix of the base URL', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));

  await resultOf(clientFor(`${server.baseUrl}/typesafe/`));

  assert.deepEqual(server.requests.map((request) => request.path), [
    '/typesafe/v1/systemone',
  ]);
});

test('reads the key on every call', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));
  const env = {};
  const client = createJevClient({ env, baseUrl: server.baseUrl });

  const first = await resultOf(client);
  assert.equal(server.requests.length, 0);
  env.JEV_MAF_LAB = SECOND_FAKE_KEY;
  const second = await resultOf(client);

  assert.deepEqual(first, { ok: false, reason: 'missing-key' });
  assert.equal(second.ok, true);
  assert.equal(server.requests.length, 1);
  assert.equal(server.requests[0].headers.authorization, `Bearer ${SECOND_FAKE_KEY}`);
});

// AC3 success

for (const direction of FOUR_DIRECTIONS) {
  test(`returns the chosen direction ${direction} with confidence, model and usage`, async (t) => {
    const server = await startFakeServer(t, sendJson(200, validAnswer(direction)));

    const result = await resultOf(clientFor(server.baseUrl));

    assert.deepEqual(result, {
      ok: true,
      direction,
      confidence: 0.75,
      model: 'jev-test-model',
      usage: { inputTokens: 12, outputTokens: 3 },
    });
  });
}

// AC3 failures

test('missing key gives missing-key and sends no request', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));

  const absent = await resultOf(createJevClient({ env: {}, baseUrl: server.baseUrl }));
  const empty = await resultOf(
    createJevClient({ env: { JEV_MAF_LAB: '' }, baseUrl: server.baseUrl }),
  );

  assert.deepEqual(absent, { ok: false, reason: 'missing-key' });
  assert.deepEqual(empty, { ok: false, reason: 'missing-key' });
  assert.equal(server.requests.length, 0);
});

test('invalid state gives invalid-state and sends no request', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));
  const circular = {};
  circular.self = circular;

  for (const state of [circular, { big: 1n }, undefined]) {
    const result = await resultOf(clientFor(server.baseUrl), state);
    assert.deepEqual(result, { ok: false, reason: 'invalid-state' });
  }
  assert.equal(server.requests.length, 0);
});

for (const status of [401, 422, 429, 500, 529]) {
  test(`status ${status} gives http-error with that status`, async (t) => {
    const server = await startFakeServer(t, sendJson(status, { detail: VENDOR_TEXT }));

    const result = await resultOf(clientFor(server.baseUrl));

    assert.deepEqual(result, { ok: false, reason: 'http-error', status });
    assert.equal(server.requests.length, 1);
  });
}

test('redirect 307 gives http-error and is not followed', async (t) => {
  const server = await startFakeServer(t, (_request, response) => {
    response.writeHead(307, { Location: '/elsewhere' });
    response.end();
  });

  const result = await resultOf(clientFor(server.baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'http-error', status: 307 });
  assert.equal(server.requests.length, 1);
});

const invalidAnswers = [
  ['choice stay', withAnswer((a) => (a.answers.direction.choice = 'stay'))],
  ['choice UP', withAnswer((a) => (a.answers.direction.choice = 'UP'))],
  ['choice toString', withAnswer((a) => (a.answers.direction.choice = 'toString'))],
  ['choice constructor', withAnswer((a) => (a.answers.direction.choice = 'constructor'))],
  ['missing choice', withAnswer((a) => delete a.answers.direction.choice)],
  ['missing answer', withAnswer((a) => delete a.answers.direction)],
  ['different type', withAnswer((a) => (a.answers.direction.type = 'text'))],
  ['answers null', withAnswer((a) => (a.answers = null))],
  ['missing usage', withAnswer((a) => delete a.usage)],
  ['non-integer usage', withAnswer((a) => (a.usage.input_tokens = 1.5))],
  ['missing output tokens', withAnswer((a) => delete a.usage.output_tokens)],
  ['non-numeric confidence', withAnswer((a) => (a.answers.direction.confidence = 'high'))],
  ['null confidence', withAnswer((a) => (a.answers.direction.confidence = null))],
  [
    'infinite confidence',
    '{"model":"jev-test-model","answers":{"direction":{"type":"choice","choice":"up","confidence":1e999}},"usage":{"input_tokens":12,"output_tokens":3}}',
  ],
  ['empty model', withAnswer((a) => (a.model = ''))],
  ['missing model', withAnswer((a) => delete a.model)],
  ['null body', null],
  ['array body', []],
  ['non-JSON body', 'this is not json'],
];

for (const [name, payload] of invalidAnswers) {
  test(`2xx answer with ${name} gives invalid-answer`, async (t) => {
    const server = await startFakeServer(t, sendJson(200, payload));

    const result = await resultOf(clientFor(server.baseUrl));

    assert.deepEqual(result, { ok: false, reason: 'invalid-answer' });
  });
}

test('timeout when the server never answers', { timeout: TEST_BOUND_MS }, async (t) => {
  const server = await startFakeServer(t, () => {});

  const result = await resultOf(clientFor(server.baseUrl, { timeoutMs: TIMEOUT_MS }));

  assert.deepEqual(result, { ok: false, reason: 'timeout' });
  assert.ok(!JSON.stringify(result).includes(FAKE_KEY));
  assert.equal(server.requests.length, 1);
});

test('timeout when 200 headers arrive and the body stalls', { timeout: TEST_BOUND_MS }, async (t) => {
  const server = await startFakeServer(t, (_request, response) => {
    response.writeHead(200, { 'Content-Length': '1000' });
    response.write('{"mod');
  });

  const result = await resultOf(clientFor(server.baseUrl, { timeoutMs: TIMEOUT_MS }));

  assert.deepEqual(result, { ok: false, reason: 'timeout' });
});

for (const status of [500, 307]) {
  test(`non-2xx ${status} body is not read: a stalled body still gives http-error`, { timeout: TEST_BOUND_MS }, async (t) => {
    const server = await startFakeServer(t, (_request, response) => {
      response.writeHead(status, { 'Content-Length': '1000', Location: '/x' });
      response.write('partial');
    });

    const result = await resultOf(clientFor(server.baseUrl, { timeoutMs: TIMEOUT_MS }));

    assert.deepEqual(result, { ok: false, reason: 'http-error', status });
  });
}

test('304 without a body gives http-error without rejecting', async (t) => {
  const server = await startFakeServer(t, (_request, response) => {
    response.statusCode = 304;
    response.end();
  });

  const result = await resultOf(clientFor(server.baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'http-error', status: 304 });
});

test('500 followed by a connection reset gives http-error without rejecting', async (t) => {
  const server = await startFakeServer(t, (request, response) => {
    response.writeHead(500, { 'Content-Length': '1000' });
    response.write('partial');
    setImmediate(() => request.socket.destroy());
  });

  const result = await resultOf(clientFor(server.baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'http-error', status: 500 });
});

test('closed port gives network-error', async () => {
  const { baseUrl } = await closedPortBaseUrl();

  const result = await resultOf(clientFor(baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'network-error' });
});

test('connection reset mid-body gives network-error', async (t) => {
  const server = await startFakeServer(t, (request, response) => {
    response.writeHead(200, { 'Content-Length': '1000' });
    response.write('{"mod');
    setImmediate(() => request.socket.destroy());
  });

  const result = await resultOf(clientFor(server.baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'network-error' });
});

test('failure reasons are distinct and no failure carries a direction', async (t) => {
  const okServer = await startFakeServer(t, sendJson(200, validAnswer('up')));
  const errorServer = await startFakeServer(t, sendJson(500, {}));
  const garbageServer = await startFakeServer(t, sendJson(200, 'garbage'));
  const closed = await closedPortBaseUrl();
  const circular = {};
  circular.self = circular;

  const results = [
    await resultOf(createJevClient({ env: {}, baseUrl: okServer.baseUrl })),
    await resultOf(clientFor(okServer.baseUrl), circular),
    await resultOf(clientFor(errorServer.baseUrl)),
    await resultOf(clientFor(garbageServer.baseUrl)),
    await resultOf(clientFor(closed.baseUrl)),
  ];

  assert.deepEqual(
    results.map((result) => result.reason),
    ['missing-key', 'invalid-state', 'http-error', 'invalid-answer', 'network-error'],
  );
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.ok(!('direction' in result));
  }
});

// C3 constructor validation

const invalidOptions = [
  [{ baseUrl: 'ftp://leak.example.com' }, 'baseUrl must be an absolute http or https URL string', 'leak.example.com'],
  [{ baseUrl: 'not a url' }, 'baseUrl must be an absolute http or https URL string', 'not a url'],
  [{ baseUrl: 42 }, 'baseUrl must be an absolute http or https URL string', '42'],
  [{ model: '' }, 'model must be a non-empty string', undefined],
  [{ model: 5 }, 'model must be a non-empty string', '5'],
  [{ timeoutMs: 0 }, 'timeoutMs must be an integer from 1 to 2147483647', undefined],
  [{ timeoutMs: 0.5 }, 'timeoutMs must be an integer from 1 to 2147483647', '0.5'],
  [{ timeoutMs: -1 }, 'timeoutMs must be an integer from 1 to 2147483647', '-1'],
  [{ timeoutMs: NaN }, 'timeoutMs must be an integer from 1 to 2147483647', 'NaN'],
  [{ timeoutMs: 2147483648 }, 'timeoutMs must be an integer from 1 to 2147483647', '2147483648'],
  [{ timeoutMs: '10' }, 'timeoutMs must be an integer from 1 to 2147483647', undefined],
  [{ fetch: 'not-a-function' }, 'fetch must be a function', 'not-a-function'],
];

for (const [options, message, rejectedValue] of invalidOptions) {
  test(`constructor rejects ${JSON.stringify(options)} with the fixed message`, () => {
    assert.throws(
      () => createJevClient({ env: {}, ...options }),
      (error) => {
        assert.ok(error instanceof TypeError);
        assert.equal(error.message, message);
        if (rejectedValue !== undefined) assert.ok(!error.message.includes(rejectedValue));
        return true;
      },
    );
  });
}

// C4 and AC4

const rawTextCases = [
  [400, { detail: VENDOR_TEXT }],
  [401, { detail: VENDOR_TEXT }],
  [422, { detail: [{ loc: ['body', VENDOR_TEXT], msg: VENDOR_TEXT, input: VENDOR_TEXT }] }],
  [500, `<html><body>${VENDOR_TEXT}</body></html>`],
];

for (const [status, payload] of rawTextCases) {
  test(`status ${status} with vendor text gives only the fixed http-error shape`, async (t) => {
    const server = await startFakeServer(t, sendJson(status, payload));

    const result = await resultOf(clientFor(server.baseUrl));

    assert.deepEqual(result, { ok: false, reason: 'http-error', status });
    const serialised = JSON.stringify(result);
    assert.ok(!serialised.includes(VENDOR_TEXT));
    assert.ok(!serialised.includes(LOOPBACK));
    assert.ok(!serialised.includes(String(server.port)));
  });
}

test('closed port gives a fixed result without host, port or system error text', async () => {
  const { baseUrl, port } = await closedPortBaseUrl();

  const result = await resultOf(clientFor(baseUrl));

  assert.deepEqual(result, { ok: false, reason: 'network-error' });
  const serialised = JSON.stringify(result);
  assert.ok(!serialised.includes(LOOPBACK));
  assert.ok(!serialised.includes(String(port)));
  assert.ok(!/ECONNREFUSED|fetch failed/i.test(serialised));
});

test('key with a newline gives network-error without the key', async (t) => {
  const server = await startFakeServer(t, sendJson(200, validAnswer('up')));

  const result = await resultOf(
    createJevClient({ env: { JEV_MAF_LAB: NEWLINE_KEY }, baseUrl: server.baseUrl }),
  );

  assert.deepEqual(result, { ok: false, reason: 'network-error' });
  assert.equal(server.requests.length, 0);
});

test('no outcome contains the key and the module writes nothing to the console', async (t) => {
  const consoleMethods = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
  const spies = consoleMethods.map((method) => t.mock.method(console, method, () => {}));
  const okServer = await startFakeServer(t, sendJson(200, validAnswer('down')));
  const errorServer = await startFakeServer(t, sendJson(500, { detail: FAKE_KEY }));
  const garbageServer = await startFakeServer(t, sendJson(200, FAKE_KEY));
  const closed = await closedPortBaseUrl();
  const circular = {};
  circular.self = circular;
  const keyed = (baseUrl, key = FAKE_KEY) =>
    createJevClient({ env: { JEV_MAF_LAB: key }, baseUrl });

  const results = [
    await resultOf(keyed(okServer.baseUrl)),
    await resultOf(createJevClient({ env: {}, baseUrl: okServer.baseUrl })),
    await resultOf(keyed(okServer.baseUrl), circular),
    await resultOf(keyed(errorServer.baseUrl)),
    await resultOf(keyed(garbageServer.baseUrl)),
    await resultOf(keyed(closed.baseUrl)),
    await resultOf(keyed(okServer.baseUrl, NEWLINE_KEY)),
  ];

  for (const result of results) {
    const serialised = JSON.stringify(result);
    assert.ok(!serialised.includes(FAKE_KEY));
    assert.ok(!serialised.includes('not-real'));
  }
  assert.equal(results.length, 7);
  for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
});

test('logs the request body and the raw answer text without the key', async () => {
  const lines = [];
  const answerText = JSON.stringify(validAnswer('up'));
  const client = createJevClient({
    env: { JEV_MAF_LAB: FAKE_KEY },
    log: (line) => lines.push(line),
    fetch: async () => new Response(answerText, { status: 200 }),
  });

  const result = await client.chooseDirection(STATE);

  assert.equal(result.ok, true);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('jev request: {'));
  assert.ok(lines[0].includes('"questions"'));
  assert.equal(lines[1], `jev response: ${answerText}`);
  assert.ok(lines.every((line) => !line.includes(FAKE_KEY)));
});

test('logs a network failure reason', async () => {
  const lines = [];
  const client = createJevClient({
    env: { JEV_MAF_LAB: FAKE_KEY },
    log: (line) => lines.push(line),
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });

  const result = await client.chooseDirection(STATE);

  assert.deepEqual(result, { ok: false, reason: 'network-error' });
  assert.equal(lines.at(-1), 'jev response: network-error');
});
