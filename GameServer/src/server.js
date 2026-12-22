'use strict';

// Royal Ludo game server.
//
//   WebSocket  /ws                       realtime matches (see docs/INTEGRATION.md)
//   REST       /api/v1/ludo/...          leaderboard, health
//   REST       /api/v1/games/session/extend   sliding session, same contract as the other games
//   Static     /royal_ludo/               the Unity WebGL build (Builds/WebGL)
//
// Run:  npm install   then   npm start      (PORT defaults to 5002)

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const { Wallet, PERIODS, SCOPES } = require('./wallet');
const identity = require('./identity');
const { Lobby, ALLOWED_FEES } = require('./lobby');
const { Friends } = require('./friends');

const PORT = Number(process.env.PORT || 5002);
const GAME_KEY = process.env.GAME_KEY || 'royal_ludo';
const BUILD_DIR = path.resolve(process.env.BUILD_DIR || path.join(__dirname, '..', '..', 'Builds', 'WebGL'));

// Where players and rankings are kept; "off" keeps them in memory only.
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'players.json');

const wallet = new Wallet(DATA_FILE === 'off' ? '' : path.resolve(DATA_FILE));
const lobby = new Lobby(wallet);
const friends = new Friends(wallet, lobby, wallet.file ? path.join(path.dirname(wallet.file), 'reports.jsonl') : '');
lobby.onStart = (ids) => friends.playedTogether(ids);

const app = express();
app.use(cors());
app.use(express.json());

// ── WebGL build ────────────────────────────────────────────────────────────
// Unity's compressed build files need Content-Encoding set by the server.
function webglHeaders(res, filePath) {
  const types = { '.js': 'application/javascript', '.wasm': 'application/wasm', '.data': 'application/octet-stream' };
  for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']]) {
    if (!filePath.endsWith(ext)) continue;
    res.setHeader('Content-Encoding', enc);
    const inner = path.extname(filePath.slice(0, -ext.length));
    res.setHeader('Content-Type', types[inner] || 'application/octet-stream');
  }
  if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
}
app.use(`/${GAME_KEY}`, express.static(BUILD_DIR, { setHeaders: webglHeaders }));
app.get('/', (_req, res) => res.redirect(`/${GAME_KEY}/`));

// ── REST ───────────────────────────────────────────────────────────────────
app.get('/api/v1/ludo/health', (_req, res) => {
  res.json({ ok: true, matches: lobby.matches.size, rooms: lobby.rooms.size, build: fs.existsSync(BUILD_DIR) });
});

app.get('/api/v1/ludo/config', (_req, res) => {
  res.json({ gameKey: GAME_KEY, fees: ALLOWED_FEES, turnSeconds: 15 });
});

// ?period=daily | weekly | all, ?scope=global | friends | country. The viewer is recognised by the session token, or
// by X-Device-Id for guests, to mark their own row.
app.get('/api/v1/ludo/leaderboard', (req, res) => {
  const period = String(req.query.period || 'all');
  if (!PERIODS.includes(period)) return res.status(400).json({ error: `period must be one of ${PERIODS.join(', ')}` });
  const scope = String(req.query.scope || 'global');
  if (!SCOPES.includes(scope)) return res.status(400).json({ error: `scope must be one of ${SCOPES.join(', ')}` });
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const device = req.headers['x-device-id'];
  const viewer = token ? identity.idFromToken(token) : device ? identity.idFromDevice(device) : '';
  res.set('Cache-Control', 'no-store');
  res.json(wallet.leaderboard(period, viewer || '', 50, scope));
});

// Sliding session: the launch token is short-lived, so the game swaps it for
// a fresh one before it expires. A real backend validates and re-signs.
app.post('/api/v1/games/session/extend', (req, res) => {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ error: 'missing token' });
  res.json({ data: { token: auth.slice(7), expiresIn: 900 } });
});

// ── WebSocket ──────────────────────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (socket) => {
  const client = {
    id: null, name: 'Player', avatar: 1, level: 1, frame: 'frame_gold', match: null, queueKey: null, roomCode: null,
    sendRaw(text) { if (socket.readyState === 1) socket.send(text); },
    send(msg) { this.sendRaw(JSON.stringify(msg)); },
    error(code, message, extra) { this.send({ t: 'error', code, message, ...extra }); },
  };
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });

  socket.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'hello') {
      const token = String(msg.token || '');
      const id = token ? identity.idFromToken(token) : identity.idFromDevice(msg.deviceId);
      if (!id) return client.error('bad_token', 'Your session has ended. Please reopen the game.');
      if (client.id && client.id !== id) friends.disconnected(client);
      client.id = id;
      friends.connected(client);
      client.name = String(msg.name || 'Player').slice(0, 18);
      client.avatar = Math.max(1, Math.min(24, Number(msg.avatar) || 1));
      client.level = Math.max(1, Math.min(999, Math.floor(Number(msg.level)) || 1));
      const country = /^[A-Za-z]{2}$/.test(msg.country || '') ? msg.country.toUpperCase() : '';
      client.frame = String(msg.frame || 'frame_gold').slice(0, 24);
      // Without a host backend the client's own balance is trusted (dev only).
      if (!token) wallet.seed(client.id, Number(msg.coins));
      const p = wallet.describe(client.id, client.name, client.avatar, client.level, country);
      const existing = lobby.findSeat(client.id);
      client.send({ t: 'welcome', playerId: client.id, coins: p.coins, gems: p.gems, inMatch: !!existing });
      if (existing) existing.match.reattach(existing.seat, client);
      return;
    }
    if (!client.id) return client.error('no_hello', 'Say hello first.');

    switch (msg.t) {
      case 'ping': client.send({ t: 'pong' }); break;
      case 'queue': lobby.queue(client, msg); break;
      case 'cancel': lobby.cancel(client); break;
      case 'createRoom': lobby.createRoom(client, msg); break;
      case 'joinRoom': lobby.joinRoom(client, msg); break;
      case 'startRoom': lobby.startRoom(client); break;
      case 'leaveRoom': lobby.leaveRoom(client); break;
      case 'kickGuest': lobby.kickGuest(client, msg); break;
      case 'friends': friends.sendList(client); break;
      case 'searchPlayers': friends.search(client, msg.text); break;
      case 'addFriend': friends.add(client, msg.id); break;
      case 'removeFriend': friends.remove(client, msg.id); break;
      case 'inviteFriend': friends.invite(client, msg.id); break;
      case 'report': friends.report(client, msg.id); break;
      case 'roll': case 'move': case 'emote': case 'leave': case 'back':
        if (client.match) client.match.handle(client, msg);
        break;
      default: break;
    }
  });

  socket.on('close', () => {
    friends.disconnected(client);
    lobby.disconnected(client);
  });
});

// Drop dead sockets so their seats go to bots.
setInterval(() => {
  for (const s of wss.clients) {
    if (!s.isAlive) { s.terminate(); continue; }
    s.isAlive = false;
    s.ping();
  }
}, 15000);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    wallet.save();
    process.exit(0);
  });
}

server.listen(PORT, () => {
  console.log(`Royal Ludo server on http://localhost:${PORT}  (ws: /ws, game: /${GAME_KEY}/)`);
  console.log(`Serving build from ${BUILD_DIR}${fs.existsSync(BUILD_DIR) ? '' : ' (not built yet)'}`);
  if (!identity.verifies) console.warn('Session tokens are NOT verified. Set JWT_SECRET or JWT_PUBLIC_KEY before going live.');
});
