import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const dbPath = path.join(os.tmpdir(), `chess-test-${Date.now()}.sqlite`);
const port = 4391 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(pathname, options = {}) {
  const response = await fetch(`${base}${pathname}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const body = await response.json();
  return { response, body };
}

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await wait(100);
  }
  throw new Error('server did not start');
}

function openSocket(token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages = [];
  ws.on('message', (data) => {
    try {
      messages.push(JSON.parse(String(data)));
    } catch {
      // Ignore malformed test messages.
    }
  });
  const opened = new Promise((resolve, reject) => {
    ws.on('open', () => {
      if (token) ws.send(JSON.stringify({ type: 'auth', token }));
      resolve();
    });
    ws.on('error', reject);
  });
  return { ws, messages, opened };
}

async function waitForMessage(client, predicate, timeout = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = client.messages.find(predicate);
    if (found) return found;
    await wait(30);
  }
  throw new Error(
    `Timed out waiting for message. Got: ${JSON.stringify(client.messages.slice(-5))}`,
  );
}

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port),
    CHESS_DB_PATH: dbPath,
    CHESS_CLOCK_SCALE: '0.01',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

test.before(async () => {
  await waitForServer();
});

test.after(async () => {
  server.kill();
  await wait(120);
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true });
  }
});

test('health, register, login, leaderboard and stats API', async () => {
  const health = await api('/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.body.ok, true);

  const registered = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'alpha', password: 'secret123' }),
  });
  assert.equal(registered.response.status, 201);
  assert.equal(registered.body.user.rating, 1500);
  assert.equal(registered.body.user.rd, 350);
  assert.equal(registered.body.user.eloRating, 1500);

  const duplicate = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'alpha', password: 'secret123' }),
  });
  assert.equal(duplicate.response.status, 409);

  const wrong = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'alpha', password: 'wrong' }),
  });
  assert.equal(wrong.response.status, 401);

  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'alpha', password: 'secret123' }),
  });
  assert.equal(login.response.status, 200);
  assert.ok(login.body.token);

  const stats = await api('/api/me', {
    headers: { Authorization: `Bearer ${login.body.token}` },
  });
  assert.equal(stats.response.status, 200);
  assert.equal(stats.body.user.username, 'alpha');

  const board = await api('/api/leaderboard');
  assert.equal(board.body.players[0].username, 'alpha');
});

test('online matchmaking, moves, ratings and leaderboard update', async () => {
  const a = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'beta', password: 'secret123' }),
  });
  const b = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'gamma', password: 'secret123' }),
  });
  const ca = openSocket(a.body.token);
  const cb = openSocket(b.body.token);
  await Promise.all([ca.opened, cb.opened]);
  await Promise.all([
    waitForMessage(ca, (m) => m.type === 'auth:ok'),
    waitForMessage(cb, (m) => m.type === 'auth:ok'),
  ]);

  ca.ws.send(JSON.stringify({ type: 'queue:join', timeControl: 'rapid5' }));
  cb.ws.send(JSON.stringify({ type: 'queue:join', timeControl: 'rapid5' }));
  const matchA = await waitForMessage(ca, (m) => m.type === 'queue:matched');
  const matchB = await waitForMessage(cb, (m) => m.type === 'queue:matched');
  assert.equal(matchA.game.id, matchB.game.id);

  const whiteWhats = matchA.game.white.username === 'beta' ? ca : cb;
  const blackWhats = whiteWhats === ca ? cb : ca;
  whiteWhats.ws.send(
    JSON.stringify({ type: 'game:move', from: 'e2', to: 'e4' }),
  );
  await waitForMessage(
    whiteWhats,
    (m) =>
      m.type === 'game:update' &&
      m.game.moves.length === 1 &&
      m.game.moves[0].san === 'e4',
  );

  blackWhats.ws.send(JSON.stringify({ type: 'game:resign' }));
  const finished = await waitForMessage(
    whiteWhats,
    (m) => m.type === 'game:update' && m.game.finished,
  );
  assert.equal(finished.game.result, '1-0');
  assert.equal(finished.game.termination, 'resignation');
  assert.ok(finished.game.ratingChanges);
  assert.ok(finished.game.ratingChanges.white.after > 1500);
  assert.ok(finished.game.ratingChanges.black.after < 1500);
  assert.ok(finished.game.ratingChanges.white.eloAfter > 1500);
  assert.ok(finished.game.ratingChanges.black.eloAfter < 1500);

  const board = await api('/api/leaderboard');
  const beta = board.body.players.find((p) => p.username === 'beta');
  const gamma = board.body.players.find((p) => p.username === 'gamma');
  const winnerName = finished.game.result === '1-0'
    ? finished.game.white.username
    : finished.game.black.username;
  const winner = board.body.players.find((p) => p.username === winnerName);
  const loser = board.body.players.find((p) => p.username !== winnerName && ['beta', 'gamma'].includes(p.username));
  assert.equal(winner.gamesPlayed, 1);
  assert.equal(winner.wins, 1);
  assert.equal(loser.losses, 1);
  assert.ok(winner.rating > loser.rating);
  assert.ok(winner.eloRating > loser.eloRating);

  ca.ws.close();
  cb.ws.close();
});

test('server clock times out a player and flags the opponent', async () => {
  const a = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'delta', password: 'secret123' }),
  });
  const b = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'epsilon', password: 'secret123' }),
  });
  const ca = openSocket(a.body.token);
  const cb = openSocket(b.body.token);
  await Promise.all([ca.opened, cb.opened]);
  await Promise.all([
    waitForMessage(ca, (m) => m.type === 'auth:ok'),
    waitForMessage(cb, (m) => m.type === 'auth:ok'),
  ]);

  ca.ws.send(JSON.stringify({ type: 'queue:join', timeControl: 'blitz3' }));
  cb.ws.send(JSON.stringify({ type: 'queue:join', timeControl: 'blitz3' }));
  const match = await waitForMessage(ca, (m) => m.type === 'queue:matched');

  const finished = await waitForMessage(
    ca,
    (m) => m.type === 'game:update' && m.game.finished,
    6000,
  );
  assert.equal(finished.game.termination, 'timeout');
  assert.ok(['1-0', '0-1'].includes(finished.game.result));
  assert.equal(finished.game.id, match.game.id);

  ca.ws.close();
  cb.ws.close();
});

test('challenge flow invites a specific online player', async () => {
  const a = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'zeta', password: 'secret123' }),
  });
  const b = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'eta', password: 'secret123' }),
  });
  const ca = openSocket(a.body.token);
  const cb = openSocket(b.body.token);
  await Promise.all([ca.opened, cb.opened]);
  await Promise.all([
    waitForMessage(ca, (m) => m.type === 'auth:ok'),
    waitForMessage(cb, (m) => m.type === 'auth:ok'),
  ]);

  ca.ws.send(
    JSON.stringify({
      type: 'challenge:create',
      targetId: b.body.user.id,
      timeControl: 'rapid10',
    }),
  );
  const incoming = await waitForMessage(cb, (m) => m.type === 'challenge:incoming');
  assert.equal(incoming.challenge.from.username, 'zeta');
  assert.equal(incoming.challenge.timeControl.label, '10+5');

  cb.ws.send(
    JSON.stringify({
      type: 'challenge:accept',
      challengeId: incoming.challenge.id,
    }),
  );
  const matched = await waitForMessage(ca, (m) => m.type === 'queue:matched');
  assert.ok(matched.game.id);
  assert.equal(matched.game.label, '10+5');

  ca.ws.send(JSON.stringify({ type: 'game:resign' }));
  ca.ws.close();
  cb.ws.close();
});

test('custom structured time control is accepted and matched', async () => {
  const a = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'theta', password: 'secret123' }),
  });
  const b = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: 'iota', password: 'secret123' }),
  });
  const ca = openSocket(a.body.token);
  const cb = openSocket(b.body.token);
  await Promise.all([ca.opened, cb.opened]);
  await Promise.all([
    waitForMessage(ca, (m) => m.type === 'auth:ok'),
    waitForMessage(cb, (m) => m.type === 'auth:ok'),
  ]);
  const custom = { initial: 17 * 60, increment: 0 };
  ca.ws.send(JSON.stringify({ type: 'queue:join', timeControl: custom }));
  cb.ws.send(JSON.stringify({ type: 'queue:join', timeControl: custom }));
  const match = await waitForMessage(ca, (m) => m.type === 'queue:matched');
  assert.equal(match.game.label, '17 min');
  assert.equal(match.game.initialMs, 10200);
  ca.ws.send(JSON.stringify({ type: 'game:resign' }));
  ca.ws.close();
  cb.ws.close();
});
