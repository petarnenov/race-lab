export const GRID_SIZE = 20;
export const CELL_SIZE = 20;

export const NOTICE_TEXT = Object.freeze({
  unreachable: 'Could not reach the game server',
  rejected: 'The game server refused the request',
});

const STATUS_TEXT = Object.freeze({
  ready: 'Press Start to play',
  running: 'Running',
  over: 'Game over',
});
const CONNECTING_TEXT = 'Connecting…';
const DISCONNECTED_TEXT = 'Connection lost, reconnecting…';

const DIRECTION_BY_KEY = Object.freeze({
  ArrowUp: 'up',
  w: 'up',
  W: 'up',
  ArrowDown: 'down',
  s: 'down',
  S: 'down',
  ArrowLeft: 'left',
  a: 'left',
  A: 'left',
  ArrowRight: 'right',
  d: 'right',
  D: 'right',
});

const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);
const HTTP_OK = 200;
const HTTP_CONFLICT = 409;

export const BOARD_3D_URL = '/snake3d/';

// The Snake tab shows either the 3D Unity board or the 2D canvas; the button names the other one.
export function describeBoardMode(showing3d) {
  return { canvasHidden: showing3d, frameHidden: !showing3d, buttonText: showing3d ? 'Show 2D' : 'Show 3D' };
}

export function directionForKey(key) {
  return Object.hasOwn(DIRECTION_BY_KEY, key) ? DIRECTION_BY_KEY[key] : null;
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isGridCoordinate(value) {
  return Number.isInteger(value) && value >= 0 && value < GRID_SIZE;
}

function isCell(value) {
  return (
    typeof value === 'object' && value !== null && isGridCoordinate(value.x) && isGridCoordinate(value.y)
  );
}

function parseJson(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' && value !== null ? value : null;
  } catch {
    return null;
  }
}

function isSnakeFrame(data) {
  return (
    isCount(data.tick) &&
    Object.hasOwn(STATUS_TEXT, data.status) &&
    isCount(data.score) &&
    DIRECTIONS.has(data.direction) &&
    Array.isArray(data.segments) &&
    data.segments.every(isCell) &&
    isCount(data.bestScore)
  );
}

function isMouseFrame(data) {
  return (
    isCount(data.tick) &&
    isGridCoordinate(data.x) &&
    isGridCoordinate(data.y) &&
    Object.hasOwn(data, 'poison') &&
    (data.poison === null || isCell(data.poison))
  );
}

export function parseSnakeData(text) {
  const data = parseJson(text);
  if (data === null || !isSnakeFrame(data)) {
    return { ok: false };
  }
  const segments = data.segments.map(({ x, y }) => ({ x, y }));
  return {
    ok: true,
    frame: {
      tick: data.tick,
      status: data.status,
      score: data.score,
      direction: data.direction,
      segments,
      bestScore: data.bestScore,
    },
  };
}

export function parseMouseData(text) {
  const data = parseJson(text);
  if (data === null || !isMouseFrame(data)) {
    return { ok: false };
  }
  const poison = data.poison === null ? null : { x: data.poison.x, y: data.poison.y };
  return { ok: true, frame: { tick: data.tick, x: data.x, y: data.y, poison } };
}

export function initialView() {
  return { connected: false, status: null, score: 0, bestScore: 0, tick: 0, segments: [], mouse: null, poison: null };
}

export function applySnake(view, frame) {
  return {
    ...view,
    connected: true,
    status: frame.status,
    score: frame.score,
    bestScore: frame.bestScore,
    tick: frame.tick,
    segments: frame.segments,
  };
}

export function applyMouse(view, frame) {
  return { ...view, connected: true, mouse: { x: frame.x, y: frame.y }, poison: frame.poison };
}

export function markDisconnected(view) {
  return { ...view, connected: false };
}

export function markConnected(view) {
  return { ...view, connected: true };
}

function statusTextOf(view) {
  if (view.status === null) {
    return CONNECTING_TEXT;
  }
  return view.connected ? STATUS_TEXT[view.status] : DISCONNECTED_TEXT;
}

export function describeView(view) {
  return {
    scoreText: `Score: ${view.score}`,
    bestText: `Max Score: ${view.bestScore}`,
    statusText: statusTextOf(view),
  };
}

function cellAt(kind, cell) {
  return { kind, x: cell.x * CELL_SIZE, y: cell.y * CELL_SIZE, size: CELL_SIZE };
}

export function cellsToDraw(view) {
  const cells = [];
  if (view.mouse !== null) {
    cells.push(cellAt('mouse', view.mouse));
  }
  if (view.poison !== null) {
    cells.push(cellAt('poison', view.poison));
  }
  view.segments.forEach((segment, index) => {
    cells.push(cellAt(index === 0 ? 'head' : 'body', segment));
  });
  return cells;
}

function noticeFor(response) {
  if (response.status === HTTP_OK) {
    return { ok: true };
  }
  if (response.status === HTTP_CONFLICT) {
    return { ok: false, notice: null };
  }
  return { ok: false, notice: NOTICE_TEXT.rejected };
}

export function createControls({ fetch }) {
  async function post(path, init) {
    try {
      const response = await fetch(path, { method: 'POST', ...init });
      return noticeFor(response);
    } catch {
      return { ok: false, notice: NOTICE_TEXT.unreachable };
    }
  }

  return {
    startGame: () => post('/api/game'),
    sendDirection: (direction) =>
      post('/api/direction', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction }),
      }),
  };
}
