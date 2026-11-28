import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';

import { readDirection, readJsonBody } from '../src/request-body.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const LIMIT_BYTES = 1024;
const MAX_YIELD_TURNS = 1000;
const INVALID_BODY = { ok: false, reason: 'invalid-body' };
const BODY_TOO_LARGE = { ok: false, reason: 'body-too-large' };

function resultQueue() {
  const results = [];
  const waiters = [];
  return {
    push(result) {
      const waiter = waiters.shift();
      if (waiter) {
        waiter(result);
      } else {
        results.push(result);
      }
    },
    next() {
      if (results.length > 0) {
        return Promise.resolve(results.shift());
      }
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}

async function startBodyServer(t) {
  const queue = resultQueue();
  const sockets = new Set();
  const requestSeen = resultQueue();
  const server = http.createServer((request, response) => {
    requestSeen.push(request.url);
    readJsonBody(request, { limitBytes: LIMIT_BYTES }).then((result) => {
      queue.push(result);
      if (!response.destroyed) {
        response.end('done');
      }
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(async () => {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  });
  return { port: server.address().port, sockets, nextResult: queue.next, nextRequest: requestSeen.next };
}

function postBody(port, body) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: HOST, port, method: 'POST', path: '/', agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', reject);
    });
    request.end(body);
  });
}

async function untilSocketCount(sockets, expected) {
  for (let turn = 0; turn < MAX_YIELD_TURNS; turn += 1) {
    if (sockets.size === expected) {
      return;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`server socket count did not reach ${expected} in ${MAX_YIELD_TURNS} turns`);
}

function fakeRequest({ complete = false } = {}) {
  const request = new EventEmitter();
  request.complete = complete;
  return request;
}

test('readJsonBody resolves the parsed value of a JSON body', TEST_OPTIONS, async (t) => {
  const { port, nextResult } = await startBodyServer(t);
  const exactlyAtLimit = JSON.stringify({ filler: 'x'.repeat(LIMIT_BYTES - '{"filler":""}'.length) });
  assert.equal(Buffer.byteLength(exactlyAtLimit), LIMIT_BYTES);
  const bodies = [
    { text: '{"direction":"up"}', value: { direction: 'up' } },
    { text: '[1,2]', value: [1, 2] },
    { text: 'null', value: null },
    { text: exactlyAtLimit, value: { filler: 'x'.repeat(LIMIT_BYTES - '{"filler":""}'.length) } },
  ];

  for (const { text, value } of bodies) {
    const status = await postBody(port, text);

    assert.equal(status, 200, text.slice(0, 30));
    assert.deepEqual(await nextResult(), { ok: true, value }, text.slice(0, 30));
  }
});

test('readJsonBody resolves invalid-body for malformed JSON and never rejects', TEST_OPTIONS, async (t) => {
  const { port, nextResult } = await startBodyServer(t);
  const bodies = ['{"direction":', '', 'not json', '{"direction":"up"}}', '\u0000'];

  for (const text of bodies) {
    const status = await postBody(port, text);

    assert.equal(status, 200, JSON.stringify(text));
    assert.deepEqual(await nextResult(), INVALID_BODY, JSON.stringify(text));
  }
});

test('readJsonBody resolves body-too-large above the limit', TEST_OPTIONS, async (t) => {
  const { port, nextResult } = await startBodyServer(t);
  const justOverLimit = `"${'x'.repeat(LIMIT_BYTES - 1)}"`;
  assert.equal(Buffer.byteLength(justOverLimit), LIMIT_BYTES + 1);

  const justOverStatus = await postBody(port, justOverLimit);
  const justOverResult = await nextResult();
  const hugeStatus = await postBody(port, JSON.stringify({ direction: 'x'.repeat(100_000) }));
  const hugeResult = await nextResult();

  assert.equal(justOverStatus, 200);
  assert.deepEqual(justOverResult, BODY_TOO_LARGE);
  assert.equal(hugeStatus, 200);
  assert.deepEqual(hugeResult, BODY_TOO_LARGE);
});

test('readJsonBody resolves invalid-body when the request is aborted', TEST_OPTIONS, async (t) => {
  const { port, sockets, nextRequest, nextResult } = await startBodyServer(t);
  const socket = net.connect({ host: HOST, port });
  t.after(() => socket.destroy());
  await new Promise((resolve, reject) => {
    socket.on('error', reject);
    socket.on('connect', () => {
      socket.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"dir', resolve);
    });
  });
  await nextRequest();

  socket.destroy();
  await untilSocketCount(sockets, 0);

  assert.deepEqual(await nextResult(), INVALID_BODY);
});

test('readJsonBody settles once: a stream error resolves invalid-body and a later end is ignored', TEST_OPTIONS, async () => {
  const request = fakeRequest();
  const pending = readJsonBody(request, { limitBytes: LIMIT_BYTES });

  request.emit('data', Buffer.from('{"a":1}'));
  request.emit('error', new Error('socket hang up'));
  request.emit('end');
  request.emit('close');

  assert.deepEqual(await pending, INVALID_BODY);
});

test('readJsonBody keeps body-too-large when more data and the end follow the limit', TEST_OPTIONS, async () => {
  const request = fakeRequest();
  const pending = readJsonBody(request, { limitBytes: 4 });

  request.emit('data', Buffer.from('12345'));
  request.emit('data', Buffer.from('6'));
  request.emit('end');

  assert.deepEqual(await pending, BODY_TOO_LARGE);
});

test('readJsonBody resolves invalid-body when the request closes before it is complete, without an error', TEST_OPTIONS, async () => {
  const request = fakeRequest({ complete: false });
  const pending = readJsonBody(request, { limitBytes: LIMIT_BYTES });

  request.emit('data', Buffer.from('{"direction":"u'));
  request.emit('close');

  assert.deepEqual(await pending, INVALID_BODY);
});

test('readJsonBody parses a complete body that closes after the end', TEST_OPTIONS, async () => {
  const request = fakeRequest();
  const pending = readJsonBody(request, { limitBytes: LIMIT_BYTES });

  request.emit('data', Buffer.from('{"direction"'));
  request.emit('data', Buffer.from(':"left"}'));
  request.emit('end');
  request.complete = true;
  request.emit('close');

  assert.deepEqual(await pending, { ok: true, value: { direction: 'left' } });
});

test('readDirection accepts only a plain object and passes its direction on', TEST_OPTIONS, () => {
  const accepted = [
    { value: { direction: 'up' }, direction: 'up' },
    { value: {}, direction: undefined },
    { value: { direction: 1 }, direction: 1 },
    { value: { direction: null }, direction: null },
    { value: { direction: 'sideways', extra: true }, direction: 'sideways' },
  ];
  const rejected = [null, 1, 0, 'up', '', true, false, [], [{ direction: 'up' }], undefined];

  for (const { value, direction } of accepted) {
    assert.deepEqual(readDirection(value), { ok: true, direction }, JSON.stringify(value));
  }
  for (const value of rejected) {
    assert.deepEqual(readDirection(value), INVALID_BODY, JSON.stringify(value) ?? 'undefined');
  }
});
