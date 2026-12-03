import { DIRECTIONS } from '../src/game.js';

export const DEFAULT_BASE_URL = 'https://api.typesafe.ai';
export const DEFAULT_MODEL = 'jev-latest';
export const DEFAULT_TIMEOUT_MS = 1000;

const KEY_VARIABLE = 'JEV_MAF_LAB';
const ENDPOINT_PATH = '/v1/systemone';
const MAX_TIMEOUT_MS = 2147483647;

const INSTRUCTIONS =
  "Choose the snake's next move. The objective is to eat the mouse as often as possible " +
  'without losing the life. snakeParts lists every part of the snake as "x,y dx,dy", the ' +
  'head first and the tail last; dx,dy is the offset from the head, dx the columns to the ' +
  'right (negative means left) and dy the rows down (negative means up). mouseFromHead gives ' +
  'where the mouse is from the head in the same terms. poison is the cell of the red ' +
  'poisonous mouse, null when there is none, and poisonFromHead gives where it is from the ' +
  'head in the same terms; eating it ends the life. The moves field gives each direction: ' +
  'result free is safe, wall and body end the life, poison means the move enters the ' +
  'poisonous mouse and ends the life, trap leads into an area closed by the ' +
  'body and smaller than the snake, where the snake bites itself later, and reverse is ' +
  'ignored; reachableCells is the number of cells the head can still reach after the move. ' +
  'Choose the move with result free and closer true that has the smallest distanceToMouse. ' +
  'If no free move is closer, choose the free move with the smallest distanceToMouse. Never ' +
  'choose wall, body, poison or trap.';
const CRITERIA = Object.freeze({
  up: 'Move the snake one cell up: y decreases, x stays the same.',
  down: 'Move the snake one cell down: y increases, x stays the same.',
  left: 'Move the snake one cell left: x decreases, y stays the same.',
  right: 'Move the snake one cell right: x increases, y stays the same.',
});

const failure = (reason) => ({ ok: false, reason });

function isAbsoluteHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function validateOptions({ baseUrl, model, timeoutMs, fetch }) {
  if (!isAbsoluteHttpUrl(baseUrl)) {
    throw new TypeError('baseUrl must be an absolute http or https URL string');
  }
  if (typeof model !== 'string' || model === '') {
    throw new TypeError('model must be a non-empty string');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError('timeoutMs must be an integer from 1 to 2147483647');
  }
  if (typeof fetch !== 'function') {
    throw new TypeError('fetch must be a function');
  }
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Jev may give a probability per option; anything but finite non-negative numbers for known options is ignored.
function readProbabilities(value, choices) {
  if (!isPlainObject(value)) return null;
  const entries = Object.entries(value);
  const valid = entries.every(([option, probability]) => choices.includes(option) && Number.isFinite(probability) && probability >= 0);
  return valid && entries.length > 0 ? Object.fromEntries(entries) : null;
}

function toChoiceResult(parsed, questionName, choices) {
  if (!isPlainObject(parsed)) return null;
  const { model, answers, usage } = parsed;
  if (typeof model !== 'string' || model === '') return null;
  if (!isPlainObject(answers) || !isPlainObject(answers[questionName])) return null;
  const answer = answers[questionName];
  const { type, choice, confidence } = answer;
  if (type !== 'choice') return null;
  if (!Object.hasOwn(answer, 'choice') || !choices.includes(choice)) return null;
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return null;
  if (!isPlainObject(usage)) return null;
  if (!Number.isInteger(usage.input_tokens) || !Number.isInteger(usage.output_tokens)) {
    return null;
  }
  return {
    ok: true,
    choice,
    confidence,
    probabilities: readProbabilities(answer.probabilities, choices),
    model,
    usage: { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens },
  };
}

function isSerializable(state) {
  try {
    return JSON.stringify(state) !== undefined;
  } catch {
    return false;
  }
}

function buildBody(model, state, question) {
  return JSON.stringify({
    model,
    state,
    questions: {
      [question.name]: { type: 'choice', instructions: question.instructions, criteria: question.criteria },
    },
  });
}

const DIRECTION_QUESTION = Object.freeze({ name: 'direction', instructions: INSTRUCTIONS, criteria: CRITERIA });

async function discardBody(response) {
  if (response.body === null) return;
  try {
    await response.body.cancel();
  } catch {
    // The status already decided the outcome; a failed cancel changes nothing.
  }
}

function parseJson(text) {
  try {
    return { parsed: JSON.parse(text) };
  } catch {
    return null;
  }
}

export function createJevClient({
  env = process.env,
  baseUrl = DEFAULT_BASE_URL,
  model = DEFAULT_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetch = globalThis.fetch,
  log = () => {},
} = {}) {
  validateOptions({ baseUrl, model, timeoutMs, fetch });
  const url = baseUrl.replace(/\/+$/, '') + ENDPOINT_PATH;

  function send(key, body, signal) {
    return fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body,
      redirect: 'manual',
      signal,
    });
  }

  // Asks one choice question; question is { name, instructions, criteria } and the answer is one
  // of the criteria keys: { ok: true, choice, confidence, model, usage } or { ok: false, reason }.
  async function chooseOption(state, question) {
    const key = env[KEY_VARIABLE];
    if (typeof key !== 'string' || key === '') return failure('missing-key');
    if (!isSerializable(state)) return failure('invalid-state');

    const signal = AbortSignal.timeout(timeoutMs);
    const body = buildBody(model, state, question);
    log(`jev request: ${body}`);
    let text;
    try {
      const response = await send(key, body, signal);
      if (response.status < 200 || response.status > 299) {
        await discardBody(response);
        log(`jev response: http-error status ${response.status}`);
        return { ok: false, reason: 'http-error', status: response.status };
      }
      text = await response.text();
    } catch {
      const reason = signal.aborted ? 'timeout' : 'network-error';
      log(`jev response: ${reason}`);
      return failure(reason);
    }
    log(`jev response: ${text}`);

    const json = parseJson(text);
    return (json && toChoiceResult(json.parsed, question.name, Object.keys(question.criteria))) ?? failure('invalid-answer');
  }

  async function chooseDirection(state) {
    const result = await chooseOption(state, DIRECTION_QUESTION);
    if (!result.ok) return result;
    const { choice, probabilities, ...rest } = result;
    return { ...rest, direction: choice };
  }

  return { chooseDirection, chooseOption };
}
