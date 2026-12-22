'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const WebSocket = require('ws');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5301;
const WS_URL = `ws://localhost:${PORT}/ws`;
const BASE = `http://localhost:${PORT}`;
const TABLE_WAIT_MS = 30000;
const GAME_WAIT_MS = 240000;
const PLACED_TIMEOUT_MS = 240000;

const VARIANT_ID = { classic: 0, quick: 1, team: 2 };
// Prize multipliers by finishing place, written out again here so the test does not
// read them from src/match.js.
const PRIZE = {
  'classic:2': [1.8, 0],
  'classic:3': [2.0, 0.7, 0],
  'classic:4': [2.6, 0.9, 0, 0],
  'team:4': [1.8, 1.8, 0, 0],
  'quick:2': [1.8, 0],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secsSince = (t0) => ((Date.now() - t0) / 1000).toFixed(1);

const sockets = [];
const expectations = [];

// ── Server process ───────────────────────────────────────────────────────────

function startServer() {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      DATA_FILE: 'off',
      PORT: String(PORT),
      QUEUE_FILL_MS: '8000',
      ABANDON_MS: '60000',
      TIMER_SCALE: '0.1',
    };
    const child = spawn(process.execPath, ['test/helpers/fast-server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; child.kill(); reject(new Error(`server did not start in 15 s:\n${output}`)); }
    }, 15000);
    child.stdout.on('data', (d) => {
      output += d;
      if (!settled && output.includes('Royal Ludo server on')) {
        settled = true;
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (d) => { output += d; });
    child.on('exit', (code) => {
      if (!settled) { settled = true; clearTimeout(timer); reject(new Error(`server exited with ${code}:\n${output}`)); }
    });
  });
}

// ── Client helpers ───────────────────────────────────────────────────────────

function send(p, msg) { p.ws.send(JSON.stringify(msg)); }

/** Resolves with the first received message matching pred (polls the inbox). */
async function until(p, pred, label, ms = GAME_WAIT_MS) {
  const t0 = Date.now();
  for (;;) {
    const found = p.inbox.find(pred);
    if (found) return found;
    if (Date.now() - t0 > ms) throw new Error(`${p.name}: timed out after ${ms} ms waiting for ${label}`);
    await sleep(15);
  }
}

/** Opens a socket and says hello. coins is omitted on a reconnect, so the balance is not reset. */
function open(name, deviceId, coins) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const p = { name, deviceId, ws, inbox: [], you: null, starts: [], gameOver: null, errors: [], policy: null, left: false };
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      p.inbox.push(msg);
      if (msg.t === 'matchStart') { p.starts.push(msg); if (p.you === null) p.you = msg.you; }
      if (msg.t === 'gameOver' && !p.gameOver) p.gameOver = msg;
      if (msg.t === 'error') p.errors.push(msg);
      if (p.policy) p.policy(msg);
    });
    ws.once('error', reject);
    ws.once('open', async () => {
      sockets.push(p);
      send(p, { t: 'hello', deviceId, name, coins });
      try {
        p.welcome = await until(p, (m) => m.t === 'welcome', `welcome for ${name}`, 10000);
        resolve(p);
      } catch (err) { reject(err); }
    });
  });
}

/**
 * Plays for a human on every turn that is theirs: roll in phase Roll, move one of the
 * movable pawns in phase Move. Options:
 *   leaveAfterMoves  send leave after this many of their own moves
 *   idleFirstTurn    ignore their first turn completely (no roll, no move)
 */
