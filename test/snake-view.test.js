import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  NOTICE_TEXT,
  describeBoardMode,
  applyMouse,
  applySnake,
  cellsToDraw,
  createControls,
  describeView,
  directionForKey,
  initialView,
  markConnected,
  markDisconnected,
  parseMouseData,
  parseSnakeData,
} from '../public/snake-view.js';

const TEST_OPTIONS = { timeout: 10_000 };
const START_SNAKE = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

function snakeData(overrides = {}) {
  return JSON.stringify({ tick: 0, status: 'running', score: 0, direction: 'right', segments: START_SNAKE, bestScore: 0, ...overrides });
}

function mouseData(overrides = {}) {
  return JSON.stringify({ tick: 0, x: 13, y: 7, poison: null, ...overrides });
}

function viewAfter(snakeText, mouseText) {
  const snake = parseSnakeData(snakeText);
  const mouse = parseMouseData(mouseText);
  assert.equal(snake.ok, true);
  assert.equal(mouse.ok, true);
  return applyMouse(applySnake(initialView(), snake.frame), mouse.frame);
}

function recordingFetch(respond) {
  const calls = [];
  const fetchStub = async (path, init) => {
    calls.push({ path, init });
    return respond();
  };
  return { fetch: fetchStub, calls };
}

test('snake and mouse frames update the view and the cells to draw at their grid positions', TEST_OPTIONS, () => {
  const snake = parseSnakeData(snakeData({ tick: 4, score: 2 }));
  const mouse = parseMouseData(mouseData({ tick: 4, x: 13, y: 7 }));
  const empty = initialView();

  const afterSnake = applySnake(empty, snake.frame);
  const afterBoth = applyMouse(afterSnake, mouse.frame);

  assert.deepEqual(empty, initialView());
  assert.deepEqual(cellsToDraw(afterSnake), [
    { kind: 'head', x: 200, y: 200, size: 20 },
    { kind: 'body', x: 180, y: 200, size: 20 },
    { kind: 'body', x: 160, y: 200, size: 20 },
  ]);
  assert.deepEqual(cellsToDraw(afterBoth), [
    { kind: 'mouse', x: 260, y: 140, size: 20 },
    { kind: 'head', x: 200, y: 200, size: 20 },
    { kind: 'body', x: 180, y: 200, size: 20 },
    { kind: 'body', x: 160, y: 200, size: 20 },
  ]);
  assert.equal(afterBoth.tick, 4);
  assert.equal(afterBoth.score, 2);
  assert.equal(afterBoth.status, 'running');
  assert.deepEqual(cellsToDraw(applyMouse(empty, mouse.frame)), [{ kind: 'mouse', x: 260, y: 140, size: 20 }]);
  assert.deepEqual(cellsToDraw(empty), []);
});

