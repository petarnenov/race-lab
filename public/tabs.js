export const TABS = Object.freeze(['snake', 'chess', 'slither']);
export const TAB_SHOWN_EVENT = 'race-lab:tab-shown';

export function tabFromHash(hash) {
  const name = hash.replace(/^#/, '');
  return TABS.includes(name) ? name : TABS[0];
}

// Browsers open at most six HTTP/1.1 connections to one server and every Unity board keeps an event
// stream of its own. With the streams of all three pages open too, every further request waited for a
// free connection forever, so a page keeps its stream (made by open) only while its tab is shown.
export function streamWhileShown(tab, open) {
  let source = null;
  function follow(shownTab) {
    if (shownTab === tab && source === null) source = open();
    if (shownTab !== tab && source !== null) {
      source.close();
      source = null;
    }
  }
  window.addEventListener(TAB_SHOWN_EVENT, (event) => follow(event.detail));
  follow(tabFromHash(window.location.hash));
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
