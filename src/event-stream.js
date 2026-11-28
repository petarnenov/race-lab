function formatFrame(name, data) {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

function formatState(state) {
  const snake = formatFrame('snake', {
    tick: state.tick,
    status: state.status,
    score: state.score,
    direction: state.direction,
    segments: state.snake,
  });
  const mouse = formatFrame('mouse', {
    tick: state.tick,
    x: state.mouse.x,
    y: state.mouse.y,
  });
  return snake + mouse;
}

function isUnwritable(response) {
  return response.destroyed || response.writableEnded;
}

export function createEventStream() {
  const clients = new Set();
  let closed = false;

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

  function add(response, state) {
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
    send(response, formatState(state));
  }

  function broadcast(state) {
    const text = formatState(state);
    for (const response of [...clients]) {
      send(response, text);
    }
  }

  function broadcastEvent(name, data) {
    const text = formatFrame(name, data);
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
