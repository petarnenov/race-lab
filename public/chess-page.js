import {
  COLORS,
  agentStatusText,
  applyChessAgentEvent,
  applyChessDecision,
  createChessControls,
  describeGame,
  initialChessAgentView,
  isStartEnabled,
  isStopEnabled,
  markRequested,
  markStartAnswered,
  markStopAnswered,
  markStreamOpen,
  parseChessAgentData,
  parseChessDecisionData,
  parseChessStateData,
} from '/chess-agent-view.js';
import { TAB_SHOWN_EVENT, boardStream, streamWhileShown, tabFromHash } from '/tabs.js';

const BOARD_URL = '/chess/';

const boardFrame = document.getElementById('chess-board');
const statusElement = document.getElementById('chess-status');
const noticeElement = document.getElementById('chess-notice');
const decisionsElement = document.getElementById('chess-decisions');
const newGameButton = document.getElementById('chess-new-game');
const playerElements = Object.fromEntries(COLORS.map((color) => [color, document.getElementById(`chess-${color}-player`)]));
const startButtons = Object.fromEntries(COLORS.map((color) => [color, document.getElementById(`chess-start-${color}`)]));
const stopButtons = Object.fromEntries(COLORS.map((color) => [color, document.getElementById(`chess-stop-${color}`)]));

const controls = createChessControls({ fetch: window.fetch.bind(window) });
let view = initialChessAgentView();

function render() {
  for (const color of COLORS) {
    startButtons[color].disabled = !isStartEnabled(view, color);
    stopButtons[color].disabled = !isStopEnabled(view, color);
    playerElements[color].textContent = agentStatusText(view, color);
  }
  const items = view.lines.map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  });
  decisionsElement.replaceChildren(...items);
}

function update(change) {
  view = change(view);
  render();
}

function showNotice(result) {
  noticeElement.textContent = result.ok || result.notice === null ? '' : result.notice;
}

// The Unity player is loaded the first time the tab is shown, not with the page.
function loadBoardOnce(tab) {
  if (tab === 'chess' && !boardFrame.getAttribute('src')) boardFrame.setAttribute('src', BOARD_URL);
}

function onEvent(parse, apply) {
  return (event) => {
    const parsed = parse(event.data);
    if (parsed.ok) apply(parsed.frame);
  };
}

function openEvents() {
  const events = new EventSource('/api/chess/events');
  events.addEventListener('chess', onEvent(parseChessStateData, (state) => {
    statusElement.textContent = describeGame(state);
  }));
  events.addEventListener('chess-agent', onEvent(parseChessAgentData, (frame) => update((current) => applyChessAgentEvent(current, frame))));
  events.addEventListener('chess-decision', onEvent(parseChessDecisionData, (frame) => update((current) => applyChessDecision(current, frame))));
  events.addEventListener('open', () => update(markStreamOpen));
  events.addEventListener('error', () => {
    statusElement.textContent = 'Disconnected';
  });
  return events;
}

for (const color of COLORS) {
  startButtons[color].addEventListener('click', async () => {
    if (!isStartEnabled(view, color)) return;
    update((current) => markRequested(current, color));
    const answer = await controls.startAgent(color);
    showNotice(answer);
    update((current) => markStartAnswered(current, color, answer));
  });
  stopButtons[color].addEventListener('click', async () => {
    if (!isStopEnabled(view, color)) return;
    update((current) => markRequested(current, color));
    const answer = await controls.stopAgent(color);
    showNotice(answer);
    update((current) => markStopAnswered(current, color, answer));
  });
}

newGameButton.addEventListener('click', async () => {
  showNotice(await controls.newGame());
});

window.addEventListener(TAB_SHOWN_EVENT, (event) => loadBoardOnce(event.detail));
loadBoardOnce(tabFromHash(window.location.hash));
streamWhileShown('chess', openEvents, boardStream(boardFrame));
render();
