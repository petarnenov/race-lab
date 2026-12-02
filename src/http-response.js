export function sendJson(response, status, body) {
  sendJsonText(response, status, JSON.stringify(body));
}

export function sendJsonText(response, status, text) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  response.end(text);
}

export function isWritable(response) {
  return !response.destroyed && !response.writableEnded;
}
