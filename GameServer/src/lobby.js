'use strict';

const { Match } = require('./match');
const { Variant } = require('./ludoEngine');

// How long matchmaking waits for real players before bots take the
// remaining seats. Short in development so a single tester gets a game.
const QUEUE_FILL_MS = Number(process.env.QUEUE_FILL_MS || 8000);
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_FEES = [0, 100, 250, 500, 1000, 2000, 2500, 5000, 10000];

function normaliseVariant(v) {
  if (v === Variant.Quick || v === 'quick') return Variant.Quick;
  if (v === Variant.Team || v === 'team') return Variant.Team;
  return Variant.Classic;
}

function normalisePlayers(variant, n) {
  if (variant === Variant.Team) return 4;
  n = Number(n);
  return n === 3 || n === 4 ? n : 2;
}

class Lobby {
  constructor(wallet) {
    this.wallet = wallet;
    this.queues = new Map();   // key -> { clients: [], timer }
    this.rooms = new Map();    // code -> room
    this.matches = new Set();
  }

  member(client) {
    return { id: client.id, name: client.name, avatar: client.avatar, frame: client.frame, client };
  }

  checkFee(client, fee) {
    if (!ALLOWED_FEES.includes(fee)) {
      client.error('bad_fee', 'That table does not exist.');
      return false;
    }
    if (this.wallet.get(client.id).coins < fee) {
      client.error('no_coins', 'Not enough coins for this table.');
      return false;
    }
    return true;
  }

  /** True while the player is in a running match; their client is sent back to it on connect. */
  inMatch(client) { return !!client.match && !client.match.ended; }

  // ── Matchmaking ─────────────────────────────────────────────────────────
  queue(client, msg) {
    if (this.inMatch(client)) return;
    this.removeEverywhere(client);
    const variant = normaliseVariant(msg.variant);
    const players = normalisePlayers(variant, msg.players);
    const fee = Number(msg.fee) || 0;
    if (!this.checkFee(client, fee)) return;

    const key = `${variant}:${players}:${fee}`;
    let q = this.queues.get(key);
    if (!q) {
      q = { key, variant, players, fee, clients: [], timer: null };
      this.queues.set(key, q);
    }
    q.clients.push(client);
    client.queueKey = key;

    if (q.clients.length >= players) {
      this.launchFromQueue(q);
      return;
    }
    for (const c of q.clients) c.send({ t: 'queued', variant, players, fee, waiting: q.clients.length, fillSeconds: QUEUE_FILL_MS / 1000 });
    if (!q.timer) q.timer = setTimeout(() => this.launchFromQueue(q), QUEUE_FILL_MS);
  }

  launchFromQueue(q) {
    if (q.timer) clearTimeout(q.timer);
    q.timer = null;
    const group = q.clients.splice(0, q.players);
    if (q.clients.length === 0) this.queues.delete(q.key);
    else q.timer = setTimeout(() => this.launchFromQueue(q), QUEUE_FILL_MS);
    if (group.length === 0) return;
    for (const c of group) c.queueKey = null;
    this.startMatch(q.variant, q.players, q.fee, group.map((c) => this.member(c)));
  }

  cancel(client) {
    if (!client.queueKey) return;
    const q = this.queues.get(client.queueKey);
    client.queueKey = null;
    if (!q) return;
    q.clients = q.clients.filter((c) => c !== client);
    if (q.clients.length === 0) {
      if (q.timer) clearTimeout(q.timer);
      this.queues.delete(q.key);
    }
    client.send({ t: 'cancelled' });
  }

  // ── Private rooms ───────────────────────────────────────────────────────
  newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 6; i++) code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  createRoom(client, msg) {
    if (this.inMatch(client)) return;
    this.removeEverywhere(client);
    const variant = normaliseVariant(msg.variant);
    const players = normalisePlayers(variant, msg.players);
    const fee = Number(msg.fee) || 0;
    if (!this.checkFee(client, fee)) return;
    const room = { code: this.newCode(), host: client, variant, players, fee, members: [client] };
    this.rooms.set(room.code, room);
    client.roomCode = room.code;
    this.sendRoom(room);
  }

  joinRoom(client, msg) {
    if (this.inMatch(client)) return;
    const code = String(msg.code || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return client.error('no_room', 'No room with that code.');
    if (room.members.includes(client)) return this.sendRoom(room);
    if (room.members.length >= room.players) return client.error('room_full', 'That room is full.');
    if (!this.checkFee(client, room.fee)) return;
    this.removeEverywhere(client);
    room.members.push(client);
    client.roomCode = code;
    this.sendRoom(room);
  }

  startRoom(client) {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    if (room.host !== client) return client.error('not_host', 'Only the host can start.');
    if (room.members.length < 2) return client.error('need_players', 'Wait for at least one friend to join.');
    this.rooms.delete(room.code);
    for (const c of room.members) c.roomCode = null;
    // Empty seats in a friends room are filled by bots.
    this.startMatch(room.variant, room.players, room.fee, room.members.map((c) => this.member(c)), true);
  }

  leaveRoom(client) {
    const room = this.rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;
    room.members = room.members.filter((c) => c !== client);
    if (room.members.length === 0) {
      this.rooms.delete(room.code);
      return;
    }
    if (room.host === client) room.host = room.members[0];
    this.sendRoom(room);
  }

  // The host removes a guest from the room before the game starts.
  kickGuest(client, msg) {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.host !== client) return;
    const guest = room.members.find((c) => c.id === msg.id && c !== client);
    if (!guest) return;
    guest.roomCode = null;
    room.members = room.members.filter((c) => c !== guest);
    guest.send({ t: 'kicked', code: room.code });
    this.sendRoom(room);
  }

  sendRoom(room) {
    const msg = {
      t: 'room',
      code: room.code,
      hostId: room.host.id,
      variant: room.variant,
      players: room.players,
      fee: room.fee,
      members: room.members.map((c) => ({ id: c.id, name: c.name, avatar: c.avatar, frame: c.frame })),
    };
    for (const c of room.members) c.send(msg);
  }

  // ── Matches ─────────────────────────────────────────────────────────────
  startMatch(variant, players, fee, members, room = false) {
    const match = new Match({
      variant, players, fee, members, room, wallet: this.wallet,
      onEnd: (m) => this.matches.delete(m),
    });
    this.matches.add(match);
    match.start();
  }

  /** Find a running match this player id belongs to (reconnects). */
  findSeat(id) {
    for (const m of this.matches) {
      const seat = m.seats.find((s) => s.id === id && !m.game.left[s.color]);
      if (seat && !m.ended) return { match: m, seat };
    }
    return null;
  }

  removeEverywhere(client) {
    this.cancel(client);
    this.leaveRoom(client);
  }

  disconnected(client) {
    this.removeEverywhere(client);
    if (client.match) client.match.disconnected(client);
  }
}

module.exports = { Lobby, ALLOWED_FEES };
