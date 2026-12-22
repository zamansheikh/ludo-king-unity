'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const { pick } = require('../src/botNames');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5099;
const WS_URL = `ws://localhost:${PORT}/ws`;
// A full 2-player game takes about 7 minutes at the server's animation delays
// (measured at 410 s), so the budget needs margin above that.
const GAME_TIMEOUT_MS = 900000;

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

// ── Server process ────────────────────────────────────────────────────────────

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, DATA_FILE: 'off', PORT: String(PORT), QUEUE_FILL_MS: '500' };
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

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const client = { ws, inbox: [], handlers: [] };
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      client.inbox.push(msg);
      for (const h of [...client.handlers]) h(msg);
    });
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}

function send(client, msg) { client.ws.send(JSON.stringify(msg)); }

function close(client) {
  return new Promise((resolve) => {
    if (client.ws.readyState === WebSocket.CLOSED) return resolve();
    client.ws.once('close', () => resolve());
    client.ws.close();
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

async function hello(client, deviceId, extra = {}) {
  send(client, { t: 'hello', deviceId, name: 'Tester', coins: 5000, ...extra });
  return waitFor(client, (m) => m.t === 'welcome', `welcome for ${deviceId}`);
}

// ── Shared state across the sequential tests ────────────────────────────────

const ctx = { server: null, main: null, gameOver: null };

// ── Tests ────────────────────────────────────────────────────────────────────

test('hello returns welcome with the seeded coin balance', async () => {
  ctx.main = await connect();
  const welcome = await hello(ctx.main, 'tester1');
  assert.equal(welcome.coins, 5000);
  assert.equal(typeof welcome.playerId, 'string');
});

test('queue 2-player classic fills with a bot and deducts the fee', async () => {
  const c = ctx.main;
  send(c, { t: 'queue', variant: 'classic', players: 2, fee: 100 });
  await waitFor(c, (m) => m.t === 'queued', 'queued');
  const start = await waitFor(c, (m) => m.t === 'matchStart', 'matchStart', 5000);
  assert.equal(start.seats.length, 2);
  assert.equal(start.seats.filter((s) => s.bot).length, 1, 'exactly one seat should be a bot');
  assert.equal(start.you, 0);
  assert.equal(start.coins, 4900);
});

test('play the full 2-player game automatically to gameOver', async () => {
  const c = ctx.main;
  // Plays from the matchStart already received in the previous test.
  const you = 0;
  let waitingRoll = false;   // a roll has been sent and not yet answered
  let rollSeq = 0;           // increments on every 'rolled' for us
  const movedFor = new Set(); // roll sequence numbers we already moved for
  let done = false;
  const started = Date.now();

  const tryMove = (seq, movable) => {
    if (done || seq !== rollSeq || movedFor.has(seq) || !movable || movable.length === 0) return;
    movedFor.add(seq);
    send(c, { t: 'move', pawn: movable[0] });
  };

  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      done = true;
      c.handlers.splice(c.handlers.indexOf(handler), 1);
      reject(new Error(`game did not finish within ${GAME_TIMEOUT_MS / 1000} s`));
    }, GAME_TIMEOUT_MS);

    const handler = (m) => {
      switch (m.t) {
        case 'turn':
          if (m.color !== you) break;
          if (m.phase === 0 && !waitingRoll) {
            waitingRoll = true;
            send(c, { t: 'roll' });
          } else if (m.phase === 1) {
            tryMove(rollSeq, m.movable);
          }
          break;
        case 'rolled':
          if (m.color !== you) break;
          waitingRoll = false;
          rollSeq++;
          if (!m.turnLost && !m.noMoves && m.movable.length) {
            const seq = rollSeq;
            // The server ignores moves during its roll animation, so wait it out.
            setTimeout(() => tryMove(seq, m.movable), 1000);
          }
          break;
        case 'gameOver':
          clearTimeout(timer);
          done = true;
          c.handlers.splice(c.handlers.indexOf(handler), 1);
          resolve(m);
          break;
        case 'error':
          clearTimeout(timer);
          done = true;
          c.handlers.splice(c.handlers.indexOf(handler), 1);
          reject(new Error(`server error during play: ${m.code} ${m.message}`));
          break;
        default:
          break;
      }
    };
    c.handlers.push(handler);
  });

  ctx.gameOver = result;
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`     game finished in ${elapsed} s, ranking ${JSON.stringify(result.ranking)}`);
  assert.equal(result.ranking.length, 2);
  assert.deepEqual([...result.ranking].sort((a, b) => a - b), [0, 2]);
  assert.equal(typeof result.coins, 'number');
});

