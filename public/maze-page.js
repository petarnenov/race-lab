import {
  BOARD_URL,
  MAZE_TAB,
  applyAgentEvent,
  applyDecision,
  applyLayout,
  applyMaze,
  createMazeControls,
  describeHud,
  directionForKey,
  initialAgentLog,
  initialView,
  isPlayEnabled,
  isStopEnabled,
  markConnected,
  markDisconnected,
  markRequested,
  markStartAnswered,
  markStopAnswered,
  markStreamOpen,
  noticeFor,
  parseAgentData,
  parseDecisionData,
  parseLayoutData,
  parseMazeData,
} from '/maze-view.js';
import { TAB_SHOWN_EVENT, boardStream, streamWhileShown, tabFromHash } from '/tabs.js';

const boardFrame = document.getElementById('maze-board');
const scoreElement = document.getElementById('maze-score');
const bestElement = document.getElementById('maze-best');
const livesElement = document.getElementById('maze-lives');
const levelElement = document.getElementById('maze-level');
const statusElement = document.getElementById('maze-status');
const noticeElement = document.getElementById('maze-notice');
const decisionsElement = document.getElementById('maze-decisions');
const startButton = document.getElementById('maze-start');
const jevButton = document.getElementById('maze-jev');
const stopJevButton = document.getElementById('maze-stop-jev');
const fullscreenButton = document.getElementById('maze-fullscreen');

const controls = createMazeControls({ fetch: window.fetch.bind(window) });
let view = initialView();
let agentLog = initialAgentLog();

function renderHud() {
  const hud = describeHud(view);
  scoreElement.textContent = hud.scoreText;
  bestElement.textContent = hud.bestText;
  livesElement.textContent = hud.livesText;
  levelElement.textContent = hud.levelText;
  statusElement.textContent = hud.statusText;
}

function renderAgent() {
  jevButton.disabled = !isPlayEnabled(agentLog);
  stopJevButton.disabled = !isStopEnabled(agentLog);
  decisionsElement.replaceChildren(...agentLog.lines.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
}

function update(change) {
  view = change(view);
  renderHud();
}

function updateAgent(change) {
  agentLog = change(agentLog);
  renderAgent();
}

function showNotice(result) {
  noticeElement.textContent = noticeFor(result);
}

function onFrame(parse, apply) {
  return (event) => {
    const parsed = parse(event.data);
    if (parsed.ok) apply(parsed.frame);
  };
}

function openEvents() {
  const events = new EventSource('/api/maze/events');
  events.addEventListener('maze-layout', onFrame(parseLayoutData, () => update(applyLayout)));
  events.addEventListener('maze', onFrame(parseMazeData, (frame) => update((current) => applyMaze(current, frame))));
  events.addEventListener('maze-agent', onFrame(parseAgentData, (frame) => updateAgent((current) => applyAgentEvent(current, frame))));
  events.addEventListener('maze-decision', onFrame(parseDecisionData, (frame) => updateAgent((current) => applyDecision(current, frame))));
  events.addEventListener('open', () => {
    update(markConnected);
    updateAgent(markStreamOpen);
  });
  events.addEventListener('error', () => update(markDisconnected));
  return events;
}

window.addEventListener('keydown', async (event) => {
  const tab = tabFromHash(window.location.hash);
  const direction = directionForKey({
    key: event.key,
    withModifier: event.ctrlKey || event.altKey || event.metaKey,
    tab,
    boardFocused: document.activeElement === boardFrame,
  });
  if (direction === null) return;
  event.preventDefault();
  showNotice(await controls.sendDirection(direction));
});

startButton.addEventListener('click', async () => {
  showNotice(await controls.startGame());
});

jevButton.addEventListener('click', async () => {
  if (!isPlayEnabled(agentLog)) return;
  updateAgent(markRequested);
  const result = await controls.startAgent();
  showNotice(result);
  updateAgent((current) => markStartAnswered(current, result));
});

stopJevButton.addEventListener('click', async () => {
  if (!isStopEnabled(agentLog)) return;
  updateAgent(markRequested);
  const result = await controls.stopAgent();
  showNotice(result);
  updateAgent((current) => markStopAnswered(current, result));
});

// The Unity canvas itself goes full screen, so the board renders at the size of the screen; Esc leaves.
fullscreenButton.addEventListener('click', async () => {
  const canvas = boardFrame.contentDocument?.querySelector('canvas') ?? boardFrame;
  try {
    await canvas.requestFullscreen();
    boardFrame.focus();
  } catch {
    noticeElement.textContent = 'Full screen is not available';
  }
});

// The Unity player is loaded the first time the tab is shown, not with the page.
function loadBoardOnce(tab) {
  if (tab === MAZE_TAB && !boardFrame.getAttribute('src')) boardFrame.setAttribute('src', BOARD_URL);
}

window.addEventListener(TAB_SHOWN_EVENT, (event) => loadBoardOnce(event.detail));
loadBoardOnce(tabFromHash(window.location.hash));
streamWhileShown(MAZE_TAB, openEvents, boardStream(boardFrame));
renderHud();
renderAgent();