function autoplay(p, { leaveAfterMoves = 0, idleFirstTurn = false } = {}) {
  let moves = 0;
  let armed = idleFirstTurn;
  let idling = false;
  p.policy = (msg) => {
    if (p.left || p.gameOver) return;
    if (msg.t === 'turn' && msg.color !== p.you) idling = false;
    if (msg.t === 'moved' && msg.color === p.you && leaveAfterMoves) {
      moves++;
      if (moves >= leaveAfterMoves) {
        p.left = true;
        p.leftAfterMoves = moves;
        send(p, { t: 'leave' });
        return;
      }
    }
    if (msg.t !== 'turn' || msg.color !== p.you || idling) return;
    if (armed && msg.phase === 0) {
      armed = false;
      idling = true;
      return;
    }
    if (msg.phase === 0) send(p, { t: 'roll' });
    else if (msg.phase === 1) send(p, { t: 'move', pawn: msg.movable[0] });
  };
}

/** Opens sockets for a list of players: { name, coins?, play? }. */
async function openHumans(list) {
  return Promise.all(list.map(async (h) => {
    const device = `dev-${h.name}`;
    const startCoins = h.coins ?? 5000;
    const p = await open(h.name, device, startCoins);
    return { p, name: h.name, device, startCoins, play: h.play || {} };
  }));
}

// ── Table checks ─────────────────────────────────────────────────────────────

const seqKey = (m) => JSON.stringify(m);

/**
 * Plays one table to its end and checks it. humans are opened players with a name,
 * device id, starting coins and play options. mode is 'queue' (default) or 'room'.
 */