test('rooms: create, join, start, and leave without crashing', async () => {
  const a = await connect();
  const b = await connect();
  ctx.roomClients = [a, b];
  await hello(a, 'roomA');
  await hello(b, 'roomB');

  send(a, { t: 'createRoom', variant: 'classic', players: 2, fee: 0 });
  const created = await waitFor(a, (m) => m.t === 'room', 'room after createRoom');
  assert.equal(typeof created.code, 'string');

  send(b, { t: 'joinRoom', code: created.code });
  const isTwo = (m) => m.t === 'room' && m.members.length === 2;
  await waitFor(a, isTwo, 'two-member room on host');
  await waitFor(b, isTwo, 'two-member room on guest');

  send(a, { t: 'startRoom' });
  await waitFor(a, (m) => m.t === 'matchStart', 'matchStart for host', 5000);
  await waitFor(b, (m) => m.t === 'matchStart', 'matchStart for guest', 5000);

  send(a, { t: 'leave' });
  send(b, { t: 'leave' });
  await new Promise((r) => setTimeout(r, 300));

  const probe = await connect();
  ctx.roomClients.push(probe);
  await hello(probe, 'roomProbe');
  send(probe, { t: 'ping' });
  await waitFor(probe, (m) => m.t === 'pong', 'pong after leaves');
});

test('joinRoom with a bad code returns no_room', async () => {
  const c = await connect();
  ctx.roomClients.push(c);
  await hello(c, 'errTester');
  send(c, { t: 'joinRoom', code: 'ZZZZZZ' });
  const err = await waitFor(c, (m) => m.t === 'error', 'error for bad room code');
  assert.equal(err.code, 'no_room');
});

test('bots at one table never share a name with each other or with a person', () => {
  for (let table = 0; table < 2000; table++) {
    const taken = ['Zara'];
    const botNames = [];
    for (let seat = 0; seat < 3; seat++) {
      const bot = pick(taken);
      botNames.push(bot.name);
      taken.push(bot.name);
    }
    assert.equal(new Set(botNames).size, 3, `duplicate bot names: ${botNames.join(', ')}`);
    assert.ok(!botNames.includes('Zara'), `bot took the human's name: ${botNames.join(', ')}`);
  }
});

// ── Runner ────────────────────────────────────────────────────────────────────

ctx.roomClients = [];

async function main() {
  const started = Date.now();
  let passed = 0;
  const failed = [];
  try {
    ctx.server = await startServer();
    for (const { name, fn } of cases) {
      try {
        await fn();
        passed++;
        console.log(`PASS ${name}`);
      } catch (err) {
        failed.push(name);
        console.log(`FAIL ${name}\n     ${String(err.message).split('\n').join('\n     ')}`);
      }
    }
  } catch (err) {
    failed.push('server start');
    console.log(`FAIL server start\n     ${err.message}`);
  } finally {
    for (const c of [ctx.main, ...ctx.roomClients]) if (c) await close(c).catch(() => {});
    if (ctx.server) ctx.server.kill();
  }
  const secs = ((Date.now() - started) / 1000).toFixed(2);
  console.log(`\nmatch: ${passed} passed, ${failed.length} failed (${cases.length} total) in ${secs} s`);
  process.exitCode = failed.length ? 1 : 0;
}

main();
