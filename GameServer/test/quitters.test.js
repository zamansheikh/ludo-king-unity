'use strict';

const assert = require('node:assert/strict');
const { LudoGame, Variant, Phase } = require('../src/ludoEngine');
const { Match } = require('../src/match');
const { Wallet } = require('../src/wallet');
const { Lobby } = require('../src/lobby');

// Quitting rules: a player who quits before finishing gets no prize and no win,
// whatever place they rank. Among several quitters the first to quit ranks last.
// A player who had already finished keeps their place and prize.

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Small seeded random generator, so every run plays the same games. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Plays a LudoGame to the end with seeded dice and pawn choices. */
function playOut(game, rand) {
  let steps = 0;
  while (!game.isOver) {
    assert.ok(steps++ < 100000, 'game did not end');
    if (game.phase === Phase.Roll) game.roll(1 + Math.floor(rand() * 6));
    else {
      const movable = game.currentMovable();
      game.move(movable[Math.floor(rand() * movable.length)]);
    }
  }
  return game;
}

function fakeClient(id, name) {
  return {
    id, name, avatar: 1, frame: 'frame_gold', match: null, queueKey: null, roomCode: null,
    sent: [], cursor: 0, auto: true, you: null,
    sendRaw(text) { this.sent.push(JSON.parse(text)); },
    send(msg) { this.sendRaw(JSON.stringify(msg)); },
    error(code, message) { this.send({ t: 'error', code, message }); },
  };
}

/** A match with human seats only. Seat i is clients[i] and gets colour seatsFor order. */
function humanMatch({ variant, players, fee, names }) {
  const wallet = new Wallet('');
  const clients = names.map((n) => fakeClient(`q-${n}`, n));
  for (const c of clients) wallet.describe(c.id, c.name, 1);
  const members = clients.map((c) => ({ id: c.id, name: c.name, avatar: 1, frame: 'frame_gold', client: c }));
  const match = new Match({ variant, players, fee, members, wallet });
  match.start();
  const colourOf = new Map(clients.map((c) => [c, match.seatOf(c).color]));
  return { wallet, clients, match, colourOf };
}

const gameOverOf = (client) => client.sent.find((m) => m.t === 'gameOver');

// ── Engine: ordering of quitters ─────────────────────────────────────────────

test('3 players: A quits, then B quits: C wins, ranking [C, B, A]', () => {
  const g = new LudoGame(Variant.Classic, [0, 1, 2]);
  g.forfeit(0);
  assert.equal(g.isOver, false, 'one quitter leaves two players, the game goes on');
  g.forfeit(1);
  assert.equal(g.isOver, true, 'the second quitter leaves one player, the game ends');
  assert.deepEqual(g.ranking, [2, 1, 0]);
});

test('4 players: three quit one after another: ranking is the reverse of quitting order', () => {
  const g = new LudoGame(Variant.Classic, [0, 1, 2, 3]);
  g.forfeit(0);
  g.forfeit(1);
  assert.equal(g.isOver, false);
  g.forfeit(2);
  assert.equal(g.isOver, true);
  assert.deepEqual(g.ranking, [3, 2, 1, 0]);
});

// ── Match: prizes, wins and balances ─────────────────────────────────────────

test('Match, 3 players: A quits, then B quits: C is paid, A and B get 0 and no win', () => {
  const fee = 100;
  const { wallet, clients, match, colourOf } = humanMatch({ variant: Variant.Classic, players: 3, fee, names: ['QA', 'QB', 'QC'] });
  const [A, B, C] = clients;
  match.handle(A, { t: 'leave' });
  assert.equal(match.ended, false);
  match.handle(B, { t: 'leave' });
  assert.equal(match.ended, true, 'the match ends when only one player is left');

  const over = gameOverOf(C);
  assert.ok(over, 'the remaining player gets gameOver');
  assert.deepEqual(over.ranking, [colourOf.get(C), colourOf.get(B), colourOf.get(A)], 'ranking [C, B, A]');
  const rewardOf = (c) => over.rewards.find((r) => r.color === colourOf.get(c)).coins;
  assert.equal(rewardOf(C), Math.round(2.0 * fee), 'the winner is paid the first-place prize');
  assert.equal(rewardOf(B), 0);
  assert.equal(rewardOf(A), 0);
  assert.equal(wallet.get(C.id).coins, 5000 - fee + 2 * fee);
  assert.equal(wallet.get(B.id).coins, 5000 - fee, 'a quitter gets back nothing');
  assert.equal(wallet.get(A.id).coins, 5000 - fee, 'a quitter gets back nothing');
  const board = wallet.leaderboard('all').entries.map((e) => e.name);
  assert.deepEqual(board, ['QC'], 'only the winner is on the leaderboard');
});

