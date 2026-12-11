export const TABS = Object.freeze(['snake', 'chess', 'slither']);
export const TAB_SHOWN_EVENT = 'race-lab:tab-shown';

export function tabFromHash(hash) {
  const name = hash.replace(/^#/, '');
  return TABS.includes(name) ? name : TABS[0];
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
