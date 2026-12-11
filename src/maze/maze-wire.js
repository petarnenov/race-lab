import { MAZE_HEIGHT, MAZE_WALLS, MAZE_WIDTH } from './maze-layout.js';

export function toLayoutFrame(tickMs) {
  return { width: MAZE_WIDTH, height: MAZE_HEIGHT, tickMs, walls: [...MAZE_WALLS] };
}

// The "maze" event: what every client sees of the game after a change.
export function toMazeFrame(state, bestScore) {
  const { x, y, direction } = state.player;
  return {
    tick: state.tick,
    status: state.status,
    level: state.level,
    lives: state.lives,
    score: state.score,
    bestScore,
    pauseTicks: state.pauseTicks,
    frightenedTicks: state.frightenedTicks,
    player: { x, y, direction },
    chasers: state.chasers.map(({ id, x: chaserX, y: chaserY, direction: chaserDirection, mode }) => ({
      id,
      x: chaserX,
      y: chaserY,
      direction: chaserDirection,
      mode,
    })),
    pellets: [...state.pellets],
    events: [...state.events],
  };
}

// The REST answer: the maze event plus the direction the player turns to next.
export function toMazeState(state, bestScore) {
  const frame = toMazeFrame(state, bestScore);
  return { ...frame, player: { ...frame.player, queuedDirection: state.player.queuedDirection } };
}
