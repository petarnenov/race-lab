export const TABS = Object.freeze(['snake', 'chess', 'slither', 'maze']);
export const TAB_SHOWN_EVENT = 'race-lab:tab-shown';
// A Unity board asks with BOARD_READY_MESSAGE whether to stream; the page answers with BOARD_STREAM_MESSAGE.
export const BOARD_READY_MESSAGE = 'race-lab:board-ready';
export const BOARD_STREAM_MESSAGE = 'race-lab:board-stream';

export function tabFromHash(hash) {
  const name = hash.replace(/^#/, '');
  return TABS.includes(name) ? name : TABS[0];
}

// Browsers open at most six HTTP/1.1 connections to one server. With the streams of every page and every
// Unity board open, every further request waited for a free connection forever, so a page keeps its
// streams (each made by one of opens) only while its tab is shown.
export function streamWhileShown(tab, ...opens) {
  let sources = [];
  function follow(shownTab) {
    if (shownTab === tab && sources.length === 0) sources = opens.map((open) => open());
    if (shownTab !== tab && sources.length > 0) {
      for (const source of sources) source.close();
      sources = [];
    }
  }
  window.addEventListener(TAB_SHOWN_EVENT, (event) => follow(event.detail));
  follow(tabFromHash(window.location.hash));
}

// The opener of the event stream of the Unity board in frame: the board keeps the stream itself and opens
// or closes it when told. A board that loads later asks, and is told whether its stream is open.
export function boardStream(frame) {
  let open = false;
  const tell = () => frame.contentWindow?.postMessage({ type: BOARD_STREAM_MESSAGE, open }, window.location.origin);
  window.addEventListener('message', (event) => {
    const fromBoard = event.origin === window.location.origin && event.source === frame.contentWindow;
    if (fromBoard && event.data?.type === BOARD_READY_MESSAGE) tell();
  });
  return () => {
    open = true;
    tell();
    return {
      close() {
        open = false;
        tell();
      },
    };
  };
}

function showTab(name) {
  for (const tab of TABS) {
    document.getElementById(`${tab}-tab`).hidden = tab !== name;
  }
  for (const button of document.querySelectorAll('[data-tab]')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === name));
  }
  window.dispatchEvent(new CustomEvent(TAB_SHOWN_EVENT, { detail: name }));
}

if (typeof document !== 'undefined') {
  for (const button of document.querySelectorAll('[data-tab]')) {
    button.addEventListener('click', () => {
      window.location.hash = button.dataset.tab;
    });
  }
  window.addEventListener('hashchange', () => showTab(tabFromHash(window.location.hash)));
  showTab(tabFromHash(window.location.hash));
}
