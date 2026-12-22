'use strict';

const fs = require('fs');
const path = require('path');

// Friends, room invites and player reports.
//
// Adding somebody sends a request; they become friends when the other side adds
// back. Lists are kept with the player in the wallet's data file. Presence comes
// from the sockets that are open right now.

const MAX_FRIENDS = 100;
const MAX_REQUESTS = 50;
const MAX_RECENT = 10;
const MAX_RESULTS = 5;
const MIN_SEARCH = 2;
const INVITE_GAP_MS = 5000;

class Friends {
  /** @param reportFile JSON-lines file for player reports; empty only logs them. */
  constructor(wallet, lobby, reportFile = '') {
    this.wallet = wallet;
    this.lobby = lobby;
    this.reportFile = reportFile;
    this.online = new Map();      // player id -> Set of connected clients
    this.lastInvite = new Map();  // "from>to" -> time
  }

  connected(client) {
    if (!this.online.has(client.id)) this.online.set(client.id, new Set());
    this.online.get(client.id).add(client);
  }

  disconnected(client) {
    const set = this.online.get(client.id);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.online.delete(client.id);
  }

  sendTo(id, msg) {
    for (const c of this.online.get(id) || []) c.send(msg);
  }

  /** The stored player, or null; unlike wallet.get it never creates one. */
  player(id) {
    const p = this.wallet.players.get(String(id || ''));
    if (!p) return null;
    p.friends = p.friends || [];
    p.requests = p.requests || [];
    p.recent = p.recent || [];
    return p;
  }

  areFriends(a, b) {
    const p = this.player(a);
    return !!p && p.friends.includes(b);
  }

  presence(id) {
    if (!this.online.has(id)) return 'offline';
    return this.lobby.findSeat(id) ? 'playing' : 'online';
  }

  entry(viewer, p) {
    const target = this.player(p.id);
    const status = viewer.friends.includes(p.id) ? this.presence(p.id)
      : viewer.requests.includes(p.id) ? 'request'
        : target.requests.includes(viewer.id) ? 'sent' : 'suggested';
    return { id: p.id, name: p.name, avatar: p.avatar, level: p.level || 1, status };
  }

  /** Requests first, then friends (online first), then people played with lately. */
  list(id) {
    const me = this.player(id);
    if (!me) return [];
    const known = (ids) => ids.map((x) => this.player(x)).filter(Boolean).map((p) => this.entry(me, p));
    const order = { online: 0, playing: 1, offline: 2 };
    const friends = known(me.friends).sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
    const recent = me.recent.filter((x) => !me.friends.includes(x) && !me.requests.includes(x));
    return [...known(me.requests), ...friends, ...known(recent)];
  }

  sendList(client) {
    client.send({ t: 'friends', friends: this.list(client.id) });
  }

  refresh(id) {
    this.sendTo(id, { t: 'friends', friends: this.list(id) });
  }

  search(client, text) {
    const me = this.player(client.id);
    const needle = String(text || '').trim().toLowerCase().slice(0, 18);
    const found = [];
    if (needle.length >= MIN_SEARCH) {
      for (const p of this.wallet.players.values()) {
        if (p.id === client.id || !String(p.name).toLowerCase().includes(needle)) continue;
        found.push(this.entry(me, p));
        if (found.length >= MAX_RESULTS) break;
      }
    }
    client.send({ t: 'found', friends: found });
  }

  add(client, id) {
    const me = this.player(client.id);
    const other = this.player(id);
    if (!other || other === me) return client.error('no_player', 'That player was not found.');
    if (me.friends.includes(other.id)) return this.sendList(client);
    if (me.requests.includes(other.id)) {
      if (me.friends.length >= MAX_FRIENDS || other.friends.length >= MAX_FRIENDS) {
        return client.error('friends_full', 'That friends list is full.');
      }
      for (const [a, b] of [[me, other], [other, me]]) {
        a.requests = a.requests.filter((x) => x !== b.id);
        a.friends.push(b.id);
      }
      client.send({ t: 'friendAdded', name: other.name });
      this.sendTo(other.id, { t: 'friendAdded', name: me.name });
    } else {
      if (!other.requests.includes(me.id)) {
        other.requests.push(me.id);
        if (other.requests.length > MAX_REQUESTS) other.requests.shift();
        this.sendTo(other.id, { t: 'friendRequest', id: me.id, name: me.name });
      }
      client.send({ t: 'requestSent', name: other.name });
    }
    this.wallet.changed();
    this.refresh(me.id);
    this.refresh(other.id);
  }

  /** Ends a friendship, turns down a request or takes one back. */
  remove(client, id) {
    const me = this.player(client.id);
    const other = this.player(id);
    if (!other) return;
    me.friends = me.friends.filter((x) => x !== other.id);
    me.requests = me.requests.filter((x) => x !== other.id);
    me.recent = me.recent.filter((x) => x !== other.id);
    other.friends = other.friends.filter((x) => x !== me.id);
    other.requests = other.requests.filter((x) => x !== me.id);
    this.wallet.changed();
    this.refresh(me.id);
    this.refresh(other.id);
  }

  /** Invites a friend into the room the client is waiting in. */
  invite(client, id) {
    const room = this.lobby.rooms.get(client.roomCode);
    if (!room) return client.error('no_room', 'Create a room first.');
    if (!this.areFriends(client.id, id)) return client.error('not_friends', 'You can only invite friends.');
    const other = this.player(id);
    if (this.presence(id) !== 'online') return client.error('friend_away', `${other.name} can't join right now.`);
    const key = `${client.id}>${id}`;
    const now = Date.now();
    if (now - (this.lastInvite.get(key) || 0) >= INVITE_GAP_MS) {
      this.lastInvite.set(key, now);
      this.sendTo(id, { t: 'invite', code: room.code, id: client.id, name: client.name, fee: room.fee, players: room.players });
    }
    client.send({ t: 'inviteSent', name: other.name });
  }

  /** Remembers who played together, to suggest them as friends. */
  playedTogether(ids) {
    for (const id of ids) {
      const p = this.player(id);
      if (!p) continue;
      const others = ids.filter((x) => x !== id);
      p.recent = [...others, ...p.recent.filter((x) => !others.includes(x))].slice(0, MAX_RECENT);
    }
    this.wallet.changed();
  }

  /** Files a report about another player at the reporter's table, for the operator to review. */
  report(client, id) {
    const seat = client.match && client.match.seats.find((s) => s.id === id && s.human && s.id !== client.id);
    if (!seat) return client.error('no_player', 'That player was not found.');
    const line = JSON.stringify({
      time: new Date().toISOString(), match: client.match.id, from: client.id, fromName: client.name, about: id, aboutName: seat.name,
    });
    console.log(`[report] ${line}`);
    if (this.reportFile) {
      try {
        fs.mkdirSync(path.dirname(this.reportFile), { recursive: true });
        fs.appendFileSync(this.reportFile, `${line}\n`);
      } catch (err) { console.error(`Could not save the report: ${err.message}`); }
    }
    client.send({ t: 'reported', name: seat.name });
  }
}

module.exports = { Friends };
