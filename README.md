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
