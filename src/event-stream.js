function formatFrame(name, data) {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

function poisonCell(poison) {
  return poison ? { x: poison.x, y: poison.y } : null;
}

function formatState(state, bestScore) {
  const snake = formatFrame('snake', {
    tick: state.tick,
    status: state.status,
    score: state.score,
    direction: state.direction,
    segments: state.snake,
    bestScore,
  });
  const mouse = formatFrame('mouse', {
    tick: state.tick,
    x: state.mouse.x,
    y: state.mouse.y,
    poison: poisonCell(state.poison),
  });
  return snake + mouse;
}

function isUnwritable(response) {
  return response.destroyed || response.writableEnded;
}

export function createEventStream({ log = () => {} } = {}) {
  const clients = new Set();
  let closed = false;

  function logOutgoing(text) {
    log(`stream out: ${JSON.stringify(text)}`);
  }

  function remove(response) {
    clients.delete(response);
  }

  function send(response, text) {
    if (isUnwritable(response)) {
      remove(response);
      return;
    }
    response.write(text);
  }

  function add(response, state, bestScore) {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    if (closed) {
      response.end();
      return;
    }
    clients.add(response);
    response.on('close', () => remove(response));
    const text = formatState(state, bestScore);
    logOutgoing(text);
    send(response, text);
  }

  function broadcast(state, bestScore) {
    const text = formatState(state, bestScore);
    logOutgoing(text);
    for (const response of [...clients]) {
      send(response, text);
    }
  }

  function broadcastEvent(name, data) {
    const text = formatFrame(name, data);
    logOutgoing(text);
    for (const response of [...clients]) {
      send(response, text);
    }
  }

  function size() {
    return clients.size;
  }

  function endAll() {
    closed = true;
    for (const response of [...clients]) {
      remove(response);
      response.end();
    }
  }

  return { add, broadcast, broadcastEvent, size, endAll };
}