async function runTable(spec) {
  const { label, variant, tableSize, fee, humans } = spec;
  const table = PRIZE[`${variant}:${tableSize}`];
  assert.ok(table, `no prize table for ${variant}:${tableSize}`);

  for (const h of humans) autoplay(h.p, h.play);

  if (spec.enter) await spec.enter();
  else if (spec.mode === 'room') await enterRoom(spec);
  else for (const h of humans) send(h.p, { t: 'queue', variant, players: tableSize, fee });

  const starts = [];
  for (const h of humans) starts.push(await until(h.p, (m) => m.t === 'matchStart', `matchStart (${label})`, TABLE_WAIT_MS));

  // Same seats and match id for everyone; the exact number of seats.
  const seatsText = JSON.stringify(starts[0].seats);
  for (const s of starts) {
    assert.equal(s.matchId, starts[0].matchId, `${label}: matchId differs between clients`);
    assert.equal(JSON.stringify(s.seats), seatsText, `${label}: seat list differs between clients`);
  }
  const seats = starts[0].seats;
  assert.equal(seats.length, tableSize, `${label}: expected ${tableSize} seats, got ${seats.length}`);
  assert.equal(seats.filter((s) => !s.bot).length, humans.length, `${label}: wrong number of human seats`);
  assert.equal(seats.filter((s) => s.bot).length, tableSize - humans.length, `${label}: wrong number of bot seats`);
  assert.equal(starts[0].variant, VARIANT_ID[variant], `${label}: variant id`);
  assert.equal(starts[0].room, !!spec.mode && spec.mode === 'room', `${label}: room flag`);
  assert.equal(starts[0].prize, Math.round(table[0] * fee), `${label}: advertised prize`);
  for (const h of humans) {
    const seat = seats.find((s) => s.color === h.p.you);
    assert.equal(seat && seat.name, h.name, `${label}: ${h.name} sits in the wrong seat`);
    const start = starts[humans.indexOf(h)];
    assert.equal(start.coins, h.startCoins - fee, `${label}: ${h.name} entry fee should be charged once`);
  }

  const stayers = humans.filter((h) => !h.play.leaveAfterMoves);
  const leavers = humans.filter((h) => h.play.leaveAfterMoves);
  for (const h of stayers) await until(h.p, (m) => m.t === 'gameOver', `gameOver (${label})`);
  for (const h of leavers) {
    assert.ok(h.p.left, `${label}: ${h.name} never reached its leave point`);
    assert.equal(h.p.gameOver, null, `${label}: ${h.name} left and must not get gameOver`);
  }

  // Every stayer sees the same rolls and moves, and the same ranking.
  const ref = stayers[0].p.inbox.filter((m) => m.t === 'rolled' || m.t === 'moved').map(seqKey);
  assert.ok(ref.length > 0, `${label}: no rolls or moves were received`);
  for (const h of stayers.slice(1)) {
    const seq = h.p.inbox.filter((m) => m.t === 'rolled' || m.t === 'moved').map(seqKey);
    assert.deepEqual(seq, ref, `${label}: ${h.name} saw a different roll/move sequence`);
  }
  for (const h of leavers) {
    const seq = h.p.inbox.filter((m) => m.t === 'rolled' || m.t === 'moved').map(seqKey);
    assert.deepEqual(seq, ref.slice(0, seq.length), `${label}: ${h.name} saw moves that differ from the table`);
  }
  const over = stayers.map((h) => JSON.stringify(h.p.gameOver.ranking) + JSON.stringify(h.p.gameOver.rewards));
  for (const o of over) assert.equal(o, over[0], `${label}: gameOver differs between clients`);
  const { ranking, rewards } = stayers[0].p.gameOver;
  const seatColors = seats.map((s) => s.color).sort((a, b) => a - b);
  assert.deepEqual([...ranking].sort((a, b) => a - b), seatColors, `${label}: ranking must list each seat exactly once`);
  assert.equal(new Set(ranking).size, tableSize, `${label}: ranking has duplicates`);
  assert.deepEqual(rewards.map((r) => r.color), ranking, `${label}: rewards follow ranking order`);
  // A quitter gets no prize whatever its place.
  const quitters = leavers.map((h) => h.p.you);
  rewards.forEach((r, place) => {
    const expected = quitters.includes(r.color) ? 0 : Math.round((table[place] || 0) * fee);
    assert.equal(r.coins, expected, `${label}: reward for place ${place + 1}`);
  });
  for (const h of leavers) {
    const colour = h.p.you;
    if (variant === 'team') {
      const covered = stayers[0].p.inbox.some((m) => m.t === 'seat' && m.color === colour && m.bot === true && m.connected === false);
      assert.ok(covered, `${label}: a bot should cover ${h.name}'s seat`);
    } else {
      const left = stayers[0].p.inbox.some((m) => m.t === 'left' && m.color === colour);
      assert.ok(left, `${label}: ${h.name} leaving should be announced`);
    }
  }

  // Missed turns: none for responsive players. An idle player counts exactly one miss.
  const missed = stayers[0].p.inbox.filter((m) => m.t === 'missed').map((m) => ({ color: m.color, missed: m.missed }));
  const idle = humans.find((h) => h.play.idleFirstTurn);
  const expectMissed = idle ? [{ color: idle.p.you, missed: 1 }] : [];
  assert.deepEqual(missed, expectMissed, `${label}: missed turns`);
  if (idle) {
    const benched = stayers[0].p.inbox.some((m) => m.t === 'seat' && m.color === idle.p.you && m.bot === true);
    assert.equal(benched, false, `${label}: one missed turn must not hand the seat to a bot`);
  }

  for (const h of humans) assert.equal(h.p.errors.length, 0, `${label}: ${h.name} got errors ${JSON.stringify(h.p.errors)}`);

  // Final balances: start - fee + the prize for the place. Checked on a fresh socket.
  for (const h of humans) {
    const color = h.p.you;
    const reward = rewards.find((r) => r.color === color).coins;
    const expected = h.startCoins - fee + reward;
    const again = await open(h.name, h.device, undefined);
    assert.equal(again.welcome.inMatch, false, `${label}: ${h.name} should not be back in a match`);
    assert.equal(again.welcome.coins, expected, `${label}: ${h.name} final coins (start ${h.startCoins}, fee ${fee}, prize ${reward})`);
    again.ws.close();
  }

  // Winners for the leaderboard check. Team: both partners.
  const winnerPlaces = variant === 'team' ? [0, 1] : [0];
  const winners = [];
  const losers = [];
  ranking.forEach((color, place) => {
    const seat = seats.find((s) => s.color === color);
    if (!seat || seat.bot) return;
    if (winnerPlaces.includes(place) && !quitters.includes(color)) winners.push(seat.name);
    else losers.push(seat.name);
  });
  expectations.push({ label, winners, losers });
  return { label, matchId: starts[0].matchId, ranking, rewards };
}

