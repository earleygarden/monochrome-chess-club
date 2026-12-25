import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { Chess } from 'chess.js';
import * as sea from 'node:sea';
import {
  createSession,
  createUser,
  deleteSession,
  findUserById,
  findUserByUsername,
  findUserWithSecretByUsername,
  getLeaderboard,
  getUserBySession,
  getUserStats,
  saveFinishedGame,
  touchUser,
} from './store.js';
import {
  hashPassword,
  newSessionToken,
  validatePassword,
  validateUsername,
  verifyPassword,
} from './auth.js';
import {
  DEFAULT_TIME_CONTROL,
  isSameTimeControl,
  normalizeTimeControl,
} from '../shared/timeControls.js';

const isPackaged = sea.isSea();
const projectRoot = isPackaged
  ? process.cwd()
  : path.resolve(
      typeof __dirname !== 'undefined'
        ? __dirname
        : path.dirname(fileURLToPath(import.meta.url)),
      '..',
    );
const PORT = Number(process.env.PORT || (isPackaged ? 0 : 4177));
const HOST = process.env.CHESS_HOST || '127.0.0.1';

const app = express();
app.use(express.json({ limit: '64kb' }));

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function requireAuth(req, res, next) {
  const user = getUserBySession(getBearerToken(req));
  if (!user) {
    res.status(401).json({ error: 'Please sign in to your account.' });
    return;
  }
  req.user = user;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/auth/register', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = req.body?.password;
  const usernameError = validateUsername(username);
  if (usernameError) {
    res.status(400).json({ error: usernameError });
    return;
  }
  const passwordError = validatePassword(password);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }
  if (findUserByUsername(username)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  const { hash, salt } = hashPassword(password);
  const user = createUser(username, hash, salt);
  const token = newSessionToken();
  createSession(token, user.id);
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = req.body?.password;
  const row = findUserWithSecretByUsername(username);
  if (!row || typeof password !== 'string' || !verifyPassword(password, row.password_salt, row.password_hash)) {
    res.status(401).json({ error: 'Incorrect username or password.' });
    return;
  }
  touchUser(row.id);
  const token = newSessionToken();
  createSession(token, row.id);
  res.json({ token, user: findUserById(row.id) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) deleteSession(token);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: getUserStats(req.user.id) });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({ players: getLeaderboard(100) });
});

app.get('/api/players', (_req, res) => {
  res.json({
    players: getLeaderboard(100).map((player) => ({
      ...player,
      online: isUserOnline(player.id),
    })),
  });
});

const servers = new Map();
const clients = new Set();
const queue = [];
const challenges = new Map();
let gameSequence = 0;
let challengeSequence = 0;
const CLOCK_SCALE = Math.max(0.0001, Number(process.env.CHESS_CLOCK_SCALE || 1));