test('Match, 4 players: three quit in turn: only the winner is paid', () => {
  const fee = 250;
  const { wallet, clients, match, colourOf } = humanMatch({ variant: Variant.Classic, players: 4, fee, names: ['RA', 'RB', 'RC', 'RD'] });
  const [A, B, C, D] = clients;
  match.handle(A, { t: 'leave' });
  match.handle(B, { t: 'leave' });
  assert.equal(match.ended, false);
  match.handle(C, { t: 'leave' });
  assert.equal(match.ended, true);

  const over = gameOverOf(D);
  assert.ok(over, 'the winner gets gameOver');
  assert.deepEqual(over.ranking, [colourOf.get(D), colourOf.get(C), colourOf.get(B), colourOf.get(A)], 'reverse of quitting order');
  assert.equal(over.rewards.filter((r) => r.coins > 0).length, 1, 'only one player is paid');
  assert.equal(over.rewards[0].coins, Math.round(2.6 * fee));
  assert.equal(wallet.get(D.id).coins, 5000 - fee + Math.round(2.6 * fee));
  for (const c of [A, B, C]) assert.equal(wallet.get(c.id).coins, 5000 - fee, `${c.name} quit and is not paid`);
  assert.deepEqual(wallet.leaderboard('all').entries.map((e) => e.name), ['RD']);
});

test('Match, Team: a partner who quits gets 0 coins and no leaderboard win', () => {
  const fee = 1000;
  const { wallet, clients, match, colourOf } = humanMatch({ variant: Variant.Team, players: 4, fee, names: ['TA', 'TB', 'TC', 'TD'] });
  const quitter = clients[2];
  assert.equal(colourOf.get(quitter), 2, 'seat 2 is the partner of seat 0');
  match.handle(quitter, { t: 'leave' });
  // Ends the match now; the ranking follows the engine. The quitter's rules must hold either way.
  match.finish();

  const ranking = match.game.ranking;
  assert.ok(ranking.includes(2));
  assert.equal(ranking.filter((c) => c === 2).length, 1, 'quitter appears once');
  assert.equal(wallet.get(quitter.id).coins, 5000 - fee, 'quitter gets no prize');
  assert.equal(wallet.leaderboard('all').entries.some((e) => e.name === 'TC'), false, 'quitter has no win');
  const over = clients[0].sent.find((m) => m.t === 'gameOver');
  assert.equal(over.rewards.find((r) => r.color === 2).coins, 0);
});

// ── Team rules at Match level (virtual clock) ────────────────────────────────
//
// A quitting Team player with a human partner still in is covered by a bot. The last
// human on a team quitting ends the match at once, and the other team is paid. A player
// who finished before leaving keeps prize and win. Games run on a virtual clock, so
// many complete games take seconds.

const TEAM_FEE = 1000;
const STARTING = 5000;

function installClock() {
  const saved = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, now: Date.now };
  const v = { now: 1700000000000, timers: [], nextId: 1 };
  global.setTimeout = (fn, ms = 0, ...args) => {
    const id = v.nextId++;
    v.timers.push({ id, at: v.now + Math.max(0, Number(ms) || 0), fn, args });
    return id;
  };
  global.clearTimeout = (id) => { v.timers = v.timers.filter((t) => t.id !== id); };
  Date.now = () => v.now;
  return {
    v,
    restore() {
      global.setTimeout = saved.setTimeout;
      global.clearTimeout = saved.clearTimeout;
      Date.now = saved.now;
    },
  };
}

