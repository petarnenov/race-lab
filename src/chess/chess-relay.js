import { readFrames } from '../../agent/event-frames.js';

const RETRY_MS = 1000;

function delay(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

// Follows the engine's event stream and hands on every chess state. A lost or refused connection
// is tried again every second until stop.
export function createChessRelay({ engineUrl, onState, fetch = globalThis.fetch, retryMs = RETRY_MS, log = () => {} }) {
  const controller = new AbortController();
  let latest = null;
  let connected = false;

  async function follow() {
    const response = await fetch(`${engineUrl}/events`, { signal: controller.signal });
    if (response.status !== 200 || !response.body) throw new Error(`status ${response.status}`);
    connected = true;
    log('Chess engine stream connected');
    for await (const frame of readFrames(response.body)) {
      if (frame.event === 'chess') {
        latest = frame.data;
        onState(frame.data);
      }
    }
  }

  async function run() {
    while (!controller.signal.aborted) {
      try {
        await follow();
      } catch {
        // Not reachable yet, or the stream broke: try again below.
      }
      if (connected) log('Chess engine stream lost');
      connected = false;
      await delay(retryMs, controller.signal);
    }
  }

  const running = run();

  async function stop() {
    controller.abort();
    await running;
  }

  return { latestState: () => latest, stop };
}
