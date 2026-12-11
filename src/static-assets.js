import { readFile as readFileFromDisk } from 'node:fs/promises';

const CONTENT_SECURITY_POLICY = "default-src 'self'; img-src 'self' data:";

const ASSET_TABLE = new Map([
  ['/', { file: 'index.html', contentType: 'text/html; charset=utf-8' }],
  ['/style.css', { file: 'style.css', contentType: 'text/css; charset=utf-8' }],
  ['/main.js', { file: 'main.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/snake-view.js', { file: 'snake-view.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/agent-view.js', { file: 'agent-view.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/tabs.js', { file: 'tabs.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/chess-page.js', { file: 'chess-page.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/chess-agent-view.js', { file: 'chess-agent-view.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/slither-page.js', { file: 'slither-page.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/slither-view.js', { file: 'slither-view.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/maze-page.js', { file: 'maze-page.js', contentType: 'text/javascript; charset=utf-8' }],
  ['/maze-view.js', { file: 'maze-view.js', contentType: 'text/javascript; charset=utf-8' }],
]);

const INTERNAL_ERROR_TEXT = JSON.stringify({ error: 'internal' });

function isWritable(response) {
  return !response.destroyed && !response.writableEnded;
}

function errorCodeOf(error) {
  return typeof error?.code === 'string' ? error.code : 'unknown';
}

function sendAsset(response, asset, content) {
  response.writeHead(200, {
    'Content-Type': asset.contentType,
    'Content-Length': content.length,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  });
  response.end(content);
}

function sendInternalError(response) {
  response.writeHead(500, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(INTERNAL_ERROR_TEXT),
  });
  response.end(INTERNAL_ERROR_TEXT);
}

export function createStaticAssets({
  readFile = readFileFromDisk,
  directory = new URL('../public/', import.meta.url),
  log = () => {},
} = {}) {
  function handles(path) {
    return ASSET_TABLE.has(path);
  }

  async function serve(path, response) {
    try {
      const asset = ASSET_TABLE.get(path);
      let content;
      try {
        content = await readFile(new URL(asset.file, directory));
      } catch (error) {
        log(`Could not read asset ${path}: ${errorCodeOf(error)}`);
        if (isWritable(response)) {
          sendInternalError(response);
        }
        return;
      }
      if (isWritable(response)) {
        sendAsset(response, asset, content);
      }
    } catch {
      // serve never throws or rejects: a failing log call or write must not reach the server.
    }
  }

  return { handles, serve };
}
