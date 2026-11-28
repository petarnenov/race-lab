import http from 'node:http';
import { createGame, restartGame, startGame, tick } from './game.js';
import { createEventStream } from './event-stream.js';

function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  response.end(text);
}

function pathOf(url) {
  return url.split('?')[0];
}

export function createGameApp({ tickMs, random, clock }) {
  let state = createGame({ random });
  const stream = createEventStream();

  function onTick() {
    const next = tick(state, { random });
    if (next.tick !== state.tick) {
      state = next;
      stream.broadcast(state);
    }
  }

  function handleRequest(request, response) {
    const path = pathOf(request.url);
    if (request.method === 'GET' && path === '/api/state') {
      sendJson(response, 200, state);
    } else if (request.method === 'GET' && path === '/api/events') {
      stream.add(response, state);
    } else {
      sendJson(response, 404, { error: 'not-found' });
    }
  }

  const server = http.createServer(handleRequest);
  const intervalHandle = clock.setInterval(onTick, tickMs);

  function startNewGame() {
    state = startGame(restartGame({ random }));
    stream.broadcast(state);
    return state;
  }

  function close() {
    clock.clearInterval(intervalHandle);
    stream.endAll();
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return {
    server,
    getState: () => state,
    startNewGame,
    streamClientCount: () => stream.size(),
    close,
  };
}
