'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5097;
const WS_URL = `ws://localhost:${PORT}/ws`;
const HEALTH_URL = `http://localhost:${PORT}/api/v1/ludo/health`;
const QUEUE_FILL_MS = 1500;
const ABANDON_MS = 8000;
const TURN_TIMEOUT_MS = 180000;
const ROLL = 0;

// Each scenario uses its own fee table (and device ids) so matchmaking never
// pairs clients from different scenarios.
const FEE_REJOIN = 100;
const FEE_RECONNECT = 250;
const FEE_ABANDON = 500;
const FEE_TAKE_BACK = 1000;
const FEE_ROLL_BACK = 2000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secsSince = (t0) => ((Date.now() - t0) / 1000).toFixed(1);

// ── Server process ────────────────────────────────────────────────────────────

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, DATA_FILE: 'off', PORT: String(PORT), QUEUE_FILL_MS: String(QUEUE_FILL_MS), ABANDON_MS: String(ABANDON_MS) };
    const child = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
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

// Global arrival counter: every received message gets a sequence number so a
// test can ask for "messages that arrived after this point" without racing.
let arrivals = 0;

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const client = { ws, inbox: [], handlers: [] };
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      msg.seq = ++arrivals;
      client.inbox.push(msg);
      for (const h of [...client.handlers]) h(msg);
    });
    ws.once('open', () => { ctx.clients.push(client); resolve(client); });
    ws.once('error', reject);
  });
}

function send(client, msg) { client.ws.send(JSON.stringify(msg)); }

function close(client) {
  return new Promise((resolve) => {
    if (client.ws.readyState === WebSocket.CLOSED) return resolve();
    client.ws.once('close', () => resolve());
    if (client.ws.readyState === WebSocket.OPEN) client.ws.close();
  });
}

// Resolves with the first message (already received or future) matching pred.
function waitFor(client, pred, label, ms = 10000) {
  const idx = client.inbox.findIndex(pred);
  if (idx >= 0) return Promise.resolve(client.inbox.splice(idx, 1)[0]);
  return new Promise((resolve, reject) => {
    const remove = () => {
      const k = client.handlers.indexOf(handler);
      if (k >= 0) client.handlers.splice(k, 1);
    };
    const timer = setTimeout(() => {
      remove();
      reject(new Error(`timed out after ${ms} ms waiting for ${label}`));
    }, ms);
    const handler = (msg) => {
      if (!pred(msg)) return;
      remove();
      clearTimeout(timer);
      const j = client.inbox.indexOf(msg);
      if (j >= 0) client.inbox.splice(j, 1);
      resolve(msg);
    };
    client.handlers.push(handler);
  });
}

// Messages that arrived after `mark` (a value of `arrivals` taken earlier).
function received(client, mark) { return client.inbox.filter((m) => m.seq > mark); }

// Predicate that only accepts messages arriving after `mark`.
const after = (mark, pred) => (m) => m.seq > mark && pred(m);

async function hello(client, deviceId, extra = {}) {
  send(client, { t: 'hello', deviceId, name: 'Tester', coins: 5000, ...extra });
  return waitFor(client, (m) => m.t === 'welcome', `welcome for ${deviceId}`);
}

function queueFor(client, fee) {
  send(client, { t: 'queue', variant: 'classic', players: 2, fee });
}

// Starts a 2-player match with one human and one bot seat.
async function startSolo(deviceId, fee) {
  const c = await connect();
  await hello(c, deviceId);
  queueFor(c, fee);
  const start = await waitFor(c, (m) => m.t === 'matchStart', `matchStart for ${deviceId}`, 5000);
  assert.equal(start.seats.filter((s) => s.bot).length, 1, 'exactly one seat should be a bot');
  assert.equal(start.coins, 5000 - fee, 'entry fee should be deducted once');
  return { c, start };
}

// Starts a 2-player match with two humans.
async function startPair(deviceA, deviceB, fee) {
  const a = await connect();
  const b = await connect();
  await hello(a, deviceA);
  await hello(b, deviceB);
  queueFor(a, fee);
  queueFor(b, fee);
  const startA = await waitFor(a, (m) => m.t === 'matchStart', `matchStart for ${deviceA}`, 5000);
  const startB = await waitFor(b, (m) => m.t === 'matchStart', `matchStart for ${deviceB}`, 5000);
  assert.equal(startA.matchId, startB.matchId, 'both humans should share one match');
  assert.equal(startA.coins, 5000 - fee, 'entry fee should be deducted once');
  return { a, b, startA, startB };
}