async function enterRoom(spec) {
  const host = spec.humans[0];
  send(host.p, { t: 'createRoom', variant: spec.variant, players: spec.tableSize, fee: spec.fee });
  const room = await until(host.p, (m) => m.t === 'room', `room code (${spec.label})`, 10000);
  for (const h of spec.humans.slice(1)) send(h.p, { t: 'joinRoom', code: room.code });
  await until(host.p, (m) => m.t === 'room' && m.members.length === spec.humans.length, `${spec.humans.length} room members`, 10000);
  send(host.p, { t: 'startRoom' });
}

// ── Scenarios ────────────────────────────────────────────────────────────────

async function matchmaking2() {
  const humans = await openHumans([{ name: 'M2-A' }, { name: 'M2-B' }]);
  await runTable({ label: 'matchmaking 2 humans', variant: 'classic', tableSize: 2, fee: 100, humans });
}

async function matchmaking3() {
  const humans = await openHumans([{ name: 'M3-A' }, { name: 'M3-B' }, { name: 'M3-C' }]);
  await runTable({ label: 'matchmaking 3 humans', variant: 'classic', tableSize: 3, fee: 250, humans });
}

async function matchmaking4() {
  const humans = await openHumans([{ name: 'M4-A' }, { name: 'M4-B' }, { name: 'M4-C' }, { name: 'M4-D' }]);
  await runTable({ label: 'matchmaking 4 humans', variant: 'classic', tableSize: 4, fee: 500, humans });
}

async function matchmakingTeam() {
  const humans = await openHumans([{ name: 'MT-A' }, { name: 'MT-B' }, { name: 'MT-C' }, { name: 'MT-D' }]);
  await runTable({ label: 'team 4 humans', variant: 'team', tableSize: 4, fee: 1000, humans });
}

async function matchmakingQuick() {
  const humans = await openHumans([{ name: 'MQ-A' }, { name: 'MQ-B' }]);
  await runTable({ label: 'quick 2 humans', variant: 'quick', tableSize: 2, fee: 2000, humans });
}

async function threeWithBots() {
  const humans = await openHumans([{ name: 'B3-A' }]);
  await runTable({ label: '3-player table, 1 human + 2 bots', variant: 'classic', tableSize: 3, fee: 2500, humans });
}

async function fourWithBots() {
  const humans = await openHumans([{ name: 'B4-A', coins: 20000 }, { name: 'B4-B', coins: 20000 }]);
  await runTable({ label: '4-player table, 2 humans + 2 bots', variant: 'classic', tableSize: 4, fee: 5000, humans });
}

async function roomThree() {
  const humans = await openHumans([{ name: 'R3-A', coins: 20000 }, { name: 'R3-B', coins: 20000 }, { name: 'R3-C', coins: 20000 }]);
  await runTable({ label: 'friends room, 3 humans', variant: 'classic', tableSize: 3, fee: 10000, humans, mode: 'room' });
}

async function roomFour() {
  const humans = await openHumans([{ name: 'R4-A' }, { name: 'R4-B' }, { name: 'R4-C' }, { name: 'R4-D' }]);
  await runTable({ label: 'friends room, 4 humans', variant: 'classic', tableSize: 4, fee: 100, humans, mode: 'room' });
}

async function threeLeaves() {
  const humans = await openHumans([
    { name: 'L3-A' }, { name: 'L3-B', play: { leaveAfterMoves: 3 } }, { name: 'L3-C' },
  ]);
  await runTable({ label: '3 players, one leaves mid-game', variant: 'classic', tableSize: 3, fee: 100, humans });
}

