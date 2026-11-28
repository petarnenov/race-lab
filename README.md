# race-lab

A web version of the classic snake game. The server streams the positions of the snake and the mouse as events, and the game can be played with the keyboard or through an HTTP API.

## Requirements

- Node.js 22.8 or later.
- No dependencies to install: the project uses only the Node.js standard library.

## Commands

Run every command from the repository root.

| Purpose | Command |
| --- | --- |
| Start the game server | `npm start` |
| Run the tests | `npm test` |
| Run the tests with a line-coverage summary (fails below 85 %) | `npm run coverage` |

`npm start` runs `node src/server.js`. The server entry point is added together with the game server; until then the command exits with a "Cannot find module" error.

## Agent player

The agent player plays the game against a running game server, asks Jev for every move and prints the score of each life with a summary. Start the game server first, then run from the repository root:

```
npm run agent
```

The key for Jev must be in the environment variable `JEV_MAF_LAB`. These variables are optional:

| Variable | Default | Meaning |
| --- | --- | --- |
| `LIVES` | `10` | Number of lives to play (1 to 1000) |
| `GAME_URL` | `http://127.0.0.1:3000` | Base URL of the game server |
| `JEV_BASE_URL` | `https://api.typesafe.ai` | Base URL of Jev; requests go to `<JEV_BASE_URL>/v1/systemone` (default `https://api.typesafe.ai/v1/systemone`; `http:` is accepted only for `127.0.0.1`, `localhost` and `[::1]`) |
| `JEV_MODEL` | `jev-latest` | Jev model name |
| `JEV_TIMEOUT_MS` | `1000` | Time limit of one Jev request in milliseconds (1 to 60000) |

## Agent from the page

`POST /api/agent` starts an agent run inside the server: the same player as `npm run agent`, playing this server's own game. The request body is not read. Only one run is active at a time, and runs are numbered from 1 per server process.

| Status | Body | Meaning |
| --- | --- | --- |
| 202 | `{"run":1,"status":"started","lives":10}` | The run started; the answer is sent at once. |
| 409 | `{"error":"agent-running"}` | A run is already active; nothing changes. |
| 503 | `{"error":"invalid-lives"}`, `{"error":"invalid-jev-base-url"}` or `{"error":"invalid-jev-timeout-ms"}` | A player variable in the server environment is invalid; no run starts. |
| 503 | `{"error":"missing-key"}` | `JEV_MAF_LAB` is absent or empty; no run starts. |

The checks run in this order: active run, player variables, key. Other methods on `/api/agent` answer 404 `{"error":"not-found"}`.

`POST /api/agent/stop` stops the active run. The request body is not read. After the stop is accepted no further Jev request is sent; a request already in flight may finish, and its answer is not applied. The run ends with the `agent` end event below, with `reason` `stopped-by-user`.

| Status | Body | Meaning |
| --- | --- | --- |
| 200 | `{"run":1,"status":"stopped"}` | The run was stopped; sent after its `agent` end event, so a `POST /api/agent` sent on receiving it is accepted. |
| 409 | `{"error":"agent-not-running"}` | No run is active (also a second stop after the run ended); nothing changes. |
| 500 | `{"error":"internal-error"}` | The stop failed inside the server; the detail is logged, not sent. |

Other methods on `/api/agent/stop` answer 404 `{"error":"not-found"}`.

`npm start` reads `JEV_MAF_LAB`, `LIVES`, `JEV_BASE_URL`, `JEV_MODEL` and `JEV_TIMEOUT_MS` for this route, with the meaning and defaults of the table above, and ignores `GAME_URL`.

Two named events on `GET /api/events` report the run. The `mouse` event ends with `poison` (see Poisonous mouse below); the `snake` event ends with `bestScore` (see Best score below).