function fireNext(v) {
  let best = 0;
  for (let i = 1; i < v.timers.length; i++) {
    const a = v.timers[i];
    const b = v.timers[best];
    if (a.at < b.at || (a.at === b.at && a.id < b.id)) best = i;
  }
  const [t] = v.timers.splice(best, 1);
  v.now = Math.max(v.now, t.at);
  t.fn(...t.args);
}

/** Reacts to new messages for an automatic player: roll on phase Roll, move on phase Move. */
function pump(c) {
  while (c.cursor < c.sent.length) {
    const m = c.sent[c.cursor++];
    if (m.t === 'matchStart') c.you = m.you;
    if (!c.auto || !c.match || c.match.ended || m.t !== 'turn' || m.color !== c.you) continue;
    if (m.phase === 0) c.match.handle(c, { t: 'roll' });
    else if (m.phase === 1) c.match.handle(c, { t: 'move', pawn: m.movable[0] });
  }
}

/** Runs until done() is true. onStep runs before each timer fires. */
function drive(v, clients, done, onStep = null, maxSteps = 2000000) {
  for (let i = 0; i < maxSteps; i++) {
    for (const c of clients) pump(c);
    if (onStep) onStep();
    if (done()) return;
    if (v.timers.length === 0) throw new Error('no timers left, but the game did not finish');
    fireNext(v);
  }
  throw new Error('virtual game did not finish');
}

/** A bot covers a quitting Team seat whose partner is still a connected human. */
function assertBotCovers(ctx, quitter) {
  const colour = ctx.colourOf.get(quitter);
  const seat = ctx.match.seatByColor(colour);
  assert.equal(seat.bot, true, 'the quitter seat should now be a bot');
  assert.equal(seat.connected, false, 'the quitter seat is not connected');
  assert.equal(ctx.match.ended, false, 'the match goes on while the partner plays');
  for (const c of ctx.clients) {
    assert.equal(c.sent.some((m) => m.t === 'left' && m.color === colour), false, 'no left message for a bot-covered seat');
  }
  const observer = ctx.clients.find((c) => c !== quitter && c.match);   // someone still in the match
  const seatMsg = observer.sent.find((m) => m.t === 'seat' && m.color === colour);
  assert.ok(seatMsg, 'seat message broadcast for the quitter');
  assert.equal(seatMsg.bot, true);
  assert.equal(seatMsg.connected, false);
}

/** Team checks after a game: quitter 0 coins and no win; partner gets place prize and win. */
function checkTeamFinish(ctx, { quitter, partner, observer }) {
  const over = observer.sent.find((m) => m.t === 'gameOver');
  assert.ok(over, 'a connected player gets gameOver');
  const { ranking, rewards } = over;
  assert.equal(new Set(ranking).size, 4, 'each seat appears once in the ranking');
  const reward = (client) => rewards.find((r) => r.color === ctx.colourOf.get(client)).coins;
  assert.equal(reward(quitter), 0, 'the quitter gets no prize');
  assert.equal(ctx.wallet.get(quitter.id).coins, STARTING - TEAM_FEE, 'the quitter gets back nothing');
  const place = ranking.indexOf(ctx.colourOf.get(partner));
  const expected = place < 2 ? Math.round(1.8 * TEAM_FEE) : 0;
  assert.equal(reward(partner), expected, `partner prize for place ${place + 1}`);
  assert.equal(ctx.wallet.get(partner.id).coins, STARTING - TEAM_FEE + expected, 'partner final coins');
  const board = ctx.wallet.leaderboard('all').entries.map((e) => e.name);
  assert.equal(board.includes(partner.name), place < 2, 'partner has a win only when the team wins');
  assert.equal(board.includes(quitter.name), false, 'the quitter has no win');
  return { teamWon: place < 2 };
}

function teamWithFour(names) {
  return humanMatch({ variant: Variant.Team, players: 4, fee: TEAM_FEE, names });
}