function leaveAndClose(...clients) {
  return Promise.all(clients.map(async (c) => {
    send(c, { t: 'leave' });
    await close(c);
  }));
}

async function healthMatches() {
  const res = await fetch(HEALTH_URL);
  return (await res.json()).matches;
}

// ── Shared state ─────────────────────────────────────────────────────────────

const ctx = { server: null, clients: [], s1: null };
const results = [];

// ── Scenarios ────────────────────────────────────────────────────────────────

async function rejoin() {
  const { a, b, startA } = await startPair('rj_a1', 'rj_b1', FEE_REJOIN);
  assert.equal(startA.prize, 180, 'prize for a 2-player fee-100 match');
  await close(a);
  await sleep(200);
  const a2 = await connect();
  const welcome = await hello(a2, 'rj_a1', { coins: 4900 });
  assert.equal(welcome.inMatch, true, 'welcome should report the running match');
  const resumed = await waitFor(a2, (m) => m.t === 'matchStart', 'resumed matchStart', 5000);
  assert.equal(resumed.matchId, startA.matchId, 'resumed into a different match');
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.prize, 180);
  assert.equal(resumed.room, false);
  ctx.s1 = { a: a2, b, matchId: startA.matchId };
}

async function noDoubleCharge() {
  assert.ok(ctx.s1, 'rejoin scenario did not produce a resumed seat');
  const { a, b, matchId } = ctx.s1;
  const mark = arrivals;
  queueFor(a, FEE_REJOIN);
  send(a, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  send(a, { t: 'joinRoom', code: 'ABCDEF' });
  await sleep(2500);
  const seen = received(a, mark);
  const extra = seen.filter((m) => ['queued', 'room', 'cancelled', 'error', 'matchStart'].includes(m.t));
  assert.deepEqual(extra.map((m) => ({ t: m.t, matchId: m.matchId })), [], 'queue, room or matchStart leaked while in a match');
  const before = await healthMatches();
  console.log(`     health matches now ${before} (other scenarios may change this count)`);
  await leaveAndClose(a, b);
}

async function bothReconnect() {
  const { a, b, startA } = await startPair('rj_a3', 'rj_b3', FEE_RECONNECT);
  await close(a);
  await close(b);
  await sleep(3000);
  const a2 = await connect();
  const b2 = await connect();
  const wa = await hello(a2, 'rj_a3', { coins: startA.coins });
  const wb = await hello(b2, 'rj_b3', { coins: startA.coins });
  assert.equal(wa.inMatch, true);
  assert.equal(wb.inMatch, true);
  const ra = await waitFor(a2, (m) => m.t === 'matchStart', 'resumed matchStart A', 5000);
  const rb = await waitFor(b2, (m) => m.t === 'matchStart', 'resumed matchStart B', 5000);
  assert.equal(ra.matchId, startA.matchId, 'human A resumed a different match');
  assert.equal(rb.matchId, startA.matchId, 'human B resumed a different match');
  assert.equal(ra.resumed, true);
  assert.equal(rb.resumed, true);
  await leaveAndClose(a2, b2);
}

async function bothAbandoned() {
  const { a, b, startA } = await startPair('rj_a4', 'rj_b4', FEE_ABANDON);
  await close(a);
  await close(b);
  await sleep(ABANDON_MS + 2000);
  const a2 = await connect();
  const welcome = await hello(a2, 'rj_a4', { coins: startA.coins });
  assert.equal(welcome.inMatch, false, 'abandoned match should not be resumable');
  const b2 = await connect();
  const welcomeB = await hello(b2, 'rj_b4', { coins: startA.coins });
  assert.equal(welcomeB.inMatch, false, 'abandoned match should not be resumable for B');
  await sleep(1500);
  assert.equal(received(a2, 0).filter((m) => m.t === 'matchStart').length, 0, 'matchStart sent for an abandoned match');
  assert.equal(received(b2, 0).filter((m) => m.t === 'matchStart').length, 0, 'matchStart sent for an abandoned match (B)');
  await close(a2);
  await close(b2);
}

// A human who never acts gets its seat handed to a bot after three misses and
// then takes it back. `reclaim` sends the message that returns the seat.
async function takeBackScenario(deviceId, fee, reclaim) {
  const { c, start } = await startSolo(deviceId, fee);
  const you = start.you;
  await waitFor(c, (m) => m.t === 'missed' && m.color === you && m.missed === 3, 'third missed', TURN_TIMEOUT_MS);
  await waitFor(c, (m) => m.t === 'seat' && m.color === you && m.bot === true, 'seat handed to bot', 5000);

  await sleep(1000);
  assert.ok(!received(c, 0).some((m) => m.t === 'gameOver'), 'match ended right after the seat went to a bot');

  const mark = arrivals;
  reclaim(c);
  const seat = await waitFor(c, after(mark, (m) => m.t === 'seat' && m.color === you), 'seat returned to human', 3000);
  assert.equal(seat.bot, false, 'seat should belong to the human again');

  const turn = await waitFor(c, after(mark, (m) => m.t === 'turn' && m.color === you && m.phase === ROLL), 'next roll turn for human', TURN_TIMEOUT_MS);
  assert.equal(turn.color, you);

  const quietMark = arrivals;
  await sleep(3000);
  assert.ok(!received(c, quietMark).some((m) => m.t === 'rolled' && m.color === you), 'server acted for the human within 3 s of its turn');

  const rollMark = arrivals;
  send(c, { t: 'roll' });
  const rolled = await waitFor(c, after(rollMark, (m) => m.t === 'rolled' && m.color === you), 'rolled after human roll', 3000);
  assert.ok(rolled.value >= 1 && rolled.value <= 6, `unexpected die value ${rolled.value}`);

  await leaveAndClose(c);
}

async function takeBackViaBack() {
  await takeBackScenario('rj_a5', FEE_TAKE_BACK, (c) => send(c, { t: 'back' }));
}

async function takeBackViaRoll() {
  await takeBackScenario('rj_a6', FEE_ROLL_BACK, (c) => send(c, { t: 'roll' }));
}

async function roomMatch() {
  const a = await connect();
  const b = await connect();
  await hello(a, 'rj_a7');
  await hello(b, 'rj_b7');
  send(a, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  const created = await waitFor(a, (m) => m.t === 'room', 'room after createRoom');
  send(b, { t: 'joinRoom', code: created.code });
  const isFull = (m) => m.t === 'room' && m.members.length === 2;
  await waitFor(a, isFull, 'two-member room on host');
  await waitFor(b, isFull, 'two-member room on guest');
  send(a, { t: 'startRoom' });
  const sa = await waitFor(a, (m) => m.t === 'matchStart', 'room matchStart for host', 5000);
  const sb = await waitFor(b, (m) => m.t === 'matchStart', 'room matchStart for guest', 5000);
  for (const s of [sa, sb]) {
    assert.equal(s.room, true, 'room match should report room true');
    assert.equal(s.resumed, false, 'a fresh room match is not a resume');
  }
  await leaveAndClose(a, b);
}

// ── Runner ───────────────────────────────────────────────────────────────────

const GROUPS = [
  { name: 'rejoin', cases: [
    ['Rejoin restores seat, match and prize', rejoin],
    ['Queue, createRoom and joinRoom do not start a second match', noDoubleCharge],
  ] },
  { name: 'reconnect', cases: [
    ['Both humans resume the same match after 3 s', bothReconnect],
  ] },
  { name: 'abandon', cases: [
    ['Match is not resumable after 8 s with nobody back', bothAbandoned],
  ] },
  { name: 'take-back', cases: [
    ['Seat returns to human on back', takeBackViaBack],
  ] },
  { name: 'roll-back', cases: [
    ['Seat returns to human on roll', takeBackViaRoll],
  ] },
  { name: 'room', cases: [
    ['Room match reports room true and resumed false', roomMatch],
  ] },
];

async function runCase(name, fn) {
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

async function runGroup(group) {
  for (const [name, fn] of group.cases) await runCase(name, fn);
}

async function main() {
  const started = Date.now();
  try {
    ctx.server = await startServer();
    await Promise.all(GROUPS.map(runGroup));
  } catch (err) {
    results.push({ name: 'server start', ok: false });
    console.log(`FAIL server start\n     ${err.message}`);
  } finally {
    for (const c of ctx.clients) await close(c).catch(() => {});
    if (ctx.server) ctx.server.kill();
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nrejoin: ${passed} passed, ${failed} failed (${results.length} total) in ${secsSince(started)} s`);
  process.exitCode = failed ? 1 : 0;
}

main();
