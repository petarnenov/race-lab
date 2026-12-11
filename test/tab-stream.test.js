import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TAB_SHOWN_EVENT, streamWhileShown } from '../public/tabs.js';

function fakeWindow(hash) {
  const listeners = new Map();
  return {
    location: { hash },
    addEventListener: (name, listener) => listeners.set(name, listener),
    showTab: (name) => listeners.get(TAB_SHOWN_EVENT)({ detail: name }),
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