test('describeView shows the score and a fixed status text for each state', TEST_OPTIONS, () => {
  const running = viewAfter(snakeData({ score: 7, bestScore: 9 }), mouseData());
  const cases = [
    { name: 'before the first frame', view: initialView(), scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Connecting…' },
    { name: 'ready', view: viewAfter(snakeData({ status: 'ready' }), mouseData()), scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Press Start to play' },
    { name: 'running', view: running, scoreText: 'Score: 7', bestText: 'Max Score: 9', statusText: 'Running' },
    { name: 'over', view: viewAfter(snakeData({ status: 'over', score: 12, bestScore: 12 }), mouseData()), scoreText: 'Score: 12', bestText: 'Max Score: 12', statusText: 'Game over' },
    { name: 'disconnected', view: markDisconnected(running), scoreText: 'Score: 7', bestText: 'Max Score: 9', statusText: 'Connection lost, reconnecting…' },
    { name: 'reconnected', view: markConnected(markDisconnected(running)), scoreText: 'Score: 7', bestText: 'Max Score: 9', statusText: 'Running' },
    { name: 'disconnected before a frame', view: markDisconnected(initialView()), scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Connecting…' },
  ];

  for (const { name, view, scoreText, bestText, statusText } of cases) {
    assert.deepEqual(describeView(view), { scoreText, bestText, statusText }, name);
  }
});

const INVALID_SNAKE_DATA = [
  { name: 'not JSON', text: 'not json' },
  { name: 'empty text', text: '' },
  { name: 'JSON null', text: 'null' },
  { name: 'a JSON number', text: '42' },
  { name: 'a JSON string', text: '"snake"' },
  { name: 'an empty object', text: '{}' },
  { name: 'a negative tick', text: snakeData({ tick: -1 }) },
  { name: 'a fractional tick', text: snakeData({ tick: 1.5 }) },
  { name: 'a string tick', text: snakeData({ tick: '1' }) },
  { name: 'an unknown status', text: snakeData({ status: 'paused' }) },
  { name: 'an inherited status name', text: snakeData({ status: 'constructor' }) },
  { name: 'a negative score', text: snakeData({ score: -1 }) },
  { name: 'a missing bestScore', text: JSON.stringify({ tick: 0, status: 'running', score: 0, direction: 'right', segments: START_SNAKE }) },
  { name: 'a negative bestScore', text: snakeData({ bestScore: -1 }) },
  { name: 'a fractional bestScore', text: snakeData({ bestScore: 1.5 }) },
  { name: 'a string bestScore', text: snakeData({ bestScore: '3' }) },
  { name: 'an unknown direction', text: snakeData({ direction: 'sideways' }) },
  { name: 'segments that are not an array', text: snakeData({ segments: 'abc' }) },
  { name: 'a segment that is null', text: snakeData({ segments: [null] }) },
  { name: 'a segment x past the grid', text: snakeData({ segments: [{ x: 20, y: 0 }] }) },
  { name: 'a negative segment y', text: snakeData({ segments: [{ x: 0, y: -1 }] }) },
  { name: 'a fractional segment x', text: snakeData({ segments: [{ x: 0.5, y: 0 }] }) },
  { name: 'a segment without y', text: snakeData({ segments: [{ x: 0 }] }) },
];

const INVALID_MOUSE_DATA = [
  { name: 'not JSON', text: '{"tick":' },
  { name: 'JSON null', text: 'null' },
  { name: 'an empty object', text: '{}' },
  { name: 'a negative tick', text: mouseData({ tick: -1 }) },
  { name: 'x past the grid', text: mouseData({ x: 20 }) },
  { name: 'a negative y', text: mouseData({ y: -1 }) },
  { name: 'a fractional x', text: mouseData({ x: 1.5 }) },
  { name: 'a string y', text: mouseData({ y: '3' }) },
  { name: 'a missing poison', text: JSON.stringify({ tick: 0, x: 13, y: 7 }) },
  { name: 'a string poison', text: mouseData({ poison: '3,4' }) },
  { name: 'a poison without y', text: mouseData({ poison: { x: 3 } }) },
  { name: 'a poison without x', text: mouseData({ poison: { y: 3 } }) },
  { name: 'a fractional poison x', text: mouseData({ poison: { x: 1.5, y: 3 } }) },
  { name: 'a poison y past the grid', text: mouseData({ poison: { x: 3, y: 20 } }) },
  { name: 'a numeric poison', text: mouseData({ poison: 7 }) },
];

test('invalid frames leave the view unchanged', TEST_OPTIONS, () => {
  const before = viewAfter(snakeData({ tick: 3, score: 1 }), mouseData({ tick: 3 }));
  const snapshot = structuredClone(before);
  let view = before;

  for (const { name, text } of INVALID_SNAKE_DATA) {
    const parsed = parseSnakeData(text);
    assert.deepEqual(parsed, { ok: false }, `snake: ${name}`);
    view = parsed.ok ? applySnake(view, parsed.frame) : view;
  }
  for (const { name, text } of INVALID_MOUSE_DATA) {
    const parsed = parseMouseData(text);
    assert.deepEqual(parsed, { ok: false }, `mouse: ${name}`);
    view = parsed.ok ? applyMouse(view, parsed.frame) : view;
  }

  assert.deepEqual(view, snapshot);
});

test('parseMouseData returns the poison cell without extra fields, or null', TEST_OPTIONS, () => {
  const withPoison = parseMouseData(mouseData({ tick: 6, poison: { x: 2, y: 19, ticksLeft: 9 } }));
  const without = parseMouseData(mouseData({ tick: 6 }));

  assert.deepEqual(withPoison, { ok: true, frame: { tick: 6, x: 13, y: 7, poison: { x: 2, y: 19 } } });
  assert.deepEqual(without, { ok: true, frame: { tick: 6, x: 13, y: 7, poison: null } });
});

test('initialView has no poison', TEST_OPTIONS, () => {
  assert.equal(initialView().poison, null);
});

test('applyMouse sets the poison and a later null frame clears it', TEST_OPTIONS, () => {
  const set = applyMouse(initialView(), parseMouseData(mouseData({ poison: { x: 3, y: 4 } })).frame);
  const cleared = applyMouse(set, parseMouseData(mouseData({ tick: 1, poison: null })).frame);

  assert.deepEqual(set.poison, { x: 3, y: 4 });
  assert.equal(cleared.poison, null);
  assert.deepEqual(cleared.mouse, { x: 13, y: 7 });
});

test('cellsToDraw includes a poison cell at its pixel position and none when the poison is null', TEST_OPTIONS, () => {
  const withPoison = viewAfter(snakeData(), mouseData({ poison: { x: 3, y: 4 } }));
  const withoutPoison = viewAfter(snakeData(), mouseData());

  assert.deepEqual(cellsToDraw(withPoison), [
    { kind: 'mouse', x: 260, y: 140, size: 20 },
    { kind: 'poison', x: 60, y: 80, size: 20 },
    { kind: 'head', x: 200, y: 200, size: 20 },
    { kind: 'body', x: 180, y: 200, size: 20 },
    { kind: 'body', x: 160, y: 200, size: 20 },
  ]);
  assert.equal(cellsToDraw(withoutPoison).some((cell) => cell.kind === 'poison'), false);
  assert.deepEqual(cellsToDraw(applyMouse(initialView(), parseMouseData(mouseData({ poison: { x: 0, y: 0 } })).frame)), [
    { kind: 'mouse', x: 260, y: 140, size: 20 },
    { kind: 'poison', x: 0, y: 0, size: 20 },
  ]);
});

test('a tick-0 frame after a higher tick replaces the view', TEST_OPTIONS, () => {
  const advanced = [{ x: 14, y: 12 }, { x: 13, y: 12 }, { x: 12, y: 12 }, { x: 11, y: 12 }, { x: 10, y: 12 }];
  const late = viewAfter(
    snakeData({ tick: 9, score: 3, direction: 'down', segments: advanced }),
    mouseData({ tick: 9, x: 2, y: 3 }),
  );
  const restartSnake = parseSnakeData(snakeData({ tick: 0, status: 'running', score: 0 }));
  const restartMouse = parseMouseData(mouseData({ tick: 0, x: 13, y: 7 }));

  const restarted = applyMouse(applySnake(late, restartSnake.frame), restartMouse.frame);

  assert.equal(late.tick, 9);
  assert.equal(restarted.tick, 0);
  assert.equal(restarted.score, 0);
  assert.deepEqual(restarted.segments, START_SNAKE);
  assert.deepEqual(restarted.mouse, { x: 13, y: 7 });
  assert.deepEqual(describeView(restarted), { scoreText: 'Score: 0', bestText: 'Max Score: 0', statusText: 'Running' });
  assert.equal(cellsToDraw(restarted).length, 4);
});

test('initialView starts with a bestScore of 0 and describeView shows it as Max Score: 0', TEST_OPTIONS, () => {
  assert.equal(initialView().bestScore, 0);
  assert.equal(describeView(initialView()).bestText, 'Max Score: 0');
});

test('a valid snake frame carries bestScore into the parsed frame and the view', TEST_OPTIONS, () => {
  const parsed = parseSnakeData(snakeData({ tick: 2, score: 1, bestScore: 4 }));

  assert.equal(parsed.ok, true);
  assert.equal(parsed.frame.bestScore, 4);
  assert.equal(applySnake(initialView(), parsed.frame).bestScore, 4);
});

test('applySnake shows a lower bestScore as sent, as after a server restart', TEST_OPTIONS, () => {
  const high = viewAfter(snakeData({ tick: 5, score: 6, bestScore: 6 }), mouseData({ tick: 5 }));
  const lower = parseSnakeData(snakeData({ tick: 0, score: 0, bestScore: 0 }));

  const afterRestart = applySnake(high, lower.frame);

  assert.equal(high.bestScore, 6);
  assert.equal(afterRestart.bestScore, 0);
  assert.equal(describeView(afterRestart).bestText, 'Max Score: 0');
});

const KEY_TABLE = [
  ['ArrowUp', 'up'],
  ['w', 'up'],
  ['W', 'up'],
  ['ArrowDown', 'down'],
  ['s', 'down'],
  ['S', 'down'],
  ['ArrowLeft', 'left'],
  ['a', 'left'],
  ['A', 'left'],
  ['ArrowRight', 'right'],
  ['d', 'right'],
  ['D', 'right'],
];
const UNMAPPED_KEYS = ['Enter', ' ', 'Escape', 'x', 'ArrowUpp', 'arrowup', '', 'constructor', '__proto__', 'toString', undefined, null];

test('arrow keys and W/A/S/D map to the matching direction and other keys to none', TEST_OPTIONS, () => {
  for (const [key, direction] of KEY_TABLE) {
    assert.equal(directionForKey(key), direction, key);
  }
  for (const key of UNMAPPED_KEYS) {
    assert.equal(directionForKey(key), null, String(key));
  }
});

test('sendDirection posts the direction as JSON to /api/direction', TEST_OPTIONS, async () => {
  const { fetch, calls } = recordingFetch(() => ({ status: 200 }));
  const controls = createControls({ fetch });

  const results = [await controls.sendDirection('left'), await controls.sendDirection('up')];

  assert.deepEqual(results, [{ ok: true }, { ok: true }]);
  assert.deepEqual(calls, [
    {
      path: '/api/direction',
      init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"direction":"left"}' },
    },
    {
      path: '/api/direction',
      init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"direction":"up"}' },
    },
  ]);
});

test('startGame posts to /api/game', TEST_OPTIONS, async () => {
  const { fetch, calls } = recordingFetch(() => ({ status: 200 }));
  const controls = createControls({ fetch });

  const result = await controls.startGame();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls, [{ path: '/api/game', init: { method: 'POST' } }]);
});

