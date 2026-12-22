'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { Wallet } = require('../src/wallet');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5201;
const BASE = `http://localhost:${PORT}`;
const PROBE = path.join(__dirname, 'helpers', 'identity-probe.js');

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

// ── Helpers ──────────────────────────────────────────────────────────────────

const at = (iso) => Date.parse(iso);

/** A clock the test moves by hand. */
function fakeClock(iso) {
  const clock = { now: at(iso) };
  clock.fn = () => clock.now;
  clock.goTo = (iso2) => { clock.now = at(iso2); };
  return clock;
}

function walletAt(iso) {
  const clock = fakeClock(iso);
  const wallet = new Wallet('', clock.fn);
  wallet.clock_ = clock;
  return wallet;
}

/** Records `wins` wins and `losses` losses for an id at the wallet's current clock. */
function play(wallet, id, { wins = 0, losses = 0, name = `name-${id}` } = {}) {
  wallet.describe(id, name, 3);
  for (let i = 0; i < wins; i++) wallet.recordGame(id, true);
  for (let i = 0; i < losses; i++) wallet.recordGame(id, false);
}

const names = (board) => board.entries.map((e) => e.name);

function b64url(obj) { return Buffer.from(JSON.stringify(obj)).toString('base64url'); }

function signHs256(payload, secret, header = { alg: 'HS256', typ: 'JWT' }) {
  const body = `${b64url(header)}.${b64url(payload)}`;
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function unsignedAlgNone(payload) {
  return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`;
}

const sha16 = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Runs identity.js in a child process with an explicit JWT environment. */
function probeIdentity(secret, input) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('JWT_')) delete env[key];
  if (secret) env.JWT_SECRET = secret;
  const run = spawnSync(process.execPath, [PROBE, JSON.stringify(input)], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(run.status, 0, `identity probe failed: ${run.stderr}`);
  return JSON.parse(run.stdout);
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, DATA_FILE: 'off', PORT: String(PORT) };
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

// ── Wallet: periods and ranking ──────────────────────────────────────────────

test('daily, weekly and all-time counts are separate', () => {
  // Tuesday 22 Dec 2026, UTC. The week started Monday 21 Dec.
  const w = walletAt('2026-12-22T10:00:00Z');
  play(w, 'today', { wins: 2 });
  w.clock_.goTo('2026-12-21T09:00:00Z');
  play(w, 'monday', { wins: 1 });
  w.clock_.goTo('2026-12-17T09:00:00Z');
  play(w, 'thursday', { wins: 3 });
  w.clock_.goTo('2026-12-22T10:00:00Z');

  assert.deepEqual(names(w.leaderboard('daily')), ['name-today']);
  assert.deepEqual(w.leaderboard('daily').entries.map((e) => e.wins), [2]);
  assert.deepEqual(names(w.leaderboard('weekly')), ['name-today', 'name-monday']);
  assert.deepEqual(names(w.leaderboard('all')), ['name-thursday', 'name-today', 'name-monday']);
  assert.deepEqual(w.leaderboard('all').entries.map((e) => e.wins), [3, 2, 1]);
});

test('daily count rolls over at midnight UTC, weekly keeps the win', () => {
  const w = walletAt('2026-12-22T23:59:59Z');
  play(w, 'late', { wins: 1 });
  w.clock_.goTo('2026-12-23T00:00:01Z');
  assert.deepEqual(names(w.leaderboard('daily')), [], 'yesterday win must not count today');
  assert.deepEqual(names(w.leaderboard('weekly')), ['name-late'], 'same week, still counted');
  assert.deepEqual(names(w.leaderboard('all')), ['name-late']);
  play(w, 'late', { wins: 1 });
  assert.deepEqual(w.leaderboard('daily').entries.map((e) => e.wins), [1], 'only the new day counts today');
  assert.deepEqual(w.leaderboard('all').entries.map((e) => e.wins), [2]);
});

test('weekly board starts on Monday: Sunday win drops out on Monday', () => {
  const w = walletAt('2026-12-26T23:00:00Z');   // Saturday
  play(w, 'sat', { wins: 1 });
  w.clock_.goTo('2026-12-27T23:00:00Z');        // Sunday, same week
  play(w, 'sun', { wins: 1 });
  assert.deepEqual(names(w.leaderboard('weekly')).sort(), ['name-sat', 'name-sun']);

  w.clock_.goTo('2026-12-28T00:00:05Z');        // Monday 28 Dec starts a new week
  assert.deepEqual(names(w.leaderboard('weekly')), [], 'the old week is closed on Monday');
  assert.deepEqual(names(w.leaderboard('all')).sort(), ['name-sat', 'name-sun']);
  play(w, 'mon', { wins: 1 });
  assert.deepEqual(names(w.leaderboard('weekly')), ['name-mon']);
  assert.deepEqual(names(w.leaderboard('daily')), ['name-mon']);
});

test('ordering: wins first, then fewer games, players with 0 wins absent', () => {
  const w = walletAt('2026-12-22T10:00:00Z');
  play(w, 'many-games', { wins: 2, losses: 3 });   // 5 games
  play(w, 'few-games', { wins: 2, losses: 0 });    // 2 games, same wins
  play(w, 'top', { wins: 4, losses: 9 });
  play(w, 'no-wins', { losses: 5 });
  const board = w.leaderboard('all');
  assert.deepEqual(names(board), ['name-top', 'name-few-games', 'name-many-games']);
  assert.deepEqual(board.entries.map((e) => e.rank), [1, 2, 3]);
  assert.ok(!names(board).includes('name-no-wins'), 'a player with no wins must not be listed');
});

test('me is present with the right rank even when outside the limit', () => {
  const w = walletAt('2026-12-22T10:00:00Z');
  for (let i = 0; i < 60; i++) play(w, `p${i}`, { wins: i + 1 });
  play(w, 'nobody', { losses: 2 });
  const board = w.leaderboard('all', 'p0', 50);
  assert.equal(board.entries.length, 50, 'entries respect the limit');
  assert.equal(board.entries[0].rank, 1, 'top entry is the most wins');
  assert.equal(board.me.rank, 60, 'viewer with 1 win is 60th');
  assert.equal(board.me.wins, 1);
  assert.equal(board.me.you, true);
  assert.equal(board.entries.filter((e) => e.you).length, 0, 'viewer is not inside the limited list');

  const top = w.leaderboard('all', 'p59', 1);
  assert.equal(top.entries.length, 1);
  assert.equal(top.entries[0].you, true, 'you flag is set on the viewer row');
  assert.equal(top.me.rank, 1);
});

test('a viewer with no wins has me = null; no you flags for anonymous views', () => {
  const w = walletAt('2026-12-22T10:00:00Z');
  play(w, 'a', { wins: 1 });
  play(w, 'idle', { losses: 1 });
  assert.equal(w.leaderboard('all', 'idle').me, null);
  assert.ok(w.leaderboard('all').entries.every((e) => e.you === false));
  assert.equal(w.leaderboard('all').me, null);
});

test('no player id appears in the leaderboard output', () => {
  const w = walletAt('2026-12-22T10:00:00Z');
  const secretId = 'player-secret-id-7f3a9c';
  play(w, secretId, { wins: 1, name: 'Secret Fan' });
  play(w, 'd_otherguest', { wins: 1, name: 'Other Fan' });
  for (const period of ['daily', 'weekly', 'all']) {
    const text = JSON.stringify(w.leaderboard(period, secretId));
    assert.ok(!text.includes(secretId), `${period} leaks the viewer id`);
    assert.ok(!text.includes('d_otherguest'), `${period} leaks another player id`);
    assert.ok(!text.includes('"id"'), `${period} has an id field`);
  }
  assert.equal(w.leaderboard('all', secretId).me.you, true);
});

// ── Wallet: persistence ──────────────────────────────────────────────────────

test('save and reload keeps the rankings', () => {
  const file = path.join(os.tmpdir(), `royal-ludo-lb-${process.pid}-${Date.now()}.json`);
  try {
    const clock = fakeClock('2026-12-22T10:00:00Z');
    const w = new Wallet(file, clock.fn);
    play(w, 'keep-a', { wins: 3, losses: 1 });
    play(w, 'keep-b', { wins: 1 });
    play(w, 'keep-none', { losses: 4 });
    w.save();
    const before = {
      daily: w.leaderboard('daily'), weekly: w.leaderboard('weekly'), all: w.leaderboard('all'),
    };
    const again = new Wallet(file, clock.fn);
    assert.deepEqual(again.leaderboard('daily'), before.daily);
    assert.deepEqual(again.leaderboard('weekly'), before.weekly);
    assert.deepEqual(again.leaderboard('all'), before.all);
    assert.deepEqual(names(again.leaderboard('all')), ['name-keep-a', 'name-keep-b']);
  } finally {
    for (const f of [file, `${file}.tmp`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

test('a damaged data file throws and is left untouched', () => {
  const file = path.join(os.tmpdir(), `royal-ludo-lb-bad-${process.pid}-${Date.now()}.json`);
  const damaged = '{"players": [{"id": "x", "wins": 1';
  try {
    fs.writeFileSync(file, damaged);
    assert.throws(() => new Wallet(file, fakeClock('2026-12-22T10:00:00Z').fn), SyntaxError);
    assert.equal(fs.readFileSync(file, 'utf8'), damaged, 'the damaged file must not be rewritten');
    assert.ok(!fs.existsSync(`${file}.tmp`), 'no temporary file should be written');
  } finally {
    for (const f of [file, `${file}.tmp`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

// ── Identity ─────────────────────────────────────────────────────────────────

test('without a secret: same sub gives the same id, different sub a different one', () => {
  const tokenA = signHs256({ sub: 'user-42', iat: 1 }, 'anything');
  const tokenB = signHs256({ sub: 'user-42', iat: 999, role: 'other' }, 'other-key');
  const tokenC = signHs256({ sub: 'user-43', iat: 1 }, 'anything');
  const out = probeIdentity('', { tokens: { a: tokenA, b: tokenB, c: tokenC }, devices: [] });
  assert.equal(out.verifies, false);
  assert.equal(out.ids.a, out.ids.b, 'two JWTs with the same sub must map to one player');
  assert.notEqual(out.ids.a, out.ids.c, 'a different sub must map to a different player');
  assert.equal(out.ids.a, `u_${sha16('user-42')}`);
  assert.ok(!out.ids.a.includes('user-42'), 'the raw sub must not appear in the id');
});

test('device ids are hashed: stable per device, raw id never returned', () => {
  const out = probeIdentity('', { tokens: {}, devices: ['device-ABC-123', 'device-ABC-123', 'device-XYZ-9'] });
  const [first, second, other] = out.devices;
  assert.equal(first, second, 'the same device must give the same id');
  assert.ok(first !== other, 'different devices must differ');
  assert.ok(first.startsWith('d_'), 'guest ids use the d_ prefix');
  assert.ok(!JSON.stringify(out).includes('device-ABC-123'), 'the raw device id must never appear in output');
});

test('with JWT_SECRET: a correctly signed HS256 token is accepted', () => {
  const secret = 'royal-ludo-test-secret';
  const good = signHs256({ sub: 'user-42', exp: Math.floor(Date.now() / 1000) + 600 }, secret);
  const out = probeIdentity(secret, { tokens: { good }, devices: [] });
  assert.equal(out.verifies, true);
  assert.equal(out.ids.good, `u_${sha16('user-42')}`);
});

test('with JWT_SECRET: wrong signature, alg none, expired and tampered tokens are rejected', () => {
  const secret = 'royal-ludo-test-secret';
  const now = Math.floor(Date.now() / 1000);
  const tokens = {
    wrongKey: signHs256({ sub: 'user-42', exp: now + 600 }, 'attacker-key'),
    algNone: unsignedAlgNone({ sub: 'user-42', exp: now + 600 }),
    algNoneWithSig: `${b64url({ alg: 'none' })}.${b64url({ sub: 'user-42' })}.abc`,
    expired: signHs256({ sub: 'user-42', exp: now - 60 }, secret),
    tampered: (() => {
      const real = signHs256({ sub: 'user-42', exp: now + 600 }, secret);
      const [h, , s] = real.split('.');
      return `${h}.${b64url({ sub: 'someone-else', exp: now + 600 })}.${s}`;
    })(),
    noSignature: `${b64url({ alg: 'HS256' })}.${b64url({ sub: 'user-42' })}`,
  };
  const out = probeIdentity(secret, { tokens, devices: ['guest-1'] });
  for (const name of Object.keys(tokens)) assert.equal(out.ids[name], null, `${name} token must be rejected`);
  assert.ok(out.devices[0].startsWith('d_'), 'guests still get hashed ids with a secret set');
});

// ── REST over a spawned server ───────────────────────────────────────────────

test('REST: leaderboard periods return 200, a bad period returns 400', async () => {
  for (const period of ['daily', 'weekly', 'all']) {
    const res = await fetch(`${BASE}/api/v1/ludo/leaderboard?period=${period}`);
    assert.equal(res.status, 200, `period=${period}`);
    const body = await res.json();
    assert.equal(body.period, period);
    assert.ok(Array.isArray(body.entries), 'entries is an array');
    assert.ok('me' in body, 'me is present');
  }
  const bad = await fetch(`${BASE}/api/v1/ludo/leaderboard?period=monthly`);
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error, 'a 400 explains the valid periods');
});

test('REST: session extend returns data.token', async () => {
  const token = signHs256({ sub: 'rest-player' }, 'unused');
  const res = await fetch(`${BASE}/api/v1/games/session/extend`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.token, token, 'the token is returned for the game to keep using');
  assert.equal(typeof body.data.expiresIn, 'number');

  const anon = await fetch(`${BASE}/api/v1/games/session/extend`, { method: 'POST' });
  assert.equal(anon.status, 401, 'extend without a token is refused');
});

// ── Runner ───────────────────────────────────────────────────────────────────

const secsSince = (t0) => ((Date.now() - t0) / 1000).toFixed(1);

async function main() {
  const started = Date.now();
  const results = [];
  let server = null;
  try {
    server = await startServer();
    for (const { name, fn } of cases) {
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
  } catch (err) {
    console.log(`FAIL server start\n     ${err.message}`);
    results.push({ name: 'server start', ok: false });
  } finally {
    if (server) server.kill();
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nleaderboard: ${passed} passed, ${failed} failed (${results.length} total) in ${secsSince(started)} s`);
  process.exitCode = failed ? 1 : 0;
}

main();
