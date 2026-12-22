'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const identity = require('../src/identity');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5401;
const WS_URL = `ws://localhost:${PORT}/ws`;
const BASE = `http://localhost:${PORT}`;
const WAIT_MS = 5000;
const GUARD_MS = 30000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secsSince = (t0) => ((Date.now() - t0) / 1000).toFixed(1);

// Each run has its own data directory. Players with wins and countries are seeded
// into it, so the leaderboard scopes can be checked without playing whole games.
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'royal-ludo-friends-'));
const DATA_FILE = path.join(DIR, 'players.json');
const REPORTS_FILE = path.join(DIR, 'reports.jsonl');

const SEEDS = [
  { device: 'dev-seed-view', name: 'Seed View', country: 'GB', games: 2, wins: 2 },
  { device: 'dev-seed-ann', name: 'Seed Ann', country: 'GB', games: 4, wins: 1 },
  { device: 'dev-seed-bo', name: 'Seed Bo', country: 'GB', games: 5, wins: 3 },
  { device: 'dev-seed-cy', name: 'Seed Cy', country: 'US', games: 10, wins: 9 },
];

function writeSeed() {
  const players = SEEDS.map((s) => ({
    id: identity.idFromDevice(s.device), name: s.name, avatar: 1, level: 1, country: s.country,
    coins: 5000, gems: 50, games: s.games, wins: s.wins, days: {}, friends: [], requests: [], recent: [],
  }));
  fs.writeFileSync(DATA_FILE, JSON.stringify({ players }));
}

// ── Server process ───────────────────────────────────────────────────────────

let server = null;
const sockets = [];

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, DATA_FILE, PORT: String(PORT), ABANDON_MS: '60000' };
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err); else resolve(child);
    };
    const timer = setTimeout(() => {
      done(new Error(`server did not start in 15 s:\n${output}`));
      child.kill();
    }, 15000);
    child.stdout.on('data', (d) => {
      output += d;
      if (output.includes('Royal Ludo server on')) done(null);
    });
    child.stderr.on('data', (d) => { output += d; });
    child.on('exit', (code) => done(new Error(`server exited with ${code}:\n${output}`)));
  });
}

function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });
}

// ── Client helpers ───────────────────────────────────────────────────────────

function send(p, msg) { p.ws.send(JSON.stringify(msg)); }

const mark = (p) => p.inbox.length;

/** Resolves with the first message after index `from` that matches pred. */
async function waitFor(p, pred, label, from = 0) {
  const t0 = Date.now();
  for (;;) {
    for (let i = from; i < p.inbox.length; i++) if (pred(p.inbox[i])) return p.inbox[i];
    if (Date.now() - t0 > WAIT_MS) throw new Error(`${p.name}: timed out waiting for ${label}`);
    await sleep(10);
  }
}

async function waitUntil(fn, label) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return;
    if (Date.now() - t0 > WAIT_MS) throw new Error(`timed out waiting until ${label}`);
    await sleep(50);
  }
}

/** Opens a socket, says hello and waits for the welcome. */
function connect(name, device, opts = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const p = { name, device, ws, inbox: [], id: null };
    ws.on('message', (data) => p.inbox.push(JSON.parse(String(data))));
    ws.on('error', reject);
    ws.once('open', async () => {
      sockets.push(p);
      send(p, { t: 'hello', deviceId: device, name, coins: opts.coins ?? 5000, level: opts.level, country: opts.country });
      try {
        const welcome = await waitFor(p, (m) => m.t === 'welcome', 'welcome');
        p.id = welcome.playerId;
        resolve(p);
      } catch (err) { reject(err); }
    });
  });
}

function closeSocket(p) {
  return new Promise((resolve) => {
    if (p.ws.readyState === WebSocket.CLOSED) return resolve();
    p.ws.once('close', () => resolve());
    p.ws.close();
  });
}

async function closeAll() {
  await Promise.all(sockets.map(closeSocket));
  sockets.length = 0;
}

/** The friend list as the server sends it now. A ping follows the request, so every earlier reply has arrived. */
async function friendsOf(p) {
  const at = mark(p);
  send(p, { t: 'friends' });
  send(p, { t: 'ping' });
  await waitFor(p, (m) => m.t === 'pong', 'pong', at);
  const lists = p.inbox.slice(at).filter((m) => m.t === 'friends');
  return lists[lists.length - 1].friends;
}