function isUserOnline(userId) {
  for (const client of clients.values()) {
    if (client.user?.id === userId && client.ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastGame(game) {
  const payload = {
    type: 'game:update',
    game: serializeGame(game),
  };
  for (const client of clients.values()) {
    if (
      client.user?.id === game.white.userId ||
      client.user?.id === game.black.userId
    ) {
      send(client.ws, payload);
    }
  }
}

function projectedClock(game, side) {
  if (game.finished) return Math.max(0, game.clock[side]);
  const turn = game.chess.turn() === 'w' ? 'white' : 'black';
  if (turn !== side) return Math.max(0, game.clock[side]);
  return Math.max(
    0,
    game.clock[side] - Math.max(0, Date.now() - game.lastMoveAt),
  );
}

function serializeGame(game) {
  return {
    id: game.id,
    mode: 'online',
    label: game.timeControl.label,
    fen: game.chess.fen(),
    turn: game.chess.turn(),
    moves: game.chess.history({ verbose: true }).map((move) => ({
      from: move.from,
      to: move.to,
      san: move.san,
      promotion: move.promotion,
    })),
    white: {
      id: game.white.id,
      username: game.white.username,
      rating: game.white.rating,
      eloRating: game.white.eloRating,
      timeMs: projectedClock(game, 'white'),
    },
    black: {
      id: game.black.id,
      username: game.black.username,
      rating: game.black.rating,
      eloRating: game.black.eloRating,
      timeMs: projectedClock(game, 'black'),
    },
    initialMs: Math.round(game.timeControl.initial * 1000 * CLOCK_SCALE),
    incrementMs: Math.round(game.timeControl.increment * 1000 * CLOCK_SCALE),
    running: !game.finished,
    finished: game.finished,
    result: game.result,
    termination: game.termination,
    drawOffers: game.drawOffers,
    ratingChanges: game.ratingChanges,
    lastMoveAt: game.lastMoveAt,
  };
}

function sendError(ws, message) {
  send(ws, { type: 'error', message });
}

function leaveQueue(client) {
  const index = queue.indexOf(client);
  if (index >= 0) queue.splice(index, 1);
  broadcastQueueCount();
}

function broadcastQueueCount() {
  const payload = { type: 'queue:count', count: queue.length };
  for (const waiting of queue) send(waiting.ws, payload);
}

function broadcastPresence() {
  for (const client of clients.values()) {
    if (client.user) send(client.ws, { type: 'presence:update' });
  }
}

function findOpenClientForUser(userId) {
  for (const client of clients.values()) {
    if (
      client.user?.id === userId &&
      client.ws.readyState === WebSocket.OPEN
    ) {
      return client;
    }
  }
  return null;
}

function clearChallengesForClient(client, notify = true) {
  for (const [id, challenge] of challenges) {
    if (
      challenge.from.userId === client.user?.id ||
      challenge.to.userId === client.user?.id
    ) {
      clearTimeout(challenge.timer);
      challenges.delete(id);
      if (notify) {
        const otherId =
          challenge.from.userId === client.user?.id
            ? challenge.to.userId
            : challenge.from.userId;
        const otherClient = findOpenClientForUser(otherId);
        if (otherClient) {
          send(otherClient.ws, {
            type: 'challenge:closed',
            challengeId: id,
            reason: 'cancelled',
          });
        }
      }
    }
  }
}

function sendPresenceToAll() {
  broadcastPresence();
}

function findActiveGame(client) {
  if (!client.gameId) return null;
  const game = servers.get(client.gameId);
  if (!game) {
    client.gameId = null;
    return null;
  }
  return game;
}

function matchQueue() {
  for (let i = 0; i < queue.length; i += 1) {
    const first = queue[i];
    if (first.ws.readyState !== WebSocket.OPEN) {
      queue.splice(i, 1);
      i -= 1;
      continue;
    }
    const matchIndex = queue.findIndex(
      (candidate, index) =>
        index !== i &&
        candidate.ws.readyState === WebSocket.OPEN &&
        candidate.user.id !== first.user.id &&
        isSameTimeControl(candidate.queueTimeControl, first.queueTimeControl),
    );
    if (matchIndex < 0) continue;
    const second = queue[matchIndex];
    queue.splice(Math.max(i, matchIndex), 1);
    queue.splice(Math.min(i, matchIndex), 1);
    const game = createOnlineGame(first, second, first.queueTimeControl);
    send(first.ws, { type: 'queue:matched', game: serializeGame(game) });
    send(second.ws, { type: 'queue:matched', game: serializeGame(game) });
    i = -1;
  }
}

function createOnlineGame(
  firstClient,
  secondClient,
  requestedTimeControl = DEFAULT_TIME_CONTROL,
) {
  const [whiteClient, blackClient] =
    crypto.randomInt(2) === 0
      ? [firstClient, secondClient]
      : [secondClient, firstClient];
  const timeControl = normalizeTimeControl(requestedTimeControl);
  gameSequence += 1;
  const game = {
    id: `g_${Date.now().toString(36)}_${gameSequence}`,
    mode: 'online',
    rated: true,
    timeControl,
    chess: new Chess(),
    createdAt: new Date().toISOString(),
    whiteId: whiteClient.user.id,
    blackId: blackClient.user.id,
    white: {
      id: whiteClient.user.id,
      userId: whiteClient.user.id,
      username: whiteClient.user.username,
      rating: whiteClient.user.rating,
      eloRating: whiteClient.user.eloRating,
    },
    black: {
      id: blackClient.user.id,
      userId: blackClient.user.id,
      username: blackClient.user.username,
      rating: blackClient.user.rating,
      eloRating: blackClient.user.eloRating,
    },
    clock: {
      white: timeControl.initial * 1000 * CLOCK_SCALE,
      black: timeControl.initial * 1000 * CLOCK_SCALE,
    },
    finished: false,
    result: null,
    termination: null,
    drawOffers: { white: false, black: false },
    lastMoveAt: Date.now(),
    ratingChanges: null,
  };
  game.timer = setInterval(() => checkClock(game), 200);
  servers.set(game.id, game);
  whiteClient.gameId = game.id;
  blackClient.gameId = game.id;
  whiteClient.queueTimeControl = null;
  blackClient.queueTimeControl = null;
  broadcastQueueCount();
  return game;
}

function checkClock(game) {
  if (game.finished) return;
  const turn = game.chess.turn() === 'w' ? 'white' : 'black';
  const now = Date.now();
  const elapsed = now - game.lastMoveAt;
  if (game.clock[turn] - elapsed <= 0) {
    game.clock[turn] = 0;
    const winner = turn === 'white' ? '0-1' : '1-0';
    finishGame(game, winner, 'timeout');
  }
}

function finishGame(game, result, termination) {
  if (game.finished) return;
  game.finished = true;
  game.result = result;
  game.termination = termination;
  clearInterval(game.timer);
  if (game.disconnectTimer) clearTimeout(game.disconnectTimer);
  const pgn = game.chess.pgn();
  game.ratingChanges = saveFinishedGame(game, pgn);
  broadcastGame(game);
}

function applyMove(game, client, move) {
  if (game.finished) return sendError(client.ws, 'This game has already ended.');
  const side = game.chess.turn() === 'w' ? 'white' : 'black';
  if (game[side].userId !== client.user.id) {
    return sendError(client.ws, 'It is not your turn.');
  }
  try {
    game.chess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion || 'q',
    });
  } catch {
    return sendError(client.ws, 'That move is not legal in chess.');
  }

  const now = Date.now();
  const elapsed = Math.max(0, now - game.lastMoveAt);
  game.clock[side] = Math.max(0, game.clock[side] - elapsed);
  game.clock[side] += game.timeControl.increment * 1000 * CLOCK_SCALE;
  game.lastMoveAt = now;
  game.drawOffers = { white: false, black: false };

  if (game.chess.isGameOver()) {
    if (game.chess.isCheckmate()) {
      finishGame(game, side === 'white' ? '1-0' : '0-1', 'checkmate');
    } else {
      const reason = game.chess.isStalemate()
        ? 'stalemate'
        : game.chess.isThreefoldRepetition()
          ? 'repetition'
          : game.chess.isInsufficientMaterial()
            ? 'insufficient_material'
            : 'fifty_move';
      finishGame(game, '1/2-1/2', reason);
    }
    return;
  }
  broadcastGame(game);
}

function handleResign(game, client) {
  if (game.finished) return;
  const side = game.white.userId === client.user.id ? 'white' : 'black';
  finishGame(game, side === 'white' ? '0-1' : '1-0', 'resignation');
}

function handleDrawOffer(game, client) {
  if (game.finished || game.chess.history().length < 4) return;
  const side = game.white.userId === client.user.id ? 'white' : 'black';
  if (game.drawOffers[side]) return;
  game.drawOffers[side] = true;
  broadcastGame(game);
}

function handleDrawResponse(game, client, accept) {
  if (game.finished) return;
  const side = game.white.userId === client.user.id ? 'white' : 'black';
  const opponentSide = side === 'white' ? 'black' : 'white';
  if (!game.drawOffers[opponentSide]) return;
  if (accept) {
    finishGame(game, '1/2-1/2', 'agreement');
  } else {
    game.drawOffers = { white: false, black: false };
    broadcastGame(game);
  }
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    rating: user.rating,
    rd: user.rd,
    eloRating: user.eloRating,
    gamesPlayed: user.gamesPlayed,
    wins: user.wins,
    losses: user.losses,
    draws: user.draws,
  };
}