test('Team: a partner who quits is covered by a bot, and the remaining team can win and lose', () => {
  const clock = installClock();
  try {
    const seen = { won: 0, lost: 0 };
    let games = 0;
    for (; games < 400 && !(seen.won && seen.lost); games++) {
      clock.v.timers = [];
      const ctx = teamWithFour(['TA0', 'TA1', 'TA2', 'TA3']);
      const [c0, c1, c2] = ctx.clients;
      c2.auto = false;
      ctx.match.handle(c2, { t: 'leave' });
      assertBotCovers(ctx, c2);
      drive(clock.v, ctx.clients, () => ctx.match.ended);
      const { teamWon } = checkTeamFinish(ctx, { quitter: c2, partner: c0, observer: c1 });
      if (teamWon) seen.won++; else seen.lost++;
    }
    assert.ok(seen.won > 0 && seen.lost > 0,
      `after ${games} games the remaining team won ${seen.won} and lost ${seen.lost}; both outcomes must be seen`);
  } finally { clock.restore(); }
});

test('Team: the last human on a team quits, so the match ends at once and the other team is paid', () => {
  const clock = installClock();
  try {
    const ctx = teamWithFour(['TB0', 'TB1', 'TB2', 'TB3']);
    const [c0, c1, c2, c3] = ctx.clients;
    c0.auto = false;
    c2.auto = false;
    ctx.match.handle(c0, { t: 'leave' });
    assertBotCovers(ctx, c0);
    ctx.match.handle(c2, { t: 'leave' });
    assert.equal(ctx.match.ended, true, 'the match ends as soon as the second team member quits');

    const over = c1.sent.find((m) => m.t === 'gameOver');
    assert.ok(over, 'the other team gets gameOver');
    assert.deepEqual(over.ranking.slice(0, 2).sort(), [1, 3], 'the other team is ranked first');
    assert.deepEqual(over.ranking.slice(2).sort(), [0, 2], 'the quitting team is ranked last');
    const reward = (color) => over.rewards.find((r) => r.color === color).coins;
    assert.equal(reward(1), Math.round(1.8 * TEAM_FEE));
    assert.equal(reward(3), Math.round(1.8 * TEAM_FEE));
    assert.equal(reward(0), 0);
    assert.equal(reward(2), 0);
    assert.equal(ctx.wallet.get(c1.id).coins, STARTING - TEAM_FEE + Math.round(1.8 * TEAM_FEE));
    assert.equal(ctx.wallet.get(c3.id).coins, STARTING - TEAM_FEE + Math.round(1.8 * TEAM_FEE));
    assert.equal(ctx.wallet.get(c0.id).coins, STARTING - TEAM_FEE);
    assert.equal(ctx.wallet.get(c2.id).coins, STARTING - TEAM_FEE);
    assert.deepEqual(ctx.wallet.leaderboard('all').entries.map((e) => e.name).sort(), ['TB1', 'TB3']);
  } finally { clock.restore(); }
});

test('Team: the partner is a bot from the start, so the human quitting ends the match at once', () => {
  const clock = installClock();
  try {
    // Three humans in seats 0, 1 and 2: seat 3 is a bot, partner of seat 1.
    const ctx = humanMatch({ variant: Variant.Team, players: 4, fee: TEAM_FEE, names: ['TP0', 'TP1', 'TP2'] });
    const [c0, c1] = ctx.clients;
    c1.auto = false;
    assert.equal(ctx.match.seatByColor(3).bot, true, 'seat 3 is a bot');
    ctx.match.handle(c1, { t: 'leave' });
    assert.equal(ctx.match.ended, true, 'match ends at once: no human is left on that team');

    const over = c0.sent.find((m) => m.t === 'gameOver');
    assert.ok(over, 'the remaining team gets gameOver');
    assert.deepEqual(over.ranking.slice(0, 2).sort(), [0, 2], 'the human team is ranked first');
    const reward = (color) => over.rewards.find((r) => r.color === color).coins;
    assert.equal(reward(0), Math.round(1.8 * TEAM_FEE));
    assert.equal(reward(2), Math.round(1.8 * TEAM_FEE));
    assert.equal(reward(1), 0, 'the quitter is not paid');
    assert.equal(ctx.wallet.get(c1.id).coins, STARTING - TEAM_FEE);
    assert.deepEqual(ctx.wallet.leaderboard('all').entries.map((e) => e.name).sort(), ['TP0', 'TP2']);
  } finally { clock.restore(); }
});

