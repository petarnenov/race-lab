import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE_URL = 'http://127.0.0.1:3000';

const REVERSE = Object.freeze({ up: 'down', down: 'up', left: 'right', right: 'left' });

class PlayFailure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function isHorizontal(direction) {
  return direction === 'left' || direction === 'right';
}

function towardMouse(head, mouse) {
  const moves = [];
  if (mouse.x !== head.x) {
    moves.push(mouse.x > head.x ? 'right' : 'left');
  }
  if (mouse.y !== head.y) {
    moves.push(mouse.y > head.y ? 'down' : 'up');
  }
  return moves;
}

function turnAside(head, direction) {
  if (isHorizontal(direction)) {
    return head.y > 0 ? 'up' : 'down';
  }
  return head.x > 0 ? 'left' : 'right';
}

export function chooseDirection(snakeFrame, mouseFrame, { score, startScore }) {
  const current = snakeFrame.direction;
  if (score > startScore) {
    return current;
  }
  const head = snakeFrame.segments[0];
  const moves = towardMouse(head, mouseFrame);
  if (moves.length === 0) {
    return current;
  }
  return moves.find((move) => move !== REVERSE[current]) ?? turnAside(head, current);
}

function parseFrame(block) {
  const lines = block.split('\n');
  const event = lines.find((line) => line.startsWith('event: '));
  const data = lines.find((line) => line.startsWith('data: '));
  if (!event || !data) {
    throw new PlayFailure('bad-response');
  }
  return { event: event.slice('event: '.length), data: parseFrameData(data.slice('data: '.length)) };
}

function parseFrameData(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PlayFailure('bad-response');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PlayFailure('bad-response');
  }
  return value;
}

async function* readChunks(body) {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of body) {
      yield decoder.decode(chunk, { stream: true });
    }
  } catch {
    return;
  }
}

async function* readFrames(body) {
  let buffer = '';
  for await (const text of readChunks(body)) {
    buffer += text;
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      yield parseFrame(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
  }
}

async function send(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new PlayFailure('unreachable');
  }
}

async function openStream(baseUrl, signal) {
  const response = await send(new URL('/api/events', baseUrl), { signal });
  if (response.status !== 200 || !response.body) {
    throw new PlayFailure('bad-response');
  }
  return response.body;
}

async function requestNewGame(baseUrl) {
  const response = await send(new URL('/api/game', baseUrl), { method: 'POST' });
  await response.arrayBuffer();
  if (response.status !== 200) {
    throw new PlayFailure('bad-response');
  }
}

async function requestDirection(baseUrl, direction) {
  const response = await send(new URL('/api/direction', baseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direction }),
  });
  await response.arrayBuffer();
  if (response.status !== 200 && response.status !== 409) {
    throw new PlayFailure('bad-response');
  }
}

function isNewGameStart(snakeFrame) {
  return snakeFrame.status === 'running' && snakeFrame.tick === 0;
}

async function playFrames(frames, baseUrl) {
  let phase = 'connecting';
  let snakeFrame = null;
  let startScore = 0;
  for await (const { event, data } of frames) {
    if (event === 'snake') {
      snakeFrame = data;
      if (phase === 'playing' && data.status === 'over') {
        return data;
      }
    } else if (phase === 'connecting') {
      await requestNewGame(baseUrl);
      phase = 'waiting';
    } else if (phase === 'waiting') {
      if (isNewGameStart(snakeFrame)) {
        startScore = snakeFrame.score;
        phase = 'playing';
      }
    } else if (snakeFrame.status === 'running') {
      const direction = chooseDirection(snakeFrame, data, { score: snakeFrame.score, startScore });
      if (direction !== snakeFrame.direction) {
        await requestDirection(baseUrl, direction);
      }
    }
  }
  throw new PlayFailure('stream-ended');
}

export async function playGame({ baseUrl, log }) {
  const controller = new AbortController();
  try {
    const body = await openStream(baseUrl, controller.signal);
    const finalFrame = await playFrames(readFrames(body), baseUrl);
    log(`game over: score ${finalFrame.score}`);
    return finalFrame;
  } finally {
    controller.abort();
  }
}

export async function runCli({ env, log }) {
  const baseUrl = env.BASE_URL ?? DEFAULT_BASE_URL;
  try {
    await playGame({ baseUrl, log });
    return 0;
  } catch (error) {
    if (!(error instanceof PlayFailure)) {
      throw error;
    }
    log(`Could not play: ${error.code}`);
    return 1;
  }
}

function isThisModule(path) {
  try {
    return realpathSync(path) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

function isDirectExecution() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return isThisModule(entry) || isThisModule(`${entry}.js`);
}

if (isDirectExecution()) {
  process.exitCode = await runCli({ env: process.env, log: console.log });
}
