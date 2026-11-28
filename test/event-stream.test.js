import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { createEventStream } from '../src/event-stream.js';

const BEST_SCORE = 5;

const STATE = {
  status: 'running',
  tick: 3,
  score: 1,
  direction: 'right',
  snake: [
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ],
  mouse: { x: 7, y: 8 },
  poison: null,
};

function fakeResponse() {
  const response = new EventEmitter();
  response.head = null;
  response.writes = [];
  response.destroyed = false;
  response.writableEnded = false;
  response.writeHead = (status, headers) => {
    response.head = { status, headers };
  };
  response.write = (text) => {
    response.writes.push(text);
    return true;
  };
  response.end = () => {
    response.writableEnded = true;
  };
  return response;
}

const SNAKE_FRAME =
  'event: snake\ndata: {"tick":3,"status":"running","score":1,"direction":"right",' +
  '"segments":[{"x":4,"y":5},{"x":3,"y":5}],"bestScore":5}\n\n';
const MOUSE_FRAME = 'event: mouse\ndata: {"tick":3,"x":7,"y":8,"poison":null}\n\n';

test('broadcast writes a snake frame then a mouse frame in SSE format', () => {
  const stream = createEventStream();
  const response = fakeResponse();
  stream.add(response, STATE, BEST_SCORE);

  assert.deepEqual(response.head, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
  assert.equal(response.writes.join(''), SNAKE_FRAME + MOUSE_FRAME);

  stream.broadcast({ ...STATE, tick: 4, mouse: { x: 1, y: 2 } }, BEST_SCORE);

  const sent = response.writes.join('').slice((SNAKE_FRAME + MOUSE_FRAME).length);
  assert.equal(
    sent,
    SNAKE_FRAME.replace('"tick":3', '"tick":4') + 'event: mouse\ndata: {"tick":4,"x":1,"y":2,"poison":null}\n\n',
  );
  assert.equal(stream.size(), 1);
});

test('a client whose response is closed is removed and not written to', () => {
  const stream = createEventStream();
  const closed = fakeResponse();
  const destroyed = fakeResponse();
  const ended = fakeResponse();
  const alive = fakeResponse();
  for (const response of [closed, destroyed, ended, alive]) {
    stream.add(response, STATE, BEST_SCORE);
  }
  assert.equal(stream.size(), 4);

  closed.emit('close');
  assert.equal(stream.size(), 3);
  destroyed.destroyed = true;
  ended.writableEnded = true;
  const writesBefore = [closed, destroyed, ended].map((response) => response.writes.length);

  stream.broadcast({ ...STATE, tick: 4 }, BEST_SCORE);

  assert.deepEqual(
    [closed, destroyed, ended].map((response) => response.writes.length),
    writesBefore,
  );
  assert.equal(alive.writes.length, 2);
  assert.equal(stream.size(), 1);
});

test('a client added after endAll() is ended at once, gets no frame and is not counted', () => {
  const stream = createEventStream();
  stream.endAll();
  const response = fakeResponse();

  stream.add(response, STATE, BEST_SCORE);
  stream.broadcast(STATE, BEST_SCORE);
  stream.broadcastEvent('agent', { run: 1 });

  assert.equal(response.head.status, 200);
  assert.equal(response.writableEnded, true);
  assert.deepEqual(response.writes, []);
  assert.equal(stream.size(), 0);
});

test('broadcastEvent writes one named frame to each client and nothing else', () => {
  const stream = createEventStream();
  const first = fakeResponse();
  const second = fakeResponse();
  stream.add(first, STATE, BEST_SCORE);
  stream.add(second, STATE, BEST_SCORE);
  const initialWrites = first.writes.length;

  stream.broadcastEvent('agent', { run: 1, status: 'started', lives: 2 });

  const expected = 'event: agent\ndata: {"run":1,"status":"started","lives":2}\n\n';
  assert.deepEqual(first.writes.slice(initialWrites), [expected]);
  assert.deepEqual(second.writes.slice(initialWrites), [expected]);
  assert.equal(stream.size(), 2);
});

test('broadcastEvent skips and removes destroyed and ended clients', () => {
  const stream = createEventStream();
  const destroyed = fakeResponse();
  const ended = fakeResponse();
  const alive = fakeResponse();
  for (const response of [destroyed, ended, alive]) {
    stream.add(response, STATE, BEST_SCORE);
  }
  destroyed.destroyed = true;
  ended.writableEnded = true;
  const writesBefore = [destroyed, ended].map((response) => response.writes.length);

  stream.broadcastEvent('decision', { run: 1, seq: 1 });

  assert.deepEqual(
    [destroyed, ended].map((response) => response.writes.length),
    writesBefore,
  );
  assert.equal(alive.writes.at(-1), 'event: decision\ndata: {"run":1,"seq":1}\n\n');
  assert.equal(stream.size(), 1);
});

test('logs each outgoing frame once per broadcast, not once per client', () => {
  const lines = [];
  const stream = createEventStream({ log: (line) => lines.push(line) });
  stream.add(fakeResponse(), STATE, BEST_SCORE);
  stream.add(fakeResponse(), STATE, BEST_SCORE);
  lines.length = 0;

  stream.broadcastEvent('agent', { run: 1 });

  assert.equal(lines.length, 1);
  assert.equal(lines[0], `stream out: ${JSON.stringify('event: agent\ndata: {"run":1}\n\n')}`);
});