function econnrefusedFailure() {
  return new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:43211') });
}

const RAW_BODY_TEXT = 'Internal Server Error: ENOENT: no such file or directory, open /srv/race-lab/public/index.html';

test('control failures resolve a fixed notice and never the error or body text', TEST_OPTIONS, async () => {
  const rawResponse = (status) => ({
    status,
    text: async () => RAW_BODY_TEXT,
    json: async () => ({ error: RAW_BODY_TEXT }),
    body: RAW_BODY_TEXT,
  });
  const outcomes = [
    { name: '409 is a normal key before start', respond: () => rawResponse(409), expected: { ok: false, notice: null } },
    { name: '400', respond: () => rawResponse(400), expected: { ok: false, notice: NOTICE_TEXT.rejected } },
    { name: '404', respond: () => rawResponse(404), expected: { ok: false, notice: NOTICE_TEXT.rejected } },
    { name: '413', respond: () => rawResponse(413), expected: { ok: false, notice: NOTICE_TEXT.rejected } },
    { name: '500 with a raw text body', respond: () => rawResponse(500), expected: { ok: false, notice: NOTICE_TEXT.rejected } },
    {
      name: 'fetch failed with an ECONNREFUSED cause',
      respond: () => {
        throw econnrefusedFailure();
      },
      expected: { ok: false, notice: NOTICE_TEXT.unreachable },
    },
  ];

  assert.equal(NOTICE_TEXT.unreachable, 'Could not reach the game server');
  assert.equal(NOTICE_TEXT.rejected, 'The game server refused the request');
  for (const { name, respond, expected } of outcomes) {
    const controls = createControls({ fetch: recordingFetch(respond).fetch });
    for (const [action, result] of [
      ['startGame', await controls.startGame()],
      ['sendDirection', await controls.sendDirection('up')],
    ]) {
      assert.deepEqual(result, expected, `${action}: ${name}`);
      const visible = JSON.stringify(result);
      for (const rawText of ['fetch failed', 'ECONNREFUSED', '127.0.0.1', 'ENOENT', 'Internal Server Error', '/srv/race-lab']) {
        assert.ok(!visible.includes(rawText), `${action}: ${name}: result has ${rawText}`);
      }
    }
  }
});

test('describeBoardMode shows the 3D board or the 2D canvas and names the other one on the button', () => {
  assert.deepEqual(describeBoardMode(true), { canvasHidden: true, frameHidden: false, buttonText: 'Show 2D' });
  assert.deepEqual(describeBoardMode(false), { canvasHidden: false, frameHidden: true, buttonText: 'Show 3D' });
});
