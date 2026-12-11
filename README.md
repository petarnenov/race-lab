# race-lab

A web page with four games in tabs, each streamed as events and playable through an HTTP API, by hand or by Jev:

- **Snake**: the server streams the positions of the snake and the mouse, and the game can be played with the keyboard or through an HTTP API. The tab shows it on a 3D board made with Unity, or on the 2D canvas. See [Snake 3D board](#snake-3d-board) below.
- **Chess**: a game of chess under the standard FIDE Laws of Chess, made with Unity. See [Chess](#chess) below.
- **Slither**: a slither.io arena for several players on the local network, on a Unity board. See [Slither](#slither) below.
- **Maze**: a maze chase in the spirit of the classic arcade genre, with its own maze and chasers, on a Unity 3D board. See [Maze](#maze) below.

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
| Build the Unity chess engine for this platform (macOS or Linux) and the board (needs Unity 6000.6.11f1 with the WebGL module and the macOS or Linux build module) | `npm run chess:build` |
| Run the Unity tests of the chess rules | `npm run chess:test` |
| Build the Unity 3D snake board (needs Unity 6000.6.11f1 with the WebGL module) | `npm run snake3d:build` |
| Run the Unity tests of the 3D snake board | `npm run snake3d:test` |
| Start the game server for the local network (`HOST=0.0.0.0`) | `npm run start:lan` |
| Build the Unity slither board (needs Unity 6000.6.11f1 with the WebGL module) | `npm run slither:build` |
| Run the Unity tests of the slither board | `npm run slither:test` |
| Build the Unity maze board (needs Unity 6000.6.11f1 with the WebGL module) | `npm run maze:build` |
| Run the Unity tests of the maze board | `npm run maze:test` |

`npm start` runs `node src/server.js`. The server entry point is added together with the game server; until then the command exits with a "Cannot find module" error.

## Logs

`npm start` logs its startup lines and errors. With `TRACE_LOGS=1` it also logs every frame it streams (`stream out: ...`) and every Jev request and answer (`jev request: ...`, `jev response: ...`) of the snake and chess agents; without it these lines are not logged.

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

## Snake 3D board

The Snake tab opens on a 3D board, a Unity WebGL player (`snake-unity/`, Unity 6000.6.11f1, Universal Render Pipeline) served under `/snake3d/`. The **Show 2D** button switches to the 2D canvas and **Show 3D** back.

- The board is a view of the same server game: it reads the `snake` and `mouse` events of `GET /api/events` and sends `POST /api/direction` and `POST /api/game`. The rules, the poisonous mouse, the Max Score, the agent run and its decision log are those of the 2D game.
- With the board focused, the arrow keys or WASD steer and Space or Enter starts or restarts the game, like the Start / Restart button. It shows the score, the Max Score, the status texts and the notices of the 2D page.
- The camera: the mouse wheel or + and − zoom in toward the snake's head and out, a mouse drag turns the view around the arena, C switches between the arena view and a camera behind the head, and R resets the view.
- `npm run snake3d:build` builds the player into `snake-unity/Builds/WebGL/`. Without a build `/snake3d/` answers 404 `{"error":"snake-board-not-built"}` and the 2D canvas still works.
- `SNAKE_BOARD_DIR` names another build directory (default `snake-unity/Builds/WebGL/`).
- `UNITY_EDITOR` names the editor binary for `snake3d:build` and `snake3d:test`; the default is the Unity Hub path of 6000.6.11f1 on macOS or Linux.

## Chess

The Chess tab plays one game of chess under the FIDE Laws of Chess, without a clock. The game lives in a Unity project (`chess-unity/`, Unity 6000.6.11f1):

- the **engine** is a headless Unity player (`Builds/Engine/RaceLabChess.app` on macOS, `Builds/Engine/RaceLabChess.x86_64` on Linux) that holds the game, checks every request against the rules and streams every state;
- the **board** is a Unity WebGL player (`Builds/WebGL`) shown in the tab, where a person moves by clicking a piece and then its target square;
- the rules are plain C# in `chess-unity/Assets/Chess/Core` and are tested in the Unity Test Framework (`npm run chess:test`), including the standard perft move counts.

`npm run chess:build` builds both players into `chess-unity/Builds/`. The builds are committed, so `npm start` plays chess without Unity; rebuild and commit them after changing the Unity project. `npm start` starts the engine as a child process on `127.0.0.1:3100` and stops it with the server. Without an engine build the server still runs the snake game and logs one line; the chess API then answers 503 `{"error":"chess-engine-unavailable"}`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHESS_ENGINE_PORT` | `3100` | Port of the engine on `127.0.0.1` (1 to 65535) |
| `CHESS_ENGINE_BIN` | `chess-unity/Builds/Engine/RaceLabChess.app/Contents/MacOS/RaceLabChess` on macOS, `chess-unity/Builds/Engine/RaceLabChess.x86_64` on Linux | Engine binary |
| `CHESS_BOARD_DIR` | `chess-unity/Builds/WebGL/` | WebGL board served under `/chess/` |
| `CHESS_JEV_TIMEOUT_MS` | `15000` | Time limit of one Jev request of a chess agent in milliseconds (1 to 60000) |
| `CHESS_JEV_SAMPLING` | `1` | `1` draws a chess agent's move among Jev's best rated moves by the probabilities Jev gave them, leaving out moves below a tenth of the best one; `0` always plays Jev's own choice |
| `CHESS_MOVE_DELAY_MS` | `1000` | Least time in milliseconds from a position to a chess agent's move in it, Jev's answer time included (0 to 60000; 0 plays at once) |

### Rules

All of the Laws of Chess that do not need a clock apply:

- every move is checked: castling (not out of, through or into check, only with an unmoved king and rook), en passant only right after the double step, promotion to queen, rook, bishop or knight, and no move that leaves the own king in check;
- the game ends at once by checkmate, stalemate, a dead position by material (king against king, king and one minor piece against king, or only bishops all on squares of one colour besides the kings), fivefold repetition or the 75-move rule;
- the player having the move may claim a draw by threefold repetition or the 50-move rule, about the current position or about the position after an intended move; an intended move is played even when the claim fails;
- a player may resign, or offer a draw that the opponent accepts; the opponent's next move declines the offer.

### API

States are JSON objects. `GET /api/chess/events` sends the current state as a `chess` event on connect and then one `chess` event after every change. A state carries `seq`, `status` (`active` or `over`), `turn`, `fen`, `moveNumber`, `halfmoveClock`, `repetitionCount` (how many times the current position has been on the board), `inCheck`, `undefendedPieces` (the pieces of the side to move, the king left out, that the opponent attacks and no own piece defends, as `{"piece","square"}`), `board` (eight strings, rank 8 first, `.` for an empty square and FEN letters for the pieces), `lastMove`, `history` (SAN), `historyUci`, `legalMoves` (each with `uci`, `san`, `piece`, `from`, `to`, `capture`, `promotion`, `castle`, `check`, `mate`, `repetitions`, the number of times the position after the move has already been on the board, and `attackedBy` and `defendedBy`, the enemy and own pieces that attack the moved piece's square after the move, cheapest first and without regard to pins; empty when the game is over), `drawOffer`, `threefoldClaimable`, `fiftyMoveClaimable`, `result` (`1-0`, `0-1`, `1/2-1/2` or `null`) and `termination` (`checkmate`, `stalemate`, `insufficient-material`, `fivefold-repetition`, `seventy-five-move-rule`, `threefold-repetition`, `fifty-move-rule`, `resignation`, `agreement` or `null`).

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/chess/state` | | 200 with the state |
| `POST /api/chess/game` | | 200 with the state of a new game |
| `POST /api/chess/move` | `{"color":"white","move":"e2e4"}` (UCI; `e7e8q` promotes) | 200 with the new state |
| `POST /api/chess/claim-draw` | `{"color":"white"}` or with `"move"` for an intended move | 200 `{"claim":"accepted"\|"rejected","state":{...}}` |
| `POST /api/chess/resign` | `{"color":"black"}` | 200 with the state |
| `POST /api/chess/offer-draw` | `{"color":"white"}` | 200 with the state |
| `POST /api/chess/accept-draw` | `{"color":"black"}` | 200 with the state |

Refusals change nothing: 400 `invalid-body`, `invalid-color` or `invalid-move`; 409 `game-over`, `not-your-turn`, `illegal-move`, `no-draw-to-claim`, `no-draw-offer` or `draw-already-offered`; 413 `body-too-large`; 503 `chess-engine-unavailable`.

### Jev agents

One Jev agent can play each colour, so Jev can play against a person or against itself, one agent with the white pieces and one with the black pieces. The page has a Start and a Stop button per colour.

- `POST /api/chess/agent` with `{"color":"white"}` starts an agent for that colour: 202 `{"run":n,"color":"white","status":"started"}`; 409 `agent-running` when that colour already has one; 503 `missing-key`, `invalid-jev-base-url`, `invalid-chess-jev-timeout-ms`, `invalid-chess-move-delay-ms` or `invalid-chess-jev-sampling`; 400 `invalid-color`.
- `POST /api/chess/agent/stop` with `{"color":"white"}` stops it: 200 `{"run":n,"color":"white","status":"stopped"}` or 409 `agent-not-running`.
- An agent does not restart the game. It plays the current game, or the next one when the current game is over, until that game ends. On every turn of its colour it asks Jev one choice question, `move`, whose criteria are the legal moves keyed by UCI with a plain description, and plays a move with `POST /api/chess/move`: Jev's choice, or with `CHESS_JEV_SAMPLING` a move drawn among Jev's best rated moves, so that games vary; no sooner than `CHESS_MOVE_DELAY_MS` after the position arrived. A move back to an earlier position is described with how often that position has been on the board and whether it allows a draw claim or ends the game by fivefold repetition, and the instructions ask Jev not to repeat positions unless a draw is its best result. It uses `JEV_MAF_LAB`, `JEV_BASE_URL`, `JEV_MODEL`, `CHESS_JEV_TIMEOUT_MS`, `CHESS_JEV_SAMPLING` and `CHESS_MOVE_DELAY_MS`.
- When one position fails three times (a Jev failure, or a move the engine refused), the run ends with `no-move`.

Events on `GET /api/chess/events`:

- `chess-agent` at the start: `{"run":n,"color":"white","status":"started"}`; at the end: `{"run":n,"color":"white","status":"ended","ok":true,"result":"1-0","termination":"checkmate","decisions":d,"applied":a,"failures":f}`. When `ok` is `false`, `reason` is one of `unreachable`, `bad-response`, `bad-stream`, `stream-ended`, `internal-error`, `stopped-by-user` or `no-move`.
- `chess-decision`, once per Jev answer: `{"run":n,"seq":k,"color":"white","moveNumber":m,"move":"g1f3","san":"Nf3","confidence":c,"latencyMs":l,"outcome":o}`, where `outcome` is `applied`, `late` (the position changed while Jev thought), `rejected`, `timeout`, `http-error`, `network-error`, `invalid-answer`, `missing-key` or `invalid-state`.

## Slither

The Slither tab is a basic slither.io arena for several players on the local network. The arena runs on the server; the board is a Unity WebGL player (`slither-unity/`, Unity 6000.6.11f1, Universal Render Pipeline) served under `/slither/`.

- Enter a name and press **Play** to steer your own snake: the mouse steers, holding the mouse button or Space boosts (from 10 points, at 1 point per tick), the wheel zooms, F or the **Full screen** button shows the board full screen (Esc leaves). **Play with Jev** lets the Jev agent play your snake under your name; **Stop Jev** takes it back. **Leave** leaves the arena.
- Bots keep the arena alive: `SLITHER_BOTS` snakes (6 by default, 0 to 15) played by the server, named Viper, Cobra, Mamba and so on. They follow Jev's rule without asking Jev: never into a wall or snake while a heading is free, into open space near the wall, else toward the most food; a dead bot is born again after 2 seconds. Bots show as `· bot` on the board and stay out of the ranking.
- Every browser tab is its own player. Snakes grow by eating food and die when the head touches the wall or another snake; the dead body turns into food. Your own body is harmless.
- The ranking keeps the best score and the count of games of every name, separately for games you played yourself and games Jev played for you. It is saved in `.race-lab/slither-ranking.json` (`SLITHER_RANKING_FILE` names another file); the board shows a live leaderboard of the arena.
- The arena steps every `SLITHER_TICK_MS` milliseconds, 250 by default; a shorter tick is refused. The board draws the snakes moving smoothly between ticks.
- `npm run slither:build` builds the player into `slither-unity/Builds/WebGL/` (`SLITHER_BOARD_DIR` names another directory). Without a build `/slither/` answers 404 `{"error":"slither-board-not-built"}`.

### Local network

The server listens on 127.0.0.1 only. `npm run start:lan` (or `HOST=0.0.0.0 npm start`) listens on every address and logs the addresses other machines can open, such as `http://192.168.1.10:3000/#slither`. Everyone on the network can then use every tab, including starting Jev agents with the server's `JEV_MAF_LAB` key, so use it only on a network you trust.

### API

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/slither/join` | `{"name":"Ana"}` (1 to 16 characters) | 201 `{"playerId":"…","token":"…","name":"Ana","hue":h}` |
| `POST /api/slither/spawn` | `{"playerId":"…","token":"…"}` | 200 `{"playerId":"…","status":"playing"}` |
| `POST /api/slither/steer` | `{"playerId":"…","token":"…","angle":1.2,"boost":false}` | 200 `{"status":"steered"}` |
| `POST /api/slither/leave` | `{"playerId":"…","token":"…"}` | 200 `{"status":"left"}` |
| `POST /api/slither/agent` | `{"playerId":"…","token":"…"}` | 202 `{"run":n,"playerId":"…","status":"started"}` |
| `POST /api/slither/agent/stop` | `{"playerId":"…","token":"…"}` | 200 `{"run":n,"playerId":"…","status":"stopped"}` |
| `GET /api/slither/ranking` | | 200 `{"entries":[{"rank":1,"name":"Ana","driver":"human","best":40,"games":3}]}` |

`angle` is in radians from the x axis toward the y axis. Refusals: 400 `invalid-body`, `invalid-name` or `invalid-steer`; 403 `bad-token`; 404 `unknown-player`; 409 `arena-full`, `already-playing`, `not-playing`, `agent-driving`, `agent-running` or `agent-not-running`; 413 `body-too-large`; 503 `missing-key`, `invalid-jev-base-url` or `invalid-slither-jev-timeout-ms`. A player that sends nothing for a minute, with no Jev agent playing for it, leaves the arena.

Events on `GET /api/slither/events`: `world` after every tick (`{"tick","tickMs","radius","snakes":[{"id","name","driver" (`human`, `jev` or `bot`),"hue","score","width","heading","boost","points":[x,y,…]}],"food":[x,y,value,hue,…]}`), `slither-ranking` when a game ends, `slither-death` (`{"playerId","name","driver","score"}`), `slither-agent` and `slither-decision` for Jev's runs.

### Jev

Jev is told the rules of the arena (size, speed, turn rate, how snakes die, grow and win) and picks one of five headings around the snake's own (`hard-left`, `left`, `ahead`, `right`, `hard-right`); each option says whether a wall or another snake lies within 6 units along it, the clearance up to 15 units and the food ahead. A dead snake is born again after a short pause until the agent is stopped. It uses `JEV_MAF_LAB`, `JEV_BASE_URL`, `JEV_MODEL` and `SLITHER_JEV_TIMEOUT_MS` (default 1500).

## Maze

The Maze tab (`#maze`) is a maze chase: an orb eats its way through a maze while four drone-like chasers, Ember, Tide, Moss and Dusk, hunt it. The game runs on the server; the board is a Unity WebGL player (`maze-unity/`, Unity 6000.6.11f1, Universal Render Pipeline) served under `/maze/`. The maze, the chasers and the look are this project's own.

- **Start** (or **Restart**) starts a new game. The arrow keys or WASD steer, on the page and on the board; a turn is remembered and taken at the first opening. The page shows the score, the Max Score, the lives, the level and the status.
- The camera follows the player. The mouse wheel or + and − zoom in and out (zoomed all the way out it shows the whole maze), a mouse drag turns the view around the maze, C switches between the maze view and a camera behind the player, and R resets the view.
- F on the board or the **Full screen** button shows the board full screen; Esc leaves.
- **Play with Jev** lets the Jev agent play a new game until it is over; **Stop Jev** stops it. The keys still steer while Jev plays, and the decision log lists every answer.
- `npm run maze:build` builds the player into `maze-unity/Builds/WebGL/` (`MAZE_BOARD_DIR` names another directory). Without a build `/maze/` answers 404 `{"error":"maze-board-not-built"}`.

### Rules

- The maze is 21 by 23 cells. The player starts with 3 lives and moves one cell per tick. Row 9, beside the chasers' house, is a tunnel: leaving it on one side enters it on the other.
- A pellet scores 10, a power pellet 50. A power pellet frightens the chasers for 30 ticks (5 fewer per level, at least 10); they turn around and slow down to a cell every other tick. Touching a frightened chaser eats it for 200, 400, 800 and 1600 points in a row; an eaten chaser runs back to its house and comes out again.
- Touching any other chaser costs a life: after a pause of 10 ticks the player and the chasers start again from their places. The game is over when no life is left.
- Ember heads for the player, Tide for the cell four ahead of the player, Moss for the player while it is more than 8 cells away and for its corner otherwise, and Dusk wanders at random. In each round they leave the house one after another, first scatter to their corners and then chase, and skip a tick now and then, less often on later levels.
- Eating every pellet clears the level: the pellets come back and the next level starts after a pause.
- The best score is kept in `.race-lab/maze-best-score.json` (`MAZE_BEST_SCORE_FILE` names another file). The game steps every `MAZE_TICK_MS` milliseconds, 200 by default, from 100 to 60000.

### API

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/maze/state` | | 200 the game, as the `maze` event plus `player.queuedDirection` |
| `GET /api/maze/layout` | | 200 the `maze-layout` event |
| `POST /api/maze/game` | | 200 the new running game |
| `POST /api/maze/direction` | `{"direction":"up"}` (`up`, `down`, `left` or `right`) | 200 the game with the direction queued |
| `POST /api/maze/agent` | | 202 `{"run":n,"status":"started"}` |
| `POST /api/maze/agent/stop` | | 200 `{"run":n,"status":"stopped"}` |

Refusals: 400 `invalid-body` or `invalid-direction`; 404 `not-found`; 409 `not-running`, `agent-running` or `agent-not-running`; 413 `body-too-large` (over 1024 bytes); 503 `missing-key`, `invalid-jev-base-url` or `invalid-maze-jev-timeout-ms`.

Events on `GET /api/maze/events`:

- `maze-layout` once on connect: `{"width","height","tickMs","walls":[…]}`, one string per row from the top, `#` wall, `=` the door of the chasers' house, space open.
- `maze` on connect, after every tick of a running game and after a new game: `{"tick","status" (`ready`, `running` or `over`),"level","lives","score","bestScore","pauseTicks","frightenedTicks","player":{"x","y","direction"},"chasers":[{"id","x","y","direction","mode" (`home`, `scatter`, `chase`, `frightened` or `eaten`)}],"pellets":[…],"events":[…]}`. `pellets` has one string per row, `.` pellet, `o` power pellet; `events` names what happened on that tick: `pellet`, `power`, `chaser-eaten`, `life-lost`, `level-cleared`, `game-over`.
- `maze-agent` when a Jev run starts (`{"run","status":"started"}`) and ends (`{"run","status":"ended","ok","score","level","decisions","applied","failures"}`, with `reason` when `ok` is false), and `maze-decision` for every answer (`{"run","seq","tick","direction","confidence","latencyMs","outcome"}`).

### Jev

The agent looks ahead along the player's way, taking plain corners and the tunnel by itself, to the next junction or dead end, and asks Jev, one question at a time and once each time the player heads for such a cell, which way to leave it. Each way out is described by the corridor it enters up to the next junction: its length, its pellets and power pellets, the nearest chaser on it with its mode, and whether it leads through the tunnel. The answer is queued like a key press when the player reaches that cell; an answer that comes after the player has passed the cell, lost a life or had the game restarted is counted `late` and not used. It uses `JEV_MAF_LAB`, `JEV_BASE_URL`, `JEV_MODEL` and `MAZE_JEV_TIMEOUT_MS` (default 1000, at most 60000).