function findOpenGameForUser(userId) {
  for (const game of servers.values()) {
    if (!game.finished && (game.white.userId === userId || game.black.userId === userId)) {
      return game;
    }
  }
  return null;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const client = { ws, user: null, gameId: null, queueTimeControl: null };
  clients.add(client);

  ws.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      return sendError(ws, 'Malformed message.');
    }

    if (message.type === 'auth') {
      const user = getUserBySession(message.token);
      if (!user) {
        send(ws, { type: 'auth:invalid' });
        return;
      }
      client.user = user;
      const existing = findOpenGameForUser(user.id);
      if (existing) {
        client.gameId = existing.id;
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = null;
        }
      }
      send(ws, {
        type: 'auth:ok',
        user: publicUser(user),
        game: existing ? serializeGame(existing) : null,
      });
      sendPresenceToAll();
      return;
    }

    if (!client.user) {
      return sendError(ws, 'Please sign in to your account.');
    }

    if (message.type === 'queue:join') {
      leaveQueue(client);
      if (findOpenGameForUser(client.user.id)) {
        return sendError(ws, 'You are already in a game.');
      }
      client.queueTimeControl = normalizeTimeControl(message.timeControl);
      queue.push(client);
      send(ws, {
        type: 'queue:waiting',
        timeControl: client.queueTimeControl,
      });
      matchQueue();
      return;
    }

    if (message.type === 'queue:leave') {
      leaveQueue(client);
      send(ws, { type: 'queue:left' });
      return;
    }

    if (message.type === 'challenge:create') {
      const targetId = Number(message.targetId);
      if (targetId === client.user.id) {
        return sendError(ws, 'You cannot challenge yourself.');
      }
      const targetClient = findOpenClientForUser(targetId);
      const targetUser = findUserById(targetId);
      if (!targetUser) return sendError(ws, 'Player not found.');
      if (!targetClient) return sendError(ws, 'That player is offline.');
      if (
        findOpenGameForUser(client.user.id) ||
        findOpenGameForUser(targetId)
      ) {
        return sendError(ws, 'One of the players is already in a game.');
      }
      clearChallengesForClient(client);
      clearChallengesForClient(targetClient);
      challengeSequence += 1;
      const id = `c_${Date.now().toString(36)}_${challengeSequence}`;
      const timeControl = normalizeTimeControl(message.timeControl);
      const challenge = {
        id,
        from: { userId: client.user.id, username: client.user.username },
        to: { userId: targetUser.id, username: targetUser.username },
        timeControl,
        timer: null,
      };
      challenge.timer = setTimeout(() => {
        if (!challenges.has(id)) return;
        challenges.delete(id);
        const fromClient = findOpenClientForUser(challenge.from.userId);
        const toClient = findOpenClientForUser(challenge.to.userId);
        if (fromClient) {
          send(fromClient.ws, {
            type: 'challenge:closed',
            challengeId: id,
            reason: 'expired',
          });
        }
        if (toClient) {
          send(toClient.ws, {
            type: 'challenge:closed',
            challengeId: id,
            reason: 'expired',
          });
        }
      }, 30000);
      challenges.set(id, challenge);
      send(ws, {
        type: 'challenge:sent',
        challenge: {
          id,
          to: challenge.to,
          timeControl,
        },
      });
      send(targetClient.ws, {
        type: 'challenge:incoming',
        challenge: {
          id,
          from: challenge.from,
          timeControl,
        },
      });
      return;
    }

    if (message.type === 'challenge:accept') {
      const challenge = challenges.get(message.challengeId);
      if (!challenge || challenge.to.userId !== client.user.id) {
        return sendError(ws, 'This challenge has expired.');
      }
      const fromClient = findOpenClientForUser(challenge.from.userId);
      if (!fromClient) {
        clearTimeout(challenge.timer);
        challenges.delete(challenge.id);
        return sendError(ws, 'Your opponent went offline.');
      }
      if (
        findOpenGameForUser(client.user.id) ||
        findOpenGameForUser(challenge.from.userId)
      ) {
        return sendError(ws, 'One of the players is already in a game.');
      }
      clearTimeout(challenge.timer);
      challenges.delete(challenge.id);
      clearChallengesForClient(client, false);
      clearChallengesForClient(fromClient, false);
      const game = createOnlineGame(
        fromClient,
        client,
        challenge.timeControl,
      );
      send(fromClient.ws, { type: 'queue:matched', game: serializeGame(game) });
      send(client.ws, { type: 'queue:matched', game: serializeGame(game) });
      return;
    }

    if (
      message.type === 'challenge:decline' ||
      message.type === 'challenge:cancel'
    ) {
      const challenge = challenges.get(message.challengeId);
      if (!challenge) return;
      const allowed =
        (message.type === 'challenge:decline' &&
          challenge.to.userId === client.user.id) ||
        (message.type === 'challenge:cancel' &&
          challenge.from.userId === client.user.id);
      if (!allowed) return;
      clearTimeout(challenge.timer);
      challenges.delete(challenge.id);
      const otherId =
        message.type === 'challenge:decline'
          ? challenge.from.userId
          : challenge.to.userId;
      const otherClient = findOpenClientForUser(otherId);
      if (otherClient) {
        send(otherClient.ws, {
          type: 'challenge:closed',
          challengeId: challenge.id,
          reason:
            message.type === 'challenge:decline' ? 'declined' : 'cancelled',
        });
      }
      send(ws, {
        type: 'challenge:closed',
        challengeId: challenge.id,
        reason:
          message.type === 'challenge:decline' ? 'declined' : 'cancelled',
      });
      return;
    }

    const game = findActiveGame(client);
    if (!game) {
      if (message.type === 'game:sync') {
        return send(ws, { type: 'game:none' });
      }
      return;
    }

    if (message.type === 'game:sync') {
      send(ws, { type: 'game:update', game: serializeGame(game) });
    } else if (message.type === 'game:move') {
      applyMove(game, client, message);
    } else if (message.type === 'game:resign') {
      handleResign(game, client);
    } else if (message.type === 'game:draw:offer') {
      handleDrawOffer(game, client);
    } else if (message.type === 'game:draw:accept') {
      handleDrawResponse(game, client, true);
    } else if (message.type === 'game:draw:decline') {
      handleDrawResponse(game, client, false);
    } else if (message.type === 'game:leave') {
      if (!game.finished) {
        const side = game.white.userId === client.user.id ? 'white' : 'black';
        finishGame(game, side === 'white' ? '0-1' : '1-0', 'abandonment');
      }
      client.gameId = null;
      send(ws, { type: 'game:none' });
    }
  });

  ws.on('close', () => {
    leaveQueue(client);
    clearChallengesForClient(client);
    const game = findActiveGame(client);
    if (game && !game.finished) {
      const stillConnected = [...clients].some(
        (other) =>
          other !== client &&
          other.ws.readyState === WebSocket.OPEN &&
          other.user?.id === client.user?.id,
      );
      if (!stillConnected) {
        clearTimeout(game.disconnectTimer);
        game.disconnectTimer = setTimeout(() => {
          const side = game.white.userId === client.user.id ? 'white' : 'black';
          finishGame(game, side === 'white' ? '0-1' : '1-0', 'disconnection');
        }, 20000);
      }
    }
    clients.delete(client);
    sendPresenceToAll();
  });
});