async function fourLeaves() {
  const humans = await openHumans([
    { name: 'L4-A' }, { name: 'L4-B' }, { name: 'L4-C', play: { leaveAfterMoves: 3 } }, { name: 'L4-D' },
  ]);
  await runTable({ label: '4 players, one leaves mid-game', variant: 'classic', tableSize: 4, fee: 250, humans });
}

async function duplicateLogin() {
  const fee = 1000;
  const first = await open('DUP-1', 'dev-DUP', 5000);
  const second = await open('DUP-2', 'dev-DUP', 5000);
  const friend = await open('DUP-F', 'dev-DUP-F', 5000);
  send(first, { t: 'queue', variant: 'classic', players: 2, fee });
  await until(first, (m) => m.t === 'queued', 'first socket queued');
  send(second, { t: 'queue', variant: 'classic', players: 2, fee });
  await until(second, (m) => m.t === 'queued', 'second socket queued');
  await until(first, (m) => m.t === 'error' && m.code === 'replaced', 'first socket replaced');

  const humans = [
    { p: second, name: 'DUP-2', device: 'dev-DUP', startCoins: 5000, play: {} },
    { p: friend, name: 'DUP-F', device: 'dev-DUP-F', startCoins: 5000, play: {} },
  ];
  const result = await runTable({
    label: 'duplicate login on one table', variant: 'classic', tableSize: 2, fee, humans,
    enter: () => send(friend, { t: 'queue', variant: 'classic', players: 2, fee }),
  });
  assert.equal(first.starts.length, 0, 'the replaced socket must never be seated');
  const seatNames = result && second.starts[0].seats.filter((s) => !s.bot).map((s) => s.name);
  assert.deepEqual(seatNames.sort(), ['DUP-2', 'DUP-F'], 'one seat for the duplicated player');
  assert.equal(new Set(second.starts[0].seats.map((s) => s.id)).size, 2, 'no two seats share an id');
  for (const s of [first, second, friend]) s.ws.close();
}

async function teamWithQuit() {
  // Fee 2500 keeps this queue apart from the Team queue at fee 1000.
  const humans = await openHumans([
    { name: 'TQ-A' }, { name: 'TQ-B' }, { name: 'TQ-C', play: { leaveAfterMoves: 3 } }, { name: 'TQ-D' },
  ]);
  await runTable({ label: 'team 4 humans, one quits mid-game', variant: 'team', tableSize: 4, fee: 2500, humans });
}

async function idlePlayerOneMiss() {
  const humans = await openHumans([
    { name: 'ID-A' }, { name: 'ID-B', play: { idleFirstTurn: true } }, { name: 'ID-C' },
  ]);
  await runTable({ label: 'idle player misses one full turn', variant: 'classic', tableSize: 3, fee: 2000, humans });
}

// Runs the in-process placed-leaver check (see test/helpers/placed-leaver.js).
function placedLeaver() {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [path.join(__dirname, 'helpers', 'placed-leaver.js')], {
      cwd: ROOT,
      env: { ...process.env, TIMER_SCALE: '0.1' },
      timeout: PLACED_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    }, (err, stdout) => {
      if (err) return reject(new Error(`placed-leaver run failed: ${err.message}`));
      const line = String(stdout).trim().split('\n').filter((l) => l.startsWith('{')).pop();
      if (!line) return reject(new Error(`no result from placed-leaver:\n${stdout}`));
      resolve(JSON.parse(line));
    });
    child.on('error', reject);
  });
}

