# Standalone Windows Package

`release/MonochromeChessClub.exe` is a single-file Windows build of the full game.

## Using it on another computer

1. Copy `MonochromeChessClub.exe` to the other Windows computer.
2. Double-click it.
3. The program starts a local server and opens the game in the default browser.

No Node.js, npm, database server, or project folder is required.

## Data location

The Windows executable stores its SQLite database under:

```text
%LOCALAPPDATA%\MonochromeChessClub\chess.sqlite
```

Each Windows user gets their own local accounts, ratings, and game history.

## Local-only warning

When the executable runs on a computer, its web server listens on `127.0.0.1` with a random local port. Accounts and games are stored locally on that computer. Two tabs on the same computer can use different accounts to test online play, but computers on different networks do not share one online lobby unless they are pointed at the same hosted server.

## Rebuilding

From the source repository:

```powershell
npm install --include=dev
npm run package:standalone
```

The command creates:

```text
release/MonochromeChessClub.exe
```

## Notes

- The executable is built with Node.js 24 Single Executable Applications and includes the frontend, Stockfish WASM, fonts, and piece assets.
- The browser may show a Windows Defender SmartScreen warning because the file is unsigned. Choose "More info" and "Run anyway" only if you trust the sender/source.