- `agent` at the start: `{"run":n,"status":"started","lives":L}`.
- `decision`, once per decision: `{"run":n,"seq":k,"life":l,"tick":t,"direction":d,"confidence":c,"latencyMs":m,"outcome":o}`.
  - `life` (from 1) and `tick` are those of the frame the decision was asked for.
  - `outcome` is `applied`, `late`, `timeout`, `http-error`, `network-error`, `invalid-answer`, `missing-key` or `invalid-state`.
  - `direction` (`up`, `down`, `left` or `right`) and `confidence` are Jev's answer when Jev returned a valid one: for `applied`, and for `late` whenever Jev returned a valid answer before the decision was closed (by a newer frame, or by the end of its life or of the run). They are `null` otherwise.
  - `latencyMs` is the time from asking Jev to its answer or typed failure, in whole milliseconds. It is `null` only for a `late` decision that the end of its life or of the run closed before Jev answered.
- `agent` at the end: `{"run":n,"status":"ended","ok":true,"scores":[...],"best":b,"total":s,"decisions":d,"applied":a,"failures":f}`. When the run failed, `ok` is `false` and `reason` is one of `unreachable`, `bad-response`, `bad-stream`, `stream-ended`, `internal-error` or `stopped-by-user`; the scores are those of the lives finished before the failure or the stop. A `POST /api/agent` sent on receiving this event is accepted.
  - `stopped-by-user` means `POST /api/agent/stop` ended the run. The stop does not restart the game, and a `POST /api/game` the agent sent just before the stop may still land.

Ordering: `seq` is 1, 2, ... in the order Jev was asked, but `decision` events are sent in the order the decisions settle (when they are counted), so `seq` can arrive out of order. Use `seq` or `tick` to order them by ask time. A client that connects during a run receives the events from then on; nothing is replayed.

Notes:

- The default tick is 500 ms, chosen so that a Jev answer (about 150 to 300 ms) arrives before the next tick; with a shorter `TICK_MS` more answers count as `late`.
- While a run is active, the keyboard and `POST /api/direction` still steer the same game, and `POST /api/game` restarts it.
- Starting a run restarts the current game, also one being played by hand.

## Best score

- Every `snake` frame on `GET /api/events` ends with `bestScore`: the highest score of any game, human or agent.
- It is 0 before any game has scored, never falls when a new game starts, and survives a server restart.
- The server keeps it in `.race-lab/best-score.json` under the repository root (ignored by git). Set `BEST_SCORE_FILE` to use another file.
- The file is read once when the server starts and written only when the best score rises. A missing, unreadable or invalid file starts from 0 and logs one line; a failed write is logged and the game goes on with the value in memory.
- The page shows it as "Max Score".
- It differs from the `best` field of the agent end event, which is the best score of one run.

## Poisonous mouse

A red poisonous mouse can appear while a game is running.

- The `mouse` event on `GET /api/events` ends with `poison`: `{"x":x,"y":y}` for the poisonous mouse, or `null` when there is none. The field is always present. It carries no remaining lifetime. The normal mouse fields (`tick`, `x`, `y`) are unchanged.
- Death rule: when the snake's head enters the poison cell, the game ends, as if the head had hit a wall. The score and the normal mouse do not change.
- Distance: a poisonous mouse appears only at least 3 cells from the snake's head, measured as the larger of the horizontal and vertical distance (exactly 3 is allowed), and never on the snake or on the normal mouse. A normal mouse is never placed on the poison cell.
- Chance and lifetime: there is at most one poisonous mouse. On each running tick with none present, one appears with a 5 % chance. It disappears after 30 ticks; nothing new appears on the tick it disappears. It does not age or appear while the game is ready or over.
- `GET /api/state`, `POST /api/game` and `POST /api/direction` do not carry the poison; their answers are unchanged.
- The agent player tells Jev about it: the state carries `poison` (the cell, or `null`) and `poisonFromHead` (its offset from the head), a move into it has the result `poison`, and the instructions say never to choose it.