async function placedLeaverChecks() {
  const r = await placedLeaver();
  assert.equal(r.retry, false, `placed-leaver run did not complete: ${r.reason}`);
  const aPlace = r.ranking.indexOf(r.aColor);
  assert.ok(aPlace >= 0, 'the leaver is missing from the ranking');
  assert.equal(r.ranking.filter((c) => c === r.aColor).length, 1, 'the leaver appears once in the ranking');
  assert.equal(r.ranking.length, 3, 'three seats in the ranking');
  assert.deepEqual(r.ranking.slice(0, r.finishOrder.length), r.finishOrder, 'the placed player keeps their finishing place');
  assert.equal(aPlace, r.finishOrder.indexOf(r.aColor), 'the leaver is at the place where it finished');
  assert.equal(r.games.A, 1, 'the placed leaver is counted as exactly one game');
  assert.equal(r.games.B, 1, 'other players are counted as one game too');
  const reward = r.rewards[aPlace].coins;
  assert.equal(r.coins.A, 5000 - 100 + reward, 'leaver balance: fee once, prize for its place');
  assert.ok(r.requeue, 'the leaver was not seated in a new match straight away');
  assert.notEqual(r.requeue.matchId, r.requeue.firstMatchId, 'the new match is a different match');
  assert.equal(r.requeue.seatIds.filter((id) => id === r.aId).length, 1, 'the leaver has one seat in the new match');
  assert.ok(r.requeue.ms <= 5000, `leaver waited ${r.requeue.ms} ms for the new match`);
}

// Checks the wins recorded in the running server against what the games reported.
async function leaderboardChecks() {
  const board = await (await fetch(`${BASE}/api/v1/ludo/leaderboard?period=all`)).json();
  const daily = await (await fetch(`${BASE}/api/v1/ludo/leaderboard?period=daily`)).json();
  const winners = expectations.flatMap((e) => e.winners);
  const losers = expectations.flatMap((e) => e.losers);
  assert.ok(winners.length > 0, 'no game reported a human winner');
  const allNames = board.entries.map((e) => e.name).sort();
  assert.deepEqual(allNames, [...winners].sort(), 'all-time leaderboard lists exactly the winners');
  for (const e of board.entries) assert.equal(e.wins, 1, `${e.name} should have one win`);
  for (const name of losers) assert.ok(!allNames.includes(name), `${name} lost without a win and must not be listed`);
  assert.deepEqual(daily.entries.map((e) => e.name).sort(), [...winners].sort(), 'daily board lists today\'s winners');
  for (const e of board.entries) assert.equal(JSON.stringify(e).includes('"id"'), false, 'entries carry no player id');
}

// ── Runner ───────────────────────────────────────────────────────────────────

const scenarios = [
  ['Matchmaking: 2 humans', matchmaking2],
  ['Matchmaking: 3 humans', matchmaking3],
  ['Matchmaking: 4 humans', matchmaking4],
  ['Matchmaking: 4 humans Team', matchmakingTeam],
  ['Matchmaking: 2 humans Quick', matchmakingQuick],
  ['3-player table: 1 human + 2 bots', threeWithBots],
  ['4-player table: 2 humans + 2 bots', fourWithBots],
  ['Friends room: 3 humans', roomThree],
  ['Friends room: 4 humans', roomFour],
  ['3 players: one leaves mid-game', threeLeaves],
  ['4 players: one leaves mid-game', fourLeaves],
  ['Placed player leaves, keeps place, counted once, queues again', placedLeaverChecks],
  ['Duplicate login: never seated twice, one fee', duplicateLogin],
  ['Team: one partner quits mid-game, the other three play to gameOver', teamWithQuit],
  ['Idle player: one missed turn counts once', idlePlayerOneMiss],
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
  let server = null;
  try {
    server = await startServer();
    // All scenarios run at the same time. Each uses its own fee table or room, and its own device ids.
    await Promise.all(scenarios.map(([name, fn]) => runCase(name, fn, results)));
    await runCase('All-time and daily leaderboard match the games', leaderboardChecks, results);
  } catch (err) {
    results.push({ name: 'server start', ok: false });
    console.log(`FAIL server start\n     ${err.message}`);
  } finally {
    for (const p of sockets) { try { p.ws.close(); } catch { /* already closed */ } }
    if (server) server.kill();
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nonline: ${passed} passed, ${failed} failed (${results.length} total) in ${secsSince(started)} s`);
  process.exitCode = failed ? 1 : 0;
}

main();
