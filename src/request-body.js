const INVALID_BODY = Object.freeze({ ok: false, reason: 'invalid-body' });
const BODY_TOO_LARGE = Object.freeze({ ok: false, reason: 'body-too-large' });

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return INVALID_BODY;
  }
}

export function readJsonBody(request, { limitBytes }) {
  return new Promise((resolve) => {
    const chunks = [];
    let receivedBytes = 0;
    let settled = false;

    function settle(result) {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    }

    request.on('data', (chunk) => {
      if (settled) {
        return;
      }
      receivedBytes += chunk.length;
      if (receivedBytes > limitBytes) {
        chunks.length = 0;
        settle(BODY_TOO_LARGE);
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      settle(parseJson(Buffer.concat(chunks).toString('utf8')));
    });
    request.on('error', () => settle(INVALID_BODY));
    request.on('close', () => {
      if (!request.complete) {
        settle(INVALID_BODY);
      }
    });
  });
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readDirection(value) {
  if (!isPlainObject(value)) {
    return INVALID_BODY;
  }
  return { ok: true, direction: value.direction };
}
