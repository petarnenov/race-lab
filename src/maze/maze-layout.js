// The maze as drawn: '#' wall, '=' the door of the chasers' house, '.' pellet, 'o' power pellet,
// 'P' where the player starts, ' ' open floor without a pellet. Row 0 is the top. The row whose ends are
// open is the tunnel: leaving it on one side enters it on the other.
const MAP = Object.freeze([
  '#####################',
  '#o..#...........#..o#',
  '#.#.#.#.##.##.#.#.#.#',
  '#...................#',
  '#.##.#.#######.#.##.#',
  '#....#....#....#....#',
  '####.####.#.####.####',
  '####.#         #.####',
  '####.# ###=### #.####',
  '     . #     # .     ',
  '####.# ####### #.####',
  '####.#         #.####',
  '####.#.#######.#.####',
  '#...................#',
  '#.##.###.###.###.##.#',
  '#..#......P......#..#',
  '##.#.#.#######.#.#.##',
  '#.........#.........#',
  '#.###.###.#.###.###.#',
  '#...................#',
  '#.##.###.#.#.###.##.#',
  '#o.................o#',
  '#####################',
]);

export const MAZE_WIDTH = MAP[0].length;
export const MAZE_HEIGHT = MAP.length;
export const DIRECTIONS = Object.freeze(['up', 'left', 'down', 'right']);
export const OPPOSITE = Object.freeze({ up: 'down', down: 'up', left: 'right', right: 'left' });

export const DELTAS = Object.freeze({
  up: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  down: { x: 0, y: 1 },
  right: { x: 1, y: 0 },
});
const WALL_SYMBOLS = Object.freeze({ '#': '#', '=': '=' });
const PELLET_SYMBOLS = Object.freeze({ '.': '.', o: 'o' });

function findSymbol(symbol) {
  const y = MAP.findIndex((row) => row.includes(symbol));
  return Object.freeze({ x: MAP[y].indexOf(symbol), y });
}

function redraw(symbols) {
  return Object.freeze(MAP.map((row) => [...row].map((symbol) => symbols[symbol] ?? ' ').join('')));
}

export const MAZE_WALLS = redraw(WALL_SYMBOLS);
export const START_PELLETS = redraw(PELLET_SYMBOLS);
export const PLAYER_START = findSymbol('P');
export const HOUSE_DOOR = findSymbol('=');
export const HOUSE_EXIT = Object.freeze({ x: HOUSE_DOOR.x, y: HOUSE_DOOR.y - 1 });
export const HOUSE_CENTER = Object.freeze({ x: HOUSE_DOOR.x, y: HOUSE_DOOR.y + 1 });

// The neighbouring cell in direction; x wraps around, so the tunnel row joins its two ends.
export function step({ x, y }, direction) {
  const delta = DELTAS[direction];
  return { x: (x + delta.x + MAZE_WIDTH) % MAZE_WIDTH, y: y + delta.y };
}

function symbolAt({ x, y }) {
  return MAZE_WALLS[y]?.[x] ?? '#';
}

// Open floor: neither wall nor the house door, which only chasers going home or leaving pass.
export function isOpen(cell) {
  return symbolAt(cell) === ' ';
}

export function isDoor(cell) {
  return symbolAt(cell) === '=';
}

export function sameCell(a, b) {
  return a.x === b.x && a.y === b.y;
}
