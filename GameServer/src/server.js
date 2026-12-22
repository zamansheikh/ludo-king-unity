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
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const { Wallet } = require('./wallet');
const { Lobby, ALLOWED_FEES } = require('./lobby');

const PORT = Number(process.env.PORT || 5002);
const GAME_KEY = process.env.GAME_KEY || 'royal_ludo';
const BUILD_DIR = path.resolve(process.env.BUILD_DIR || path.join(__dirname, '..', '..', 'Builds', 'WebGL'));

const wallet = new Wallet();
const lobby = new Lobby(wallet);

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

app.get('/api/v1/ludo/leaderboard', (_req, res) => {
  res.json({ entries: wallet.leaderboard() });
});

// Sliding session: the launch token is short-lived, so the game swaps it for
// a fresh one before it expires. A real backend validates and re-signs.
app.post('/api/v1/games/session/extend', (req, res) => {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ error: 'missing token' });
  res.json({ token: auth.slice(7), expiresIn: 900 });
});

// ── WebSocket ──────────────────────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function idFromToken(token) {
  return 'u_' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
}

wss.on('connection', (socket) => {
  const client = {
    id: null, name: 'Player', avatar: 1, frame: 'frame_gold', match: null, queueKey: null, roomCode: null,
    sendRaw(text) { if (socket.readyState === 1) socket.send(text); },
    send(msg) { this.sendRaw(JSON.stringify(msg)); },
    error(code, message) { this.send({ t: 'error', code, message }); },
  };
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });

  socket.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'hello') {
      const token = String(msg.token || '');
      const device = String(msg.deviceId || '').replace(/[^\w-]/g, '').slice(0, 40);
      client.id = token ? idFromToken(token) : `d_${device || crypto.randomUUID()}`;
      client.name = String(msg.name || 'Player').slice(0, 18);
      client.avatar = Math.max(1, Math.min(24, Number(msg.avatar) || 1));
      client.frame = String(msg.frame || 'frame_gold').slice(0, 24);
      // Without a host backend the client's own balance is trusted (dev only).
      const p = token ? wallet.get(client.id) : wallet.seed(client.id, Number(msg.coins), client.name);
      p.name = client.name;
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
      case 'roll': case 'move': case 'emote': case 'leave': case 'back':
        if (client.match) client.match.handle(client, msg);
        break;
      default: break;
    }
  });

  socket.on('close', () => lobby.disconnected(client));
});

// Drop dead sockets so their seats go to bots.
setInterval(() => {
  for (const s of wss.clients) {
    if (!s.isAlive) { s.terminate(); continue; }
    s.isAlive = false;
    s.ping();
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`Royal Ludo server on http://localhost:${PORT}  (ws: /ws, game: /${GAME_KEY}/)`);
  console.log(`Serving build from ${BUILD_DIR}${fs.existsSync(BUILD_DIR) ? '' : ' (not built yet)'}`);
});
