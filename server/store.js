import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as sea from 'node:sea';
import {
  INITIAL_RATING,
  INITIAL_RD,
  INITIAL_VOLATILITY,
  updateGlicko,
} from './glicko.js';
import { INITIAL_ELO, updateElo } from './elo.js';

const DATA_DIR = sea.isSea()
  ? path.join(
      process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
      'MonochromeChessClub',
    )
  : path.resolve(process.cwd(), 'data');
const DB_PATH = process.env.CHESS_DB_PATH || path.join(DATA_DIR, 'chess.sqlite');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    rating INTEGER NOT NULL DEFAULT 1500,
    rd INTEGER NOT NULL DEFAULT 350,
    volatility REAL NOT NULL DEFAULT 0.06,
    elo_rating INTEGER NOT NULL DEFAULT 1500,
    games_played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_seen TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    white_id INTEGER REFERENCES users(id),
    black_id INTEGER REFERENCES users(id),
    white_name TEXT NOT NULL,
    black_name TEXT NOT NULL,
    result TEXT NOT NULL,
    termination TEXT NOT NULL,
    pgn TEXT NOT NULL,
    white_rating_before INTEGER,
    black_rating_before INTEGER,
    white_rating_after INTEGER,
    black_rating_after INTEGER,
    white_elo_before INTEGER,
    white_elo_after INTEGER,
    black_elo_before INTEGER,
    black_elo_after INTEGER,
    rated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    finished_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_games_white ON games(white_id);
  CREATE INDEX IF NOT EXISTS idx_games_black ON games(black_id);
  CREATE INDEX IF NOT EXISTS idx_users_rating ON users(rating DESC);
