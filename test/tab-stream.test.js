import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOARD_READY_MESSAGE, BOARD_STREAM_MESSAGE, TABS, TAB_SHOWN_EVENT, boardStream, streamWhileShown, tabFromHash } from '../public/tabs.js';

const ORIGIN = 'http://race-lab.test';

function fakeWindow(hash) {
  const listeners = new Map();
  return {
    location: { hash, origin: ORIGIN },
    addEventListener: (name, listener) => listeners.set(name, listener),
    showTab: (name) => listeners.get(TAB_SHOWN_EVENT)({ detail: name }),
    receive: (event) => listeners.get('message')(event),
  };
}

function withWindow(window, run) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = window;
  try {
    run();
  } finally {
    if (saved === undefined) delete globalThis.window;
    else Object.defineProperty(globalThis, 'window', saved);
  }
}

function recordingOpen() {
  const sources = [];
  const open = () => {
    const source = { closed: false, close() { this.closed = true; } };
    sources.push(source);
    return source;
  };
  return { sources, open };
}

test('the maze tab follows the other tabs and #maze opens it', () => {
  assert.deepEqual(TABS, ['snake', 'chess', 'slither', 'maze']);
  assert.equal(tabFromHash('#maze'), 'maze');
});

test('streamWhileShown keeps the maze page and board streams open only while the maze tab is shown', () => {
  const window = fakeWindow('#maze');
  const page = recordingOpen();
  const board = recordingOpen();
  withWindow(window, () => streamWhileShown('maze', page.open, board.open));
  assert.deepEqual([...page.sources, ...board.sources].map((source) => source.closed), [false, false]);
  window.showTab('snake');
  assert.deepEqual([...page.sources, ...board.sources].map((source) => source.closed), [true, true]);
});

test('streamWhileShown opens the stream at once when its tab is the one in the address', () => {
  const window = fakeWindow('#chess');
  const { sources, open } = recordingOpen();
  withWindow(window, () => streamWhileShown('chess', open));
  assert.equal(sources.length, 1);
  assert.equal(sources[0].closed, false);
});

test('streamWhileShown opens nothing while another tab is shown', () => {
  const window = fakeWindow('#snake');
  const { sources, open } = recordingOpen();
  withWindow(window, () => streamWhileShown('slither', open));
  window.showTab('chess');
  assert.equal(sources.length, 0);
});

test('streamWhileShown closes the stream when another tab is shown and opens a new one when its tab is back', () => {
  const window = fakeWindow('');
  const { sources, open } = recordingOpen();
  withWindow(window, () => streamWhileShown('snake', open));
  window.showTab('slither');
  assert.equal(sources[0].closed, true);
  window.showTab('snake');
  window.showTab('snake');
  assert.equal(sources.length, 2);
  assert.equal(sources[1].closed, false);
});

test('streamWhileShown opens and closes every stream of its tab together', () => {
  const window = fakeWindow('#chess');
  const page = recordingOpen();
  const board = recordingOpen();
  withWindow(window, () => streamWhileShown('chess', page.open, board.open));
  window.showTab('snake');
  assert.deepEqual([...page.sources, ...board.sources].map((source) => source.closed), [true, true]);
});

function fakeBoardFrame() {
  const told = [];
  const contentWindow = { postMessage: (message, origin) => told.push({ message, origin }) };
  return { told, frame: { contentWindow } };
}

test('boardStream tells the board to open its stream and to close it again', () => {
  const window = fakeWindow('');
  const { told, frame } = fakeBoardFrame();
  withWindow(window, () => {
    const open = boardStream(frame);
    open().close();
  });
  assert.deepEqual(told, [
    { message: { type: BOARD_STREAM_MESSAGE, open: true }, origin: ORIGIN },
    { message: { type: BOARD_STREAM_MESSAGE, open: false }, origin: ORIGIN },
  ]);
});

test('boardStream tells a board that has just loaded whether its stream is open', () => {
  const window = fakeWindow('');
  const { told, frame } = fakeBoardFrame();
  withWindow(window, () => {
    boardStream(frame)();
    window.receive({ origin: ORIGIN, source: frame.contentWindow, data: { type: BOARD_READY_MESSAGE } });
  });
  assert.deepEqual(told.at(-1).message, { type: BOARD_STREAM_MESSAGE, open: true });
  assert.equal(told.length, 2);
});

test('boardStream answers no message from another window or origin', () => {
  const window = fakeWindow('');
  const { told, frame } = fakeBoardFrame();
  withWindow(window, () => {
    boardStream(frame);
    window.receive({ origin: ORIGIN, source: {}, data: { type: BOARD_READY_MESSAGE } });
    window.receive({ origin: 'http://elsewhere.test', source: frame.contentWindow, data: { type: BOARD_READY_MESSAGE } });
  });
  assert.deepEqual(told, []);
});