const distDir = path.join(projectRoot, 'dist');
function assetContentType(assetPath) {
  const ext = path.extname(assetPath).toLowerCase();
  return (
    {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.ttf': 'font/ttf',
      '.wasm': 'application/wasm',
      '.txt': 'text/plain; charset=utf-8',
      '.png': 'image/png',
    }[ext] || 'application/octet-stream'
  );
}

function servePackagedAsset(req, res) {
  const cleanPath = req.path === '/' ? '/index.html' : req.path;
  const assetKey = `dist${cleanPath}`;
  try {
    const asset = sea.getRawAsset(assetKey);
    res.setHeader('Content-Type', assetContentType(assetKey));
    res.setHeader('Cache-Control', cleanPath === '/index.html' ? 'no-cache' : 'public, max-age=31536000, immutable');
    res.send(Buffer.from(asset));
    return true;
  } catch {
    return false;
  }
}

if (isPackaged) {
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    if (servePackagedAsset(req, res)) return;
    try {
      const asset = sea.getRawAsset('dist/index.html');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(Buffer.from(asset));
      return;
    } catch {
      return next();
    }
  });
} else if (!process.env.VITE_DEV && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

function openBrowser(url) {
  if (process.env.CHESS_NO_BROWSER === '1') return;
  try {
    const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args =
      process.platform === 'win32'
        ? ['/c', 'start', '', url]
        : [url];
    spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    console.log(`Open this address in your browser: ${url}`);
  }
}

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : PORT;
  const url = `http://${HOST}:${actualPort}`;
  console.log(`Chess server listening on ${url}`);
  if (isPackaged) openBrowser(url);
});