`);

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'elo_rating', 'INTEGER NOT NULL DEFAULT 1500');
ensureColumn('games', 'white_elo_before', 'INTEGER');
ensureColumn('games', 'white_elo_after', 'INTEGER');
ensureColumn('games', 'black_elo_before', 'INTEGER');
ensureColumn('games', 'black_elo_after', 'INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_users_elo ON users(elo_rating DESC);');

function normalizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    rating: row.rating,
    rd: row.rd,
    volatility: row.volatility,
    eloRating: row.elo_rating ?? INITIAL_ELO,
    gamesPlayed: row.games_played,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
  };
}

export function findUserByUsername(username) {
  const row = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(username);
  return normalizeUser(row);
}

export function findUserWithSecretByUsername(username) {
  return db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(username);
}

export function findUserById(id) {
  return normalizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
}

export function createUser(username, passwordHash, passwordSalt) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO users
       (username, password_hash, password_salt, rating, rd, volatility, elo_rating, created_at, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      username,
      passwordHash,
      passwordSalt,
      INITIAL_RATING,
      INITIAL_RD,
      INITIAL_VOLATILITY,
      INITIAL_ELO,
      now,
      now,
    );
  return findUserById(Number(result.lastInsertRowid));
}

export function touchUser(userId) {
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId,
  );
}

export function createSession(token, userId, days = 30) {
  const expires = new Date(Date.now() + days * 86400000).toISOString();
  db.prepare(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
  ).run(token, userId, expires);
}

export function getUserBySession(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, new Date().toISOString());
  return normalizeUser(row);
}

export function deleteSession(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getLeaderboard(limit = 100) {
  return db
    .prepare(
      `SELECT id, username, rating, rd, elo_rating, games_played, wins, losses, draws
       FROM users
       ORDER BY rating DESC, games_played DESC, username ASC
       LIMIT ?`,
    )
    .all(limit)
    .map((row, index) => ({
      rank: index + 1,
      id: row.id,
      username: row.username,
      rating: row.rating,
      rd: row.rd,
      eloRating: row.elo_rating ?? INITIAL_ELO,
      gamesPlayed: row.games_played,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
    }));
}

export function getUserStats(userId) {
  const user = findUserById(userId);
  if (!user) return null;
  const games = db
    .prepare(
      `SELECT id, mode, white_id, black_id, white_name, black_name, result,
              termination, white_rating_before, white_rating_after,
              black_rating_before, black_rating_after,
              white_elo_before, white_elo_after, black_elo_before,
              black_elo_after, finished_at
       FROM games
       WHERE white_id = ? OR black_id = ?
       ORDER BY finished_at DESC
       LIMIT 20`,
    )
    .all(userId, userId)
    .map((row) => {
      const isWhite = row.white_id === userId;
      const result = row.result;
      const outcome =
        result === '1/2-1/2'
          ? 'draw'
          : (result === '1-0' && isWhite) || (result === '0-1' && !isWhite)
            ? 'win'
            : 'loss';
      return {
        id: row.id,
        mode: row.mode,
        opponent: isWhite ? row.black_name : row.white_name,
        color: isWhite ? 'white' : 'black',
        outcome,
        termination: row.termination,
        ratingBefore: isWhite
          ? row.white_rating_before
          : row.black_rating_before,
        ratingAfter: isWhite
          ? row.white_rating_after
          : row.black_rating_after,
        eloBefore: isWhite ? row.white_elo_before : row.black_elo_before,
        eloAfter: isWhite ? row.white_elo_after : row.black_elo_after,
        finishedAt: row.finished_at,
      };
    });
  return { ...user, recentGames: games };
}

function applyGameResult(game) {
  const whiteId = game.whiteId ?? game.white.id;
  const blackId = game.blackId ?? game.black.id;
  const whiteUser = findUserById(whiteId);
  const blackUser = findUserById(blackId);
  const players = [
    { id: whiteId, color: 'white', user: whiteUser, opponent: blackUser },
    { id: blackId, color: 'black', user: blackUser, opponent: whiteUser },
  ];

  const ratingChanges = {};
  const results = {
    white:
      game.result === '1/2-1/2' ? 0.5 : game.result === '1-0' ? 1 : 0,
    black:
      game.result === '1/2-1/2' ? 0.5 : game.result === '0-1' ? 1 : 0,
  };

  for (const player of players) {
    const { user, opponent } = player;
    const score = results[player.color];
    const updated = updateGlicko(user, [
      {
        opponentRating: opponent.rating,
        opponentRd: opponent.rd,
        score,
      },
    ]);
    const eloAfter = updateElo(user, opponent.eloRating, score);
    const win = score === 1;
    const draw = score === 0.5;
    const loss = score === 0;
    db.prepare(
      `UPDATE users
       SET rating = ?, rd = ?, volatility = ?, elo_rating = ?,
           games_played = games_played + 1,
           wins = wins + ?, losses = losses + ?, draws = draws + ?
       WHERE id = ?`,
    ).run(
      updated.rating,
      updated.rd,
      updated.volatility,
      eloAfter,
      win ? 1 : 0,
      loss ? 1 : 0,
      draw ? 1 : 0,
      player.id,
    );
    ratingChanges[player.color] = {
      before: user.rating,
      after: updated.rating,
      rd: updated.rd,
      change: updated.rating - user.rating,
      eloBefore: user.eloRating,
      eloAfter,
      eloChange: eloAfter - user.eloRating,
    };
  }

  return ratingChanges;
}

export function saveFinishedGame(game, pgn) {
  const now = new Date().toISOString();
  const whiteId = game.whiteId ?? game.white?.id ?? null;
  const blackId = game.blackId ?? game.black?.id ?? null;
  const whiteName = game.whiteName ?? game.white?.username ?? 'White';
  const blackName = game.blackName ?? game.black?.username ?? 'Black';
  let ratingChanges = null;
  let whiteAfter = null;
  let blackAfter = null;
  let whiteBefore = null;
  let blackBefore = null;
  let whiteEloBefore = null;
  let whiteEloAfter = null;
  let blackEloBefore = null;
  let blackEloAfter = null;

  if (game.rated && whiteId && blackId) {
    ratingChanges = applyGameResult(game);
    whiteBefore = ratingChanges.white.before;
    whiteAfter = ratingChanges.white.after;
    blackBefore = ratingChanges.black.before;
    blackAfter = ratingChanges.black.after;
    whiteEloBefore = ratingChanges.white.eloBefore;
    whiteEloAfter = ratingChanges.white.eloAfter;
    blackEloBefore = ratingChanges.black.eloBefore;
    blackEloAfter = ratingChanges.black.eloAfter;
  }

  db.prepare(
    `INSERT INTO games
     (id, mode, white_id, black_id, white_name, black_name, result, termination,
      pgn, white_rating_before, black_rating_before, white_rating_after,
      black_rating_after, white_elo_before, white_elo_after,
      black_elo_before, black_elo_after, rated, created_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    game.id,
    game.mode,
    whiteId,
    blackId,
    whiteName,
    blackName,
    game.result,
    game.termination,
    pgn,
    whiteBefore,
    blackBefore,
    whiteAfter,
    blackAfter,
    whiteEloBefore,
    whiteEloAfter,
    blackEloBefore,
    blackEloAfter,
    game.rated ? 1 : 0,
    game.createdAt,
    now,
  );

  return ratingChanges;
}

export function closeStore() {
  db.close();
}
