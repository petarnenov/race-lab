import {
  CELL_SIZE,
  GRID_SIZE,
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
} from '/snake-view.js';

const BOARD_PIXELS = GRID_SIZE * CELL_SIZE;
const COLORS = { board: '#1b2430', grid: '#2a3646', mouse: '#e8a33d', head: '#7ddc7a', body: '#3fa34d' };

const canvas = document.getElementById('board');
const context = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const statusElement = document.getElementById('status');
const noticeElement = document.getElementById('notice');
const startButton = document.getElementById('start');

const controls = createControls({ fetch: window.fetch.bind(window) });
let view = initialView();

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
  const { scoreText, statusText } = describeView(view);
  scoreElement.textContent = scoreText;
  statusElement.textContent = statusText;
}

function update(change) {
  view = change(view);
  render();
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

const events = new EventSource('/api/events');
events.addEventListener('snake', onFrame(parseSnakeData, applySnake));
events.addEventListener('mouse', onFrame(parseMouseData, applyMouse));
events.addEventListener('open', () => update(markConnected));
events.addEventListener('error', () => update(markDisconnected));

window.addEventListener('keydown', async (event) => {
  const direction = directionForKey(event.key);
  if (direction === null) {
    return;
  }
  event.preventDefault();
  showResult(await controls.sendDirection(direction));
});

startButton.addEventListener('click', async () => {
  showResult(await controls.startGame());
});

render();