test('Team: a player who finished and leaves keeps prize and win; a later quit by the partner is covered by a bot', () => {
  const clock = installClock();
  try {
    let placedGames = 0;
    let games = 0;
    for (; games < 400 && placedGames < 5; games++) {
      clock.v.timers = [];
      const ctx = teamWithFour(['TC0', 'TC1', 'TC2', 'TC3']);
      const [c0, c1, c2] = ctx.clients;
      let placed = false;
      drive(clock.v, ctx.clients, () => ctx.match.ended, () => {
        if (placed || ctx.match.ended) return;
        if (!c0.sent.some((m) => m.t === 'moved' && m.color === 0 && m.finished)) return;
        // Only a game where the partner is still playing shows a later quit by the partner.
        if (ctx.match.game.finished.includes(2)) return;
        placed = true;
        c0.auto = false;
        ctx.match.handle(c0, { t: 'leave' });
        c2.auto = false;
        ctx.match.handle(c2, { t: 'leave' });
        assertBotCovers(ctx, c2);
        assert.equal(ctx.match.seatByColor(0).quit, false, 'a placed player is not a quitter');
      });
      if (!placed) continue;
      placedGames++;
      checkTeamFinish(ctx, { quitter: c2, partner: c0, observer: c1 });
    }
    assert.ok(placedGames >= 5, `the finished-then-left case was seen in ${placedGames} of ${games} games`);
  } finally { clock.restore(); }
});

test('Team: a quitter can queue again straight away and is not pulled back into the old match', () => {
  const clock = installClock();
  try {
    const wallet = new Wallet('');
    const lobby = new Lobby(wallet);
    const clients = ['LQ0', 'LQ1', 'LQ2', 'LQ3'].map((n) => fakeClient(`q-${n}`, n));
    for (const c of clients) wallet.describe(c.id, c.name, 1);
    for (const c of clients) lobby.queue(c, { t: 'queue', variant: 'team', players: 4, fee: TEAM_FEE });
    const [c0, c1, c2, c3] = clients;
    const oldMatch = c0.match;
    assert.ok(oldMatch, 'four queued players start a Team match');

    c2.auto = false;
    c2.match.handle(c2, { t: 'leave' });
    assert.equal(lobby.findSeat(c2.id), null, 'the quitter has no seat in a running match');

    c2.auto = true;
    lobby.queue(c2, { t: 'queue', variant: 'team', players: 4, fee: TEAM_FEE });
    assert.ok(c2.sent.some((m) => m.t === 'queued'), 'queued straight away');
    drive(clock.v, [c0, c1, c2, c3], () => c2.sent.filter((m) => m.t === 'matchStart').length >= 2);
    const starts = c2.sent.filter((m) => m.t === 'matchStart');
    assert.equal(starts.length, 2, 'one start for the old match and one for the new');
    assert.notEqual(starts[1].matchId, oldMatch.id, 'the new match is not the old one');
    assert.equal(starts[1].seats.filter((s) => s.id === c2.id).length, 1, 'one seat for the quitter in the new match');
    assert.equal(lobby.findSeat(c2.id).match.id, starts[1].matchId, 'the lobby seats the quitter in the new match');
  } finally { clock.restore(); }
});

// ── Runner ───────────────────────────────────────────────────────────────────

const secsSince = (t0) => ((Date.now() - t0) / 1000).toFixed(1);

function main() {
  const started = Date.now();
  let passed = 0;
  for (const { name, fn } of cases) {
    const t0 = Date.now();
    try {
      fn();
      passed++;
      console.log(`PASS ${name} (${secsSince(t0)} s)`);
    } catch (err) {
      console.log(`FAIL ${name} (${secsSince(t0)} s)\n     ${String(err.message).split('\n').join('\n     ')}`);
    }
  }
  const failed = cases.length - passed;
  console.log(`\nquitters: ${passed} passed, ${failed} failed (${cases.length} total) in ${secsSince(started)} s`);
  process.exitCode = failed ? 1 : 0;
}

main();
