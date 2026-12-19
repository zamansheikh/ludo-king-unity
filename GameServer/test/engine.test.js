'use strict';

const assert = require('node:assert/strict');
const { LudoGame, Variant, Phase, FINISH, YARD, trackIndex, isSafe, seatsFor } = require('../src/ludoEngine');
const { chooseMove, Level } = require('../src/botBrain');

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

// Small deterministic PRNG (mulberry32) so simulated games are reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function classic2() { return new LudoGame(Variant.Classic, [0, 2]); }
// Test helper: put one colour's pawns on exact steps. Caller keeps phase/current consistent.
function setSteps(game, color, steps) { game.steps[color] = [...steps]; }

// ── Track geometry ────────────────────────────────────────────────────────────

test('trackIndex is offset by the colour start square', () => {
  for (let c = 0; c < 4; c++) assert.equal(trackIndex(c, 0), c * 13);
  assert.equal(trackIndex(2, 50), 24);
});

test('trackIndex is -1 for yard and home-lane steps', () => {
  assert.equal(trackIndex(0, 51), -1);
  assert.equal(trackIndex(0, 56), -1);
  assert.equal(trackIndex(0, -1), -1);
  assert.equal(trackIndex(0, 50), 50);
});

test('safe squares are exactly 0, 8, 13, 21, 26, 34, 39, 47', () => {
  for (const t of [0, 8, 13, 21, 26, 34, 39, 47]) assert.equal(isSafe(t), true, `track ${t} should be safe`);
  for (const t of [1, 12, 14, 51]) assert.equal(isSafe(t), false, `track ${t} should not be safe`);
});

// ── Turn rules ────────────────────────────────────────────────────────────────

test('yard pawns leave only with a 6; a non-6 with all pawns in yard passes the turn', () => {
  for (let v = 1; v <= 5; v++) {
    const g = classic2();
    const out = g.roll(v);
    assert.deepEqual(out.movable, [], `roll ${v} should have no movable pawns`);
    assert.equal(out.noMoves, true);
    assert.equal(g.current, 2, `roll ${v} should pass to seat 2`);
    assert.equal(g.phase, Phase.Roll);
  }
});

test('a 6 lets every yard pawn out', () => {
  const g = classic2();
  const out = g.roll(6);
  assert.deepEqual(out.movable, [0, 1, 2, 3]);
  assert.equal(g.phase, Phase.Move);
});

test('quick mode starts pawns on the track, not in the yard', () => {
  const g = new LudoGame(Variant.Quick, [0, 2]);
  assert.deepEqual(g.steps[0], [0, 0, 0, 0]);
  assert.deepEqual(g.roll(1).movable, [0, 1, 2, 3]);
});

test('a 6 with no movable pawns keeps the turn', () => {
  const g = classic2();
  setSteps(g, 0, [51, 51, 51, 51]); // 51 + 6 overshoots FINISH (56)
  const out = g.roll(6);
  assert.equal(out.noMoves, true);
  assert.equal(g.current, 0);
  assert.equal(g.phase, Phase.Roll);
});

test('three sixes in a row lose the turn', () => {
  const g = classic2();
  g.roll(6); g.move(0);            // out of the yard onto step 0; a 6 grants an extra turn
  assert.equal(g.phase, Phase.Roll);
  assert.equal(g.current, 0);
  g.roll(6); g.move(0);            // step 6
  assert.equal(g.current, 0);
  assert.equal(g.phase, Phase.Roll);
  const out = g.roll(6);           // third six
  assert.equal(out.turnLost, true);
  assert.equal(g.current, 2);
  assert.equal(g.phase, Phase.Roll);
  assert.equal(g.sixStreak, 0);
});

// ── Captures ──────────────────────────────────────────────────────────────────

test('capture on a non-safe square sends the opponent to yard and grants an extra turn', () => {
  const g = classic2();
  setSteps(g, 0, [7, YARD, YARD, YARD]);   // track 7
  setSteps(g, 2, [36, YARD, YARD, YARD]);  // track (26 + 36) % 52 = 10
  g.roll(3);                               // pawn 0: 7 -> 10
  const out = g.move(0);
  assert.equal(out.captures.length, 1);
  assert.deepEqual(out.captures[0], { color: 2, pawn: 0, from: 36 });
  assert.equal(g.steps[2][0], YARD);
  assert.equal(out.extraTurn, true);
  assert.equal(g.current, 0);
  assert.equal(g.phase, Phase.Roll);
});

