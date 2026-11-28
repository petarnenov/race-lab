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
