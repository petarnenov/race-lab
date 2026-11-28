const FRAME_SEPARATOR = '\n\n';

export class FrameError extends Error {
  constructor() {
    super('frame-error');
    this.name = 'FrameError';
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseData(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new FrameError();
  }
  if (!isPlainObject(value)) throw new FrameError();
  return value;
}

function parseFrame(block) {
  const lines = block.split('\n');
  const event = lines.find((line) => line.startsWith('event: '));
  const data = lines.find((line) => line.startsWith('data: '));
  if (event === undefined || data === undefined) throw new FrameError();
  return { event: event.slice('event: '.length), data: parseData(data.slice('data: '.length)) };
}

async function* readText(body) {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of body) {
      yield decoder.decode(chunk, { stream: true });
    }
  } catch {
    throw new FrameError();
  }
}

export async function* readFrames(body) {
  let buffer = '';
  for await (const text of readText(body)) {
    buffer += text;
    let boundary = buffer.indexOf(FRAME_SEPARATOR);
    while (boundary !== -1) {
      yield parseFrame(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + FRAME_SEPARATOR.length);
      boundary = buffer.indexOf(FRAME_SEPARATOR);
    }
  }
}
