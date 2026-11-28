import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FrameError, readFrames } from '../agent/event-frames.js';

const encoder = new TextEncoder();

const SNAKE_TEXT = 'event: snake\ndata: {"tick":1,"label":"é"}\n\n';
const MOUSE_TEXT = 'event: mouse\ndata: {"tick":1,"x":3,"y":4}\n\n';
const SNAKE_FRAME = { event: 'snake', data: { tick: 1, label: 'é' } };
const MOUSE_FRAME = { event: 'mouse', data: { tick: 1, x: 3, y: 4 } };

async function* chunksOf(chunks) {
  for (const chunk of chunks) {
    yield chunk;
  }
}

async function collect(body) {
  const frames = [];
  for await (const frame of readFrames(body)) {
    frames.push(frame);
  }
  return frames;
}

function splitAt(bytes, positions) {
  const bounds = [0, ...positions, bytes.length];
  return bounds.slice(1).map((end, index) => bytes.slice(bounds[index], end));
}

async function failureOf(body) {
  try {
    await collect(body);
  } catch (error) {
    return error;
  }
  return assert.fail('expected readFrames to throw');
}

test('a single chunk with one frame yields its event name and parsed data', async () => {
  const frames = await collect(chunksOf([encoder.encode(MOUSE_TEXT)]));

  assert.deepEqual(frames, [MOUSE_FRAME]);
});

test('several frames in one chunk are yielded in order', async () => {
  const frames = await collect(chunksOf([encoder.encode(SNAKE_TEXT + MOUSE_TEXT)]));

  assert.deepEqual(frames, [SNAKE_FRAME, MOUSE_FRAME]);
});

test('a stream split at every byte position, including inside a multi-byte character, yields the same frames', async () => {
  const bytes = encoder.encode(SNAKE_TEXT + MOUSE_TEXT);

  for (let position = 1; position < bytes.length; position += 1) {
    const frames = await collect(chunksOf(splitAt(bytes, [position])));

    assert.deepEqual(frames, [SNAKE_FRAME, MOUSE_FRAME], `split at ${position}`);
  }
});

test('a stream delivered one byte at a time yields the same frames', async () => {
  const bytes = encoder.encode(SNAKE_TEXT + MOUSE_TEXT);

  const frames = await collect(chunksOf([...bytes].map((byte) => Uint8Array.of(byte))));

  assert.deepEqual(frames, [SNAKE_FRAME, MOUSE_FRAME]);
});

test('a frame is not yielded before its blank line is complete', async () => {
  const bytes = encoder.encode(MOUSE_TEXT);
  const [beforeLastNewline, lastNewline] = splitAt(bytes, [bytes.length - 1]);

  assert.deepEqual(await collect(chunksOf([beforeLastNewline])), []);
  assert.deepEqual(await collect(chunksOf([beforeLastNewline, lastNewline])), [MOUSE_FRAME]);
});

test('an unfinished last frame is dropped when the stream ends', async () => {
  const frames = await collect(chunksOf([encoder.encode(MOUSE_TEXT + 'event: mouse\ndata: {"tick":2}')]));

  assert.deepEqual(frames, [MOUSE_FRAME]);
});

test('an empty stream yields no frames', async () => {
  assert.deepEqual(await collect(chunksOf([])), []);
});

test('lines other than event and data are ignored and the data line may come first', async () => {
  const text = ': comment\nid: 7\ndata: {"a":1}\nevent: note\n\n';

  const frames = await collect(chunksOf([encoder.encode(text)]));

  assert.deepEqual(frames, [{ event: 'note', data: { a: 1 } }]);
});

test('a web ReadableStream body is read like any other byte stream', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(SNAKE_TEXT));
      controller.enqueue(encoder.encode(MOUSE_TEXT));
      controller.close();
    },
  });

  assert.deepEqual(await collect(body), [SNAKE_FRAME, MOUSE_FRAME]);
});

const MALFORMED_FRAMES = [
  ['a frame without an event line', 'data: {"a":1}\n\n'],
  ['a frame without a data line', 'event: snake\n\n'],
  ['an empty frame between two separators', 'event: snake\ndata: {"a":1}\n\n\n\n'],
  ['a data line that is not JSON', 'event: snake\ndata: {not json\n\n'],
  ['data that is a JSON array', 'event: snake\ndata: [1,2]\n\n'],
  ['data that is JSON null', 'event: snake\ndata: null\n\n'],
  ['data that is a JSON number', 'event: snake\ndata: 5\n\n'],
  ['data that is a JSON string', 'event: snake\ndata: "x"\n\n'],
  ['a data field without the space after the colon', 'event: snake\ndata:{"a":1}\n\n'],
];

for (const [name, text] of MALFORMED_FRAMES) {
  test(`${name} throws a FrameError`, async () => {
    const error = await failureOf(chunksOf([encoder.encode(text)]));

    assert.ok(error instanceof FrameError);
    assert.equal(error.name, 'FrameError');
  });
}

test('frames before a malformed frame are still yielded', async () => {
  const yielded = [];
  const reader = readFrames(chunksOf([encoder.encode(MOUSE_TEXT + 'event: mouse\n\n')]));

  await assert.rejects(async () => {
    for await (const frame of reader) {
      yielded.push(frame);
    }
  }, FrameError);

  assert.deepEqual(yielded, [MOUSE_FRAME]);
});

test('a body read error ends the generator with a FrameError that carries no raw text', async () => {
  async function* failingBody() {
    yield encoder.encode(MOUSE_TEXT);
    throw new Error('socket exploded: secret-raw-detail');
  }
  const yielded = [];
  let caught = null;

  try {
    for await (const frame of readFrames(failingBody())) {
      yielded.push(frame);
    }
  } catch (error) {
    caught = error;
  }

  assert.ok(caught instanceof FrameError);
  assert.ok(!caught.message.includes('secret-raw-detail'));
  assert.deepEqual(yielded, [MOUSE_FRAME]);
});
