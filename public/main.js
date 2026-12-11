import {
  BOARD_3D_URL,
  CELL_SIZE,
  GRID_SIZE,
  applyMouse,
  applySnake,
  cellsToDraw,
  createControls,
  describeBoardMode,
  describeView,
  directionForKey,
  initialView,
  markConnected,
  markDisconnected,
  parseMouseData,
  parseSnakeData,
} from '/snake-view.js';
import {
  applyAgentEvent,
  applyDecision,
  createAgentControls,
  initialAgentView,
  isStartEnabled,
  isStopEnabled,
  lineTexts,
  markStartAnswered,
  markStartRequested,
  markStopAnswered,
  markStopRequested,
  markStreamError,
  markStreamOpen,
  parseAgentData,
  parseDecisionData,
} from '/agent-view.js';
import { boardStream, streamWhileShown, tabFromHash } from '/tabs.js';

const BOARD_PIXELS = GRID_SIZE * CELL_SIZE;
const COLORS = { board: '#1b2430', grid: '#2a3646', mouse: '#e8a33d', poison: '#e04848', head: '#7ddc7a', body: '#3fa34d' };

const canvas = document.getElementById('board');
const context = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const bestElement = document.getElementById('best');
const statusElement = document.getElementById('status');
const noticeElement = document.getElementById('notice');
const startButton = document.getElementById('start');
const agentButton = document.getElementById('agent');
const stopAgentButton = document.getElementById('stop-agent');
const decisionsElement = document.getElementById('decisions');
const board3dFrame = document.getElementById('board-3d');
const viewModeButton = document.getElementById('view-mode');

const controls = createControls({ fetch: window.fetch.bind(window) });
const agentControls = createAgentControls({ fetch: window.fetch.bind(window) });
let view = initialView();
let agentView = initialAgentView();
let showing3d = true;

function drawBoard() {
  context.fillStyle = COLORS.board;
  context.fillRect(0, 0, BOARD_PIXELS, BOARD_PIXELS);
  context.strokeStyle = COLORS.grid;
  for (let line = 0; line <= GRID_SIZE; line += 1) {
    const offset = line * CELL_SIZE;
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset, BOARD_PIXELS);
    context.moveTo(0, offset);
    context.lineTo(BOARD_PIXELS, offset);
    context.stroke();
  }
}

function render() {
  context.clearRect(0, 0, BOARD_PIXELS, BOARD_PIXELS);
  drawBoard();
  for (const cell of cellsToDraw(view)) {
    context.fillStyle = COLORS[cell.kind];
    context.fillRect(cell.x, cell.y, cell.size, cell.size);
  }
  const { scoreText, bestText, statusText } = describeView(view);
  scoreElement.textContent = scoreText;
  bestElement.textContent = bestText;
  statusElement.textContent = statusText;
}

function update(change) {
  view = change(view);
  render();
}

// The Unity player is loaded the first time the 3D board is shown, not with the page.
function renderBoardMode() {
  const mode = describeBoardMode(showing3d);
  canvas.hidden = mode.canvasHidden;
  board3dFrame.hidden = mode.frameHidden;
  viewModeButton.textContent = mode.buttonText;
  if (showing3d && !board3dFrame.src) board3dFrame.src = BOARD_3D_URL;
}

function renderAgent() {
  agentButton.disabled = !isStartEnabled(agentView);
  stopAgentButton.disabled = !isStopEnabled(agentView);
  const items = lineTexts(agentView).map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  });
  decisionsElement.replaceChildren(...items);
}

function updateAgent(change) {
  agentView = change(agentView);
  renderAgent();
}

function showResult(result) {
  noticeElement.textContent = result.ok || result.notice === null ? '' : result.notice;
}

function onFrame(parse, apply) {
  return (event) => {
    const parsed = parse(event.data);
    if (parsed.ok) {
      update((current) => apply(current, parsed.frame));
    }
  };
}

function onAgentFrame(parse, apply) {
  return (event) => {
    const parsed = parse(event.data);
    if (parsed.ok) {
      updateAgent((current) => apply(current, parsed.frame));
    }
  };
}

function openEvents() {
  const events = new EventSource('/api/events');
  events.addEventListener('snake', onFrame(parseSnakeData, applySnake));
  events.addEventListener('mouse', onFrame(parseMouseData, applyMouse));
  events.addEventListener('agent', onAgentFrame(parseAgentData, applyAgentEvent));
  events.addEventListener('decision', onAgentFrame(parseDecisionData, applyDecision));
  events.addEventListener('open', () => {
    update(markConnected);
    updateAgent(markStreamOpen);
  });
  events.addEventListener('error', () => {
    update(markDisconnected);
    updateAgent(markStreamError);
  });
  return events;
}

window.addEventListener('keydown', async (event) => {
  const direction = directionForKey(event.key);
  if (direction === null || tabFromHash(window.location.hash) === 'maze') {
    return;
  }
  event.preventDefault();
  showResult(await controls.sendDirection(direction));
});

startButton.addEventListener('click', async () => {
  showResult(await controls.startGame());
});

agentButton.addEventListener('click', async () => {
  if (!isStartEnabled(agentView)) {
    return;
  }
  updateAgent(markStartRequested);
  const result = await agentControls.startAgent();
  showResult(result);
  updateAgent((current) => markStartAnswered(current, result));
});

stopAgentButton.addEventListener('click', async () => {
  if (!isStopEnabled(agentView)) {
    return;
  }
  updateAgent(markStopRequested);
  const result = await agentControls.stopAgent();
  showResult(result);
  updateAgent((current) => markStopAnswered(current, result));
});

viewModeButton.addEventListener('click', () => {
  showing3d = !showing3d;
  renderBoardMode();
});

render();
renderAgent();
renderBoardMode();
streamWhileShown('snake', openEvents, boardStream(board3dFrame));
