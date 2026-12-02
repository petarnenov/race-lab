export function formatFrame(name, data) {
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

// A server-sent event stream: every client gets the text written to all of them from the time it joins.
export function createFrameStream({ log = () => {} } = {}) {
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

  // initialText, when not empty, is sent to the new client alone, before any broadcast.
  function add(response, initialText) {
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
    if (initialText) {
      logOutgoing(initialText);
      send(response, initialText);
    }
  }

  function broadcastText(text) {
    logOutgoing(text);
    for (const response of [...clients]) {
      send(response, text);
    }
  }

  function broadcastEvent(name, data) {
    broadcastText(formatFrame(name, data));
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

  return { add, broadcastText, broadcastEvent, size, endAll };
}

export function createEventStream({ log = () => {} } = {}) {
  const frames = createFrameStream({ log });

  return {
    add: (response, state, bestScore) => frames.add(response, formatState(state, bestScore)),
    broadcast: (state, bestScore) => frames.broadcastText(formatState(state, bestScore)),
    broadcastEvent: frames.broadcastEvent,
    size: frames.size,
    endAll: frames.endAll,
  };
}