async function searchFor(p, text) {
  const at = mark(p);
  send(p, { t: 'searchPlayers', text });
  return (await waitFor(p, (m) => m.t === 'found', 'found', at)).friends;
}

const statusOf = (list, id) => (list.find((e) => e.id === id) || {}).status;

async function expectError(p, code, msg) {
  const at = mark(p);
  send(p, msg);
  const err = await waitFor(p, (m) => m.t === 'error', 'error', at);
  assert.equal(err.code, code, `${p.name}: expected ${code}, got ${err.code} (${err.message})`);
  return err;
}

async function sendRequest(from, to) {
  const at = mark(from);
  send(from, { t: 'addFriend', id: to.id });
  return waitFor(from, (m) => m.t === 'requestSent', 'requestSent', at);
}

/** `from` adds `to` back: both sides get friendAdded. */
async function accept(from, to) {
  const atFrom = mark(from);
  const atTo = mark(to);
  send(from, { t: 'addFriend', id: to.id });
  await waitFor(from, (m) => m.t === 'friendAdded', 'friendAdded', atFrom);
  await waitFor(to, (m) => m.t === 'friendAdded', 'friendAdded', atTo);
}

async function befriend(a, b) {
  await sendRequest(a, b);
  await accept(b, a);
}

/** Host opens a two-seat room, the guest joins, the host starts. Returns the host's matchStart. */
async function playTogether(host, guest) {
  const roomAt = mark(host);
  send(host, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  const room = await waitFor(host, (m) => m.t === 'room', 'room', roomAt);
  const joinAt = mark(guest);
  send(guest, { t: 'joinRoom', code: room.code });
  await waitFor(guest, (m) => m.t === 'room', 'room for guest', joinAt);
  const hostAt = mark(host);
  const guestAt = mark(guest);
  send(host, { t: 'startRoom' });
  const start = await waitFor(host, (m) => m.t === 'matchStart', 'matchStart', hostAt);
  await waitFor(guest, (m) => m.t === 'matchStart', 'matchStart for guest', guestAt);
  return start;
}

/** Host creates a room for `requested` players, the others join, the host starts. Returns the seats. */
async function runRoom(people, requested, variant) {
  const [host, ...guests] = people;
  const expected = variant === 'team' ? 4 : requested;
  const roomAt = mark(host);
  send(host, { t: 'createRoom', variant, players: requested, fee: 0 });
  const room = await waitFor(host, (m) => m.t === 'room', 'room', roomAt);
  assert.equal(room.players, expected, `room of ${requested} (${variant}) should hold ${expected}`);
  const joinedAt = mark(host);
  for (const g of guests) {
    const at = mark(g);
    send(g, { t: 'joinRoom', code: room.code });
    await waitFor(g, (m) => m.t === 'room', 'room for guest', at);
  }
  // The room message after the last join lists every member.
  await waitFor(host, (m) => m.t === 'room' && m.members.length === people.length, 'full member list', joinedAt);
  const starts = people.map((p) => mark(p));
  send(host, { t: 'startRoom' });
  const matches = await Promise.all(people.map((p, i) => waitFor(p, (m) => m.t === 'matchStart', 'matchStart', starts[i])));
  return { room, expected, seats: matches[0].seats, matches };
}

// ── Cases ────────────────────────────────────────────────────────────────────

async function requestAndAccept() {
  const a = await connect('Rita Request', 'dev-req-a');
  const b = await connect('Sam Request', 'dev-req-b');

  const sent = await sendRequest(a, b);
  assert.equal(sent.name, 'Sam Request');
  const asked = await waitFor(b, (m) => m.t === 'friendRequest', 'friendRequest');
  assert.equal(asked.id, a.id);
  assert.equal(asked.name, 'Rita Request');

  assert.equal(statusOf(await friendsOf(b), a.id), 'request', 'B lists A as a request');
  assert.equal(statusOf(await searchFor(a, 'Sam Request'), b.id), 'sent', 'search shows the request as sent');

  await accept(b, a);
  assert.equal(statusOf(await friendsOf(a), b.id), 'online', 'A sees B online after accepting');
  assert.equal(statusOf(await friendsOf(b), a.id), 'online', 'B sees A online after accepting');
}

async function addTwiceAndBadIds() {
  const c = await connect('Cleo Twice', 'dev-twice-c');
  const d = await connect('Dan Twice', 'dev-twice-d');
  await sendRequest(c, d);
  await sendRequest(c, d);
  const dList = await friendsOf(d);
  assert.equal(dList.filter((e) => e.id === c.id).length, 1, 'a second request does not duplicate');

  await expectError(c, 'no_player', { t: 'addFriend', id: c.id });
  await expectError(c, 'no_player', { t: 'addFriend', id: 'u_unknown_player' });

  await accept(d, c);
  const at = mark(c);
  send(c, { t: 'addFriend', id: d.id });
  const cList = await friendsOf(c);
  assert.equal(cList.filter((e) => e.id === d.id).length, 1, 'adding a friend again does not duplicate');
  assert.equal(statusOf(cList, d.id), 'online');
  assert.equal(c.inbox.slice(at).some((m) => m.t === 'error'), false, 'adding a friend again is not an error');
  assert.equal((await friendsOf(d)).filter((e) => e.id === c.id).length, 1);
}

async function removeByFriend() {
  const a = await connect('Ivy Remove', 'dev-rm-a');
  const b = await connect('Jon Remove', 'dev-rm-b');
  await befriend(a, b);
  const at = mark(b);
  send(a, { t: 'removeFriend', id: b.id });
  await waitFor(b, (m) => m.t === 'friends', 'refresh after removal', at);
  assert.equal(statusOf(await friendsOf(a), b.id), undefined, 'A no longer lists B');
  assert.equal(statusOf(await friendsOf(b), a.id), undefined, 'B no longer lists A');
}

async function turnDownRequest() {
  const e = await connect('Eve Turn', 'dev-turn-e');
  const f = await connect('Finn Turn', 'dev-turn-f');
  await sendRequest(e, f);
  const at = mark(f);
  send(f, { t: 'removeFriend', id: e.id });
  await waitFor(f, (m) => m.t === 'friends', 'refresh after turning down', at);
  assert.equal(statusOf(await friendsOf(f), e.id), undefined, 'B no longer lists the request');
  assert.equal(statusOf(await friendsOf(e), f.id), undefined, 'A no longer lists B');
  assert.equal(statusOf(await searchFor(e, 'Finn Turn'), f.id), 'suggested', 'A no longer sees the request as sent');
}

async function withdrawOwnRequest() {
  const a = await connect('Wren Withdraw', 'dev-wd-a');
  const b = await connect('Yara Withdraw', 'dev-wd-b');
  await sendRequest(a, b);
  const at = mark(b);
  send(a, { t: 'removeFriend', id: b.id });
  await waitFor(b, (m) => m.t === 'friends', 'refresh after withdrawal', at);
  assert.notEqual(statusOf(await friendsOf(b), a.id), 'request', 'B no longer has the request');
  assert.equal(statusOf(await searchFor(a, 'Yara Withdraw'), b.id), 'suggested', 'A sees B as suggested again');
}

async function presenceFollowsSockets() {
  const g = await connect('Gus Presence', 'dev-pres-g');
  const h = await connect('Hal Presence', 'dev-pres-h');
  await befriend(g, h);
  assert.equal(statusOf(await friendsOf(g), h.id), 'online');

  await playTogether(g, h);
  assert.equal(statusOf(await friendsOf(g), h.id), 'playing', 'a friend in a match shows as playing');

  await closeSocket(h);
  await waitUntil(async () => statusOf(await friendsOf(g), h.id) === 'offline', 'the friend shows offline');
}

async function inviteNeedsRoom() {
  const i = await connect('Ivo Room', 'dev-inv-ni');
  const j = await connect('Jada Room', 'dev-inv-nj');
  await befriend(i, j);
  await expectError(i, 'no_room', { t: 'inviteFriend', id: j.id });
}

async function inviteOnlyFriends() {
  const i = await connect('Ilse Stranger', 'dev-inv-si');
  const k = await connect('Kofi Stranger', 'dev-inv-sk');
  const at = mark(i);
  send(i, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  await waitFor(i, (m) => m.t === 'room', 'room', at);
  await expectError(i, 'not_friends', { t: 'inviteFriend', id: k.id });
}

async function inviteFriendAway() {
  const i = await connect('Ivo Away', 'dev-inv-ai');
  const j = await connect('Jada Away', 'dev-inv-aj');
  await befriend(i, j);
  await closeSocket(j);
  await waitUntil(async () => statusOf(await friendsOf(i), j.id) === 'offline', 'the friend shows offline');
  const at = mark(i);
  send(i, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  await waitFor(i, (m) => m.t === 'room', 'room', at);
  await expectError(i, 'friend_away', { t: 'inviteFriend', id: j.id });
}

async function inviteOnlineFriend() {
  const host = await connect('Hana Invite', 'dev-inv-h', { level: 7 });
  const guest = await connect('Ken Invite', 'dev-inv-k', { level: 3 });
  await befriend(host, guest);

  const roomAt = mark(host);
  send(host, { t: 'createRoom', variant: 'classic', players: 3, fee: 0 });
  const room = await waitFor(host, (m) => m.t === 'room', 'room', roomAt);

  const invAt = mark(guest);
  const sentAt = mark(host);
  send(host, { t: 'inviteFriend', id: guest.id });
  const inv = await waitFor(guest, (m) => m.t === 'invite', 'invite', invAt);
  assert.equal(inv.code, room.code, 'the invite carries the room code');
  assert.equal(inv.id, host.id);
  assert.equal(inv.name, 'Hana Invite');
  assert.equal(inv.players, 3);
  assert.equal(inv.fee, 0);
  await waitFor(host, (m) => m.t === 'inviteSent', 'inviteSent', sentAt);

  const joinAt = mark(guest);
  send(guest, { t: 'joinRoom', code: inv.code });
  const joined = await waitFor(guest, (m) => m.t === 'room' && m.code === room.code, 'room after joining', joinAt);
  const levels = Object.fromEntries(joined.members.map((m) => [m.id, m.level]));
  assert.equal(levels[host.id], 7, 'host level in the room');
  assert.equal(levels[guest.id], 3, 'guest level in the room');
}

async function roomSizes() {
  const two = [];
  for (let i = 0; i < 2; i++) two.push(await connect(`Room Two ${i}`, `dev-size2-${i}`, { level: 2 + i }));
  const three = [];
  for (let i = 0; i < 3; i++) three.push(await connect(`Room Three ${i}`, `dev-size3-${i}`, { level: 2 + i }));
  const four = [];
  for (let i = 0; i < 4; i++) four.push(await connect(`Room Four ${i}`, `dev-size4-${i}`, { level: 2 + i }));
  const team = [];
  for (let i = 0; i < 4; i++) team.push(await connect(`Room Team ${i}`, `dev-sizet-${i}`, { level: 2 + i }));

  for (const [label, people, requested, variant] of [
    ['2 players', two, 2, 'classic'],
    ['3 players', three, 3, 'classic'],
    ['4 players', four, 4, 'classic'],
    ['team of 2 requested', team, 2, 'team'],
  ]) {
    const { expected, seats, matches } = await runRoom(people, requested, variant);
    assert.equal(seats.length, expected, `${label}: seat count`);
    assert.equal(seats.filter((s) => s.bot).length, 0, `${label}: no bots when the room is full`);
    assert.equal(matches[0].room, true, `${label}: room flag`);
    people.forEach((p, i) => {
      const seat = seats.find((s) => s.id === p.id);
      assert.ok(seat, `${label}: ${p.name} has a seat`);
      assert.equal(seat.level, 2 + i, `${label}: ${p.name} level on the seat`);
      assert.equal(typeof seat.winRate, 'number', `${label}: winRate on the seat`);
    });
  }
}

async function partialRoomGetsBot() {
  const bo = await connect('Seed Bo', 'dev-seed-bo', { level: 9 });
  const pat = await connect('Pat Partial', 'dev-partial-p', { level: 4 });
  const { seats } = await runRoom([bo, pat], 3, 'classic');
  assert.equal(seats.length, 3, 'a room of 3 with 2 members has 3 seats');
  const bots = seats.filter((s) => s.bot);
  assert.equal(bots.length, 1, 'the empty seat is a bot');
  assert.equal(bots[0].level, 0, 'a bot has no level');
  const boSeat = seats.find((s) => s.id === bo.id);
  assert.equal(boSeat.level, 9);
  assert.equal(boSeat.winRate, 60, 'winRate is wins over games (3 of 5)');
  assert.equal(seats.find((s) => s.id === pat.id).winRate, 0, 'no games played yields 0');
}

async function noCoinsCarriesFee() {
  const poor = await connect('Pauper Fee', 'dev-fee-p', { coins: 50 });
  const room = await expectError(poor, 'no_coins', { t: 'createRoom', variant: 'classic', players: 2, fee: 100 });
  assert.equal(room.fee, 100, 'no_coins for a room carries the fee');
  const queue = await expectError(poor, 'no_coins', { t: 'queue', variant: 'classic', players: 2, fee: 250 });
  assert.equal(queue.fee, 250, 'no_coins for a queue carries the fee');
  const bad = await expectError(poor, 'bad_fee', { t: 'queue', variant: 'classic', players: 2, fee: 123 });
  assert.equal(bad.fee, 123, 'bad_fee carries the fee');
}

async function helloTwice() {
  const ws = await connect('First Hello', 'dev-hello-x', { coins: 50 });
  const at = mark(ws);
  send(ws, { t: 'hello', deviceId: 'dev-hello-x', name: 'Second Hello', coins: 5000 });
  const welcome = await waitFor(ws, (m) => m.t === 'welcome', 'welcome', at);
  assert.equal(welcome.playerId, ws.id, 'the same player id');
  assert.equal(welcome.coins, 5000, 'coins from the second hello are used');

  const roomAt = mark(ws);
  send(ws, { t: 'createRoom', variant: 'classic', players: 2, fee: 100 });
  await waitFor(ws, (m) => m.t === 'room', 'room with the new balance', roomAt);
  assert.equal(ws.inbox.slice(roomAt).some((m) => m.t === 'error'), false, 'no error with the new balance');

  const seeker = await connect('Seeker Hello', 'dev-hello-s');
  const found = await searchFor(seeker, 'Second Hello');
  assert.equal(found.find((e) => e.id === ws.id).name, 'Second Hello', 'the new name is used');
}

async function metInMatchAreSuggested() {
  const m = await connect('Max Met', 'dev-met-m');
  const n = await connect('Nia Met', 'dev-met-n');
  await playTogether(m, n);
  assert.equal(statusOf(await friendsOf(m), n.id), 'suggested', 'a player met in a match is suggested');
  assert.equal(statusOf(await friendsOf(n), m.id), 'suggested', 'and the other way round');
}

async function reportInsideMatchOnly() {
  const r = await connect('Rex Report', 'dev-rep-r');
  const x = await connect('Xena Report', 'dev-rep-x');
  const outsider = await connect('Out Report', 'dev-rep-o');
  const start = await playTogether(r, x);

  const linesBefore = fs.existsSync(REPORTS_FILE) ? fs.readFileSync(REPORTS_FILE, 'utf8').split('\n').filter(Boolean).length : 0;
  const at = mark(r);
  send(r, { t: 'report', id: x.id });
  const reported = await waitFor(r, (m) => m.t === 'reported', 'reported', at);
  assert.equal(reported.name, 'Xena Report');

  const lines = fs.readFileSync(REPORTS_FILE, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, linesBefore + 1, 'one line is written per report');
  const entry = JSON.parse(lines[lines.length - 1]);
  assert.equal(entry.match, start.matchId);
  assert.equal(entry.from, r.id);
  assert.equal(entry.about, x.id);
  assert.equal(entry.aboutName, 'Xena Report');
  assert.ok(entry.time, 'the line has a time');

  await expectError(outsider, 'no_player', { t: 'report', id: x.id });
}

async function leaderboardScopes() {
  const view = await connect('Seed View', 'dev-seed-view', { country: 'GB', level: 5 });
  const ann = await connect('Seed Ann', 'dev-seed-ann', { country: 'GB' });
  await befriend(view, ann);

  const board = async (scope, device) => {
    const res = await fetch(`${BASE}/api/v1/ludo/leaderboard?period=all&scope=${scope}`, { headers: { 'X-Device-Id': device } });
    assert.equal(res.status, 200, `${scope} board status`);
    return res.json();
  };
  const names = (b) => b.entries.map((e) => e.name);

  const friends = await board('friends', 'dev-seed-view');
  assert.equal(friends.scope, 'friends');
  assert.deepEqual(names(friends), ['Seed View', 'Seed Ann'], 'friends scope: the viewer and friends only');
  assert.equal(friends.entries[0].you, true, 'the viewer row is marked');

  const country = await board('country', 'dev-seed-view');
  assert.deepEqual(names(country), ['Seed Bo', 'Seed View', 'Seed Ann'], 'country scope: same country only');

  const global = await board('global', 'dev-seed-view');
  assert.equal(global.entries[0].name, 'Seed Cy', 'global scope includes other countries');

  const bad = await fetch(`${BASE}/api/v1/ludo/leaderboard?scope=everyone`);
  assert.equal(bad.status, 400, 'an unknown scope is refused');
  assert.equal(JSON.stringify(country).includes('"id"'), false, 'boards carry no player ids');
}

async function restartKeepsFriends() {
  const pia = await connect('Pia Keep', 'dev-keep-p');
  const oscar = await connect('Oscar Keep', 'dev-keep-o');
  const quin = await connect('Quin Keep', 'dev-keep-q');
  await befriend(pia, oscar);
  await sendRequest(pia, quin);

  await closeAll();
  // Saves are delayed by 500 ms; SIGTERM does not save on Windows, so wait before stopping.
  await sleep(1200);
  await stopServer(server);
  server = await startServer();

  const pia2 = await connect('Pia Keep', 'dev-keep-p');
  const list = await friendsOf(pia2);
  const oscarEntry = list.find((e) => e.id === oscar.id);
  assert.ok(oscarEntry, 'the friend is still listed after a restart');
  assert.equal(oscarEntry.name, 'Oscar Keep');
  assert.equal(oscarEntry.status, 'offline', 'the friend is offline until connecting');

  const quin2 = await connect('Quin Keep', 'dev-keep-q');
  assert.equal(statusOf(await friendsOf(quin2), pia.id), 'request', 'a pending request survives a restart');

  const oscar2 = await connect('Oscar Keep', 'dev-keep-o');
  assert.equal(statusOf(await friendsOf(pia2), oscar2.id), 'online', 'the friend shows online after connecting');
}

const cases = [
  ['Request, accept and search status', requestAndAccept],
  ['Adding twice does not duplicate; bad ids give no_player', addTwiceAndBadIds],
  ['removeFriend by a friend removes both sides', removeByFriend],
  ['removeFriend by the requested player turns the request down', turnDownRequest],
  ['removeFriend by the sender withdraws its own request', withdrawOwnRequest],
  ['Presence: playing in a match, offline after the socket closes', presenceFollowsSockets],
  ['Invite without a room gives no_room', inviteNeedsRoom],
  ['Invite to a non-friend gives not_friends', inviteOnlyFriends],
  ['Invite to an offline friend gives friend_away', inviteFriendAway],
  ['Invite to an online friend, join with the code, levels in the room', inviteOnlineFriend],
  ['Rooms of 2, 3, 4 and team: exact size, no bots when full, seats carry level and winRate', roomSizes],
  ['Partial room: one bot seat, winRate on the seat', partialRoomGetsBot],
  ['no_coins and bad_fee carry the fee', noCoinsCarriesFee],
  ['hello sent twice on one socket updates name and coins', helloTwice],
  ['Players who met in a match are suggested', metInMatchAreSuggested],
  ['report: one line in reports.jsonl inside a match, no_player outside', reportInsideMatchOnly],
  ['Leaderboard scopes: friends, country, global, bad scope', leaderboardScopes],
  ['Friends and requests survive a server restart', restartKeepsFriends],
];

async function runCase(name, fn, results) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name} (${secsSince(t0)} s)`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name} (${secsSince(t0)} s)\n     ${String(err.message).split('\n').join('\n     ')}`);
  }
}

async function main() {
  const started = Date.now();
  const results = [];
  const guard = setTimeout(() => {
    console.log(`FAIL run longer than ${GUARD_MS / 1000} s`);
    if (server) server.kill();
    process.exit(1);
  }, GUARD_MS);
  guard.unref();
  try {
    writeSeed();
    server = await startServer();
    for (const [name, fn] of cases) await runCase(name, fn, results);
  } catch (err) {
    results.push({ name: 'server start', ok: false });
    console.log(`FAIL server start\n     ${err.message}`);
  } finally {
    await closeAll();
    await stopServer(server);
    fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 3 });
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nfriends: ${passed} passed, ${failed} failed (${results.length} total) in ${secsSince(started)} s`);
  clearTimeout(guard);
  process.exitCode = failed ? 1 : 0;
}

main();
