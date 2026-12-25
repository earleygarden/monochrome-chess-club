# Monochrome Chess Club

A local full-stack chess club with a black-and-white Staunty piece set, Stockfish bot play, account-based online games, live clocks, Glicko-2 and Elo ratings, leaderboards, and game history.

## Run

Requires Node.js 24 (for built-in `node:sqlite`).

```powershell
npm install --include=dev
npm run build
npm start
```

Open <http://127.0.0.1:4177>.

Development mode (Vite hot reload plus API/WebSocket server):

```powershell
npm run dev
```

Open <http://127.0.0.1:5173>.

## Features

- Computer play with eight Elo-labelled Stockfish levels from 500 to 2600 Elo, changeable at any time.
- Editable clocks defaulting to 15 minutes for both computer and online games.
- Online accounts, time-control matchmaking, direct player invites, and server-authoritative move validation.
- Live clocks, increment handling, server timeout detection, disconnect grace periods, resignations, and draw offers.
- Parallel Glicko-2 and Elo ratings updated after every rated online game.
- Leaderboard and player profiles showing Glicko, Elo, RD, and results.
- Responsive desktop and mobile layouts.

## Data

SQLite data is stored at `data/chess.sqlite` by default and can be changed with `CHESS_DB_PATH`. Existing databases are migrated in place with the `elo_rating` and Elo game-history columns.

## Verify

```powershell
npm test
```

## Engine and assets

- Rules: [chess.js](https://github.com/jhlywa/chess.js)
- Engine: [stockfish.js](https://github.com/niklasf/stockfish.js) (GPL-3.0; see `public/engine/Copying.txt`)
- Pieces: Lichess Staunty set (GPL-3.0)
- Display font: Cormorant Garamond (SIL Open Font License)