test('no capture on a safe square', () => {
  const g = classic2();
  setSteps(g, 0, [7, YARD, YARD, YARD]);
  setSteps(g, 2, [39, YARD, YARD, YARD]); // track 13, which is safe
  g.roll(6);                              // pawn 0: 7 -> 13
  const out = g.move(0);
  assert.deepEqual(out.captures, []);
  assert.equal(g.steps[2][0], 39);
});

// ── Finishing ─────────────────────────────────────────────────────────────────

test('exact finish: step 53 cannot move 4 but moves 3 into home with an extra turn', () => {
  const g = classic2();
  setSteps(g, 0, [53, YARD, YARD, YARD]);
  assert.equal(g.canMove(0, 0, 4), false);
  assert.equal(g.canMove(0, 0, 3), true);

  const blocked = g.roll(4);
  assert.equal(blocked.noMoves, true);
  assert.equal(g.current, 2);

  const g2 = classic2();
  setSteps(g2, 0, [53, YARD, YARD, YARD]);
  g2.roll(3);
  const out = g2.move(0);
  assert.equal(out.reachedHome, true);
  assert.equal(out.extraTurn, true);
  assert.equal(g2.steps[0][0], FINISH);
  assert.equal(g2.current, 0);
  assert.equal(g2.phase, Phase.Roll);
});

test('forfeit in a 2-player game ends it with the remaining seat ranked first', () => {
  const g = classic2();
  g.forfeit(2);
  assert.equal(g.isOver, true);
  assert.equal(g.ranking[0], 0);
  assert.deepEqual([...g.ranking].sort((a, b) => a - b), [0, 2]);
});

// ── Bot-vs-bot simulation ─────────────────────────────────────────────────────

function playGame(variant, players, seed) {
  const game = new LudoGame(variant, seatsFor(players, variant));
  const rng = mulberry32(seed);
  let actions = 0;
  while (!game.isOver && actions < 5000) {
    if (game.phase === Phase.Roll) game.roll(1 + Math.floor(rng() * 6));
    else game.move(chooseMove(game, Level.Hard, rng));
    actions++;
  }
  return { game, actions };
}

const simConfigs = [
  {
    name: 'Classic 2 players', variant: Variant.Classic, players: 2,
    check(g) { assert.equal(g.pawnsHome(g.ranking[0]), 4, 'classic winner must have 4 pawns home'); },
  },
  {
    name: 'Classic 3 players', variant: Variant.Classic, players: 3,
    check(g) { assert.equal(g.pawnsHome(g.ranking[0]), 4, 'classic winner must have 4 pawns home'); },
  },
  {
    name: 'Classic 4 players', variant: Variant.Classic, players: 4,
    check(g) { assert.equal(g.pawnsHome(g.ranking[0]), 4, 'classic winner must have 4 pawns home'); },
  },
  {
    name: 'Quick 4 players', variant: Variant.Quick, players: 4,
    check(g) { assert.ok(g.pawnsHome(g.ranking[0]) >= 2, 'quick winner must have at least 2 pawns home'); },
  },
  {
    name: 'Team 4 players', variant: Variant.Team, players: 4,
    check(g) {
      const [a, b] = g.ranking;
      assert.equal((a + 2) % 4, b, `ranking[0] (${a}) and ranking[1] (${b}) must be partners`);
    },
  },
];

simConfigs.forEach((cfg, idx) => {
  test(`200 bot-vs-bot games end cleanly: ${cfg.name}`, () => {
    let maxActions = 0;
    for (let i = 0; i < 200; i++) {
      const seed = 7919 * (idx + 1) + i;
      const { game, actions } = playGame(cfg.variant, cfg.players, seed);
      maxActions = Math.max(maxActions, actions);
      assert.equal(game.isOver, true, `game seed ${seed} did not end within 5000 actions (ran ${actions})`);
      const seats = [...game.seats].sort((a, b) => a - b);
      assert.deepEqual([...game.ranking].sort((a, b) => a - b), seats, `seed ${seed}: ranking must list each seat once`);
      cfg.check(game);
    }
    return `max ${maxActions} actions`;
  });
});

// ── Runner ────────────────────────────────────────────────────────────────────

const started = Date.now();
let passed = 0;
const failed = [];
for (const { name, fn } of cases) {
  try {
    const note = fn();
    passed++;
    console.log(`PASS ${name}${note ? ` (${note})` : ''}`);
  } catch (err) {
    failed.push(name);
    console.log(`FAIL ${name}\n     ${String(err.message).split('\n').join('\n     ')}`);
  }
}
const secs = ((Date.now() - started) / 1000).toFixed(2);
console.log(`\nengine: ${passed} passed, ${failed.length} failed (${cases.length} total) in ${secs} s`);
process.exitCode = failed.length ? 1 : 0;
