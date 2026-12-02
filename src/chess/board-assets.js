import { readFile as readFileFromDisk } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { sendJson, isWritable } from '../http-response.js';

export const BOARD_PREFIX = '/chess/';

// The Unity WebGL player compiles WebAssembly and runs the inline start script of its page template.
const BOARD_CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; " +
  "worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:";

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.data', 'application/octet-stream'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
]);

function relativeFile(path) {
  const rest = path.slice(BOARD_PREFIX.length);
  return rest === '' ? 'index.html' : rest;
}

// Null when the path leaves the board directory or names a file type the board does not use.
function resolveFile(directory, path) {
  let relative;
  try {
    relative = decodeURIComponent(relativeFile(path));
  } catch {
    return null;
  }
  const file = normalize(join(directory, relative));
  const root = normalize(directory.endsWith(sep) ? directory : directory + sep);
  if (!file.startsWith(root) || !CONTENT_TYPES.has(extname(file))) return null;
  return file;
}

export function createBoardAssets({ directory, readFile = readFileFromDisk, log = () => {} }) {
  function handles(path) {
    return path.startsWith(BOARD_PREFIX);
  }

  async function serve(path, response) {
    const file = resolveFile(directory, path);
    if (file === null) {
      sendJson(response, 404, { error: 'not-found' });
      return;
    }
    let content;
    try {
      content = await readFile(file);
    } catch (error) {
      if (!isWritable(response)) return;
      if (error?.code === 'ENOENT') {
        sendJson(response, 404, { error: relativeFile(path) === 'index.html' ? 'chess-board-not-built' : 'not-found' });
      } else {
        log(`Could not read chess board file ${path}: ${error?.code ?? 'unknown'}`);
        sendJson(response, 500, { error: 'internal' });
      }
      return;
    }
    if (!isWritable(response)) return;
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES.get(extname(file)),
      'Content-Length': content.length,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': BOARD_CONTENT_SECURITY_POLICY,
    });
    response.end(content);
  }

  return { handles, serve };
}
