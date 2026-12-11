import {
  BOARD_URL,
  NAME_KEY,
  PLAYER_KEY,
  appendLine,
  createSlitherControls,
  decisionLine,
  describePlayer,
  isForgotten,
  noticeFor,
  parseAgentData,
  parseDeathData,
  parseDecisionData,
  parseRankingData,
  rankingRows,
  readName,
  readStoredPlayer,
} from '/slither-view.js';
import { TAB_SHOWN_EVENT, tabFromHash } from '/tabs.js';

const boardFrame = document.getElementById('slither-board');
const nameInput = document.getElementById('slither-name');
const statusElement = document.getElementById('slither-status');
const noticeElement = document.getElementById('slither-notice');
const rankingBody = document.getElementById('slither-ranking');
const decisionsElement = document.getElementById('slither-decisions');
const playButton = document.getElementById('slither-play');
const jevButton = document.getElementById('slither-jev');
const stopJevButton = document.getElementById('slither-stop-jev');
const leaveButton = document.getElementById('slither-leave');
const fullscreenButton = document.getElementById('slither-fullscreen');
const resetButton = document.getElementById('slither-reset');

const controls = createSlitherControls({ fetch: window.fetch.bind(window) });
// Every browser tab is its own player, so the player lives in sessionStorage; the name is remembered.
let player = readStoredPlayer(sessionStorage.getItem(PLAYER_KEY));
let agentRunning = false;
let lastScore = null;
let wasReset = false;
let decisionLines = [];

function render() {
  statusElement.textContent = describePlayer({ player, agentRunning, lastScore, wasReset });
  jevButton.disabled = agentRunning;
  stopJevButton.disabled = !agentRunning;
  leaveButton.disabled = player === null;
  decisionsElement.replaceChildren(...decisionLines.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  decisionsElement.scrollTop = decisionsElement.scrollHeight;
}

function showNotice(text) {
  noticeElement.textContent = text;
}

function storePlayer(next) {
  player = next;
  if (next === null) sessionStorage.removeItem(PLAYER_KEY);
  else sessionStorage.setItem(PLAYER_KEY, JSON.stringify(next));
  tellBoard();
}

// The board steers the snake of this player; it asks for the player when it has loaded.
function tellBoard() {
  boardFrame.contentWindow?.postMessage({ type: 'slither-player', ...(player ?? { playerId: '', token: '' }) }, window.location.origin);
}

async function joinAs(name) {
  const joined = await controls.join(name);
  if (!joined.ok) return joined;
  storePlayer({ playerId: joined.answer.playerId, token: joined.answer.token, name });
  return joined;
}

// The player for the name in the box: the stored one when the name is unchanged, else a new one.
async function currentPlayer() {
  const name = readName(nameInput.value);
  if (name === null) return { ok: false, error: 'invalid-name' };
  localStorage.setItem(NAME_KEY, name);
  if (player !== null && player.name !== name) {
    await controls.leave(player);
    storePlayer(null);
  }
  if (player === null) {
    const joined = await joinAs(name);
    if (!joined.ok) return joined;
  }
  return { ok: true };
}

// Runs request for the current player, joining again once when the arena has forgotten the player.
async function forPlayer(request) {
  const ready = await currentPlayer();
  if (!ready.ok) return ready;
  const result = await request(player);
  if (!isForgotten(result)) return result;
  storePlayer(null);
  const joined = await joinAs(player?.name ?? readName(nameInput.value));
  return joined.ok ? request(player) : joined;
}

function report(result, quietErrors = []) {
  showNotice(result.ok || quietErrors.includes(result.error) ? '' : noticeFor(result.error));
  render();
}

playButton.addEventListener('click', async () => {
  if (agentRunning) await forPlayer(controls.stopAgent);
  const result = await forPlayer(controls.spawn);
  if (result.ok || result.error === 'already-playing') {
    lastScore = null;
    wasReset = false;
  }
  report(result, ['already-playing']);
  boardFrame.focus();
});

jevButton.addEventListener('click', async () => {
  const result = await forPlayer(controls.startAgent);
  if (result.ok) {
    agentRunning = true;
    lastScore = null;
    decisionLines = [];
  }
  report(result);
});

stopJevButton.addEventListener('click', async () => {
  const result = await forPlayer(controls.stopAgent);
  agentRunning = false;
  report(result, ['agent-not-running']);
});

leaveButton.addEventListener('click', async () => {
  if (player !== null) await controls.leave(player);
  storePlayer(null);
  agentRunning = false;
  lastScore = null;
  report({ ok: true });
});

// The Unity canvas itself goes full screen, so the board renders at the size of the screen; Esc leaves.
fullscreenButton.addEventListener('click', async () => {
  const canvas = boardFrame.contentDocument?.querySelector('canvas') ?? boardFrame;
  try {
    await canvas.requestFullscreen();
    boardFrame.focus();
  } catch {
    showNotice('Full screen is not available');
  }
});

resetButton.addEventListener('click', async () => {
  if (!window.confirm('Reset the arena for everyone? Every snake leaves it.')) return;
  report(await controls.resetArena());
});

// Only the admin sees the reset button; the server decides who that is.
controls.isAdmin().then((admin) => {
  resetButton.hidden = !admin;
});

function renderRanking(entries) {
  const rows = rankingRows(entries).map((cells) => {
    const row = document.createElement('tr');
    row.replaceChildren(...cells.map((text) => Object.assign(document.createElement('td'), { textContent: text })));
    return row;
  });
  rankingBody.replaceChildren(...rows);
}

function onEvent(parse, apply) {
  return (event) => {
    const parsed = parse(event.data);
    if (parsed.ok) apply(parsed.frame);
  };
}

const isMine = (frame) => player !== null && frame.playerId === player.playerId;

const events = new EventSource('/api/slither/events');
events.addEventListener('slither-ranking', onEvent(parseRankingData, (frame) => renderRanking(frame.entries)));
events.addEventListener('slither-reset', () => {
  if (player !== null && !agentRunning) wasReset = true;
  lastScore = null;
  render();
});
events.addEventListener('slither-death', onEvent(parseDeathData, (frame) => {
  if (!isMine(frame)) return;
  lastScore = agentRunning ? null : frame.score;
  if (agentRunning) decisionLines = appendLine(decisionLines, `-- died with ${frame.score} points`);
  render();
}));
events.addEventListener('slither-agent', onEvent(parseAgentData, (frame) => {
  if (!isMine(frame)) return;
  agentRunning = frame.status === 'started';
  render();
}));
events.addEventListener('slither-decision', onEvent(parseDecisionData, (frame) => {
  if (!isMine(frame)) return;
  decisionLines = appendLine(decisionLines, decisionLine(frame));
  render();
}));
events.addEventListener('error', () => showNotice('Connection lost, reconnecting…'));
events.addEventListener('open', () => showNotice(''));

window.addEventListener('message', (event) => {
  if (event.origin === window.location.origin && event.data?.type === 'slither-board-ready') tellBoard();
});

// The Unity player is loaded the first time the tab is shown, not with the page.
function loadBoardOnce(tab) {
  if (tab === 'slither' && !boardFrame.getAttribute('src')) boardFrame.setAttribute('src', BOARD_URL);
}

nameInput.value = player?.name ?? localStorage.getItem(NAME_KEY) ?? '';
window.addEventListener(TAB_SHOWN_EVENT, (event) => loadBoardOnce(event.detail));
loadBoardOnce(tabFromHash(window.location.hash));
render();
