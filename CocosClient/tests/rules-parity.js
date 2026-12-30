'use strict';

/*
 * Parity test: the TypeScript rules port in assets/scripts/core must behave
 * exactly like the game server's JavaScript engine. Both engines receive the
 * same rolls and pawn choices, and every step is compared.
 *
 * Optional environment: SERVER_SRC (server src folder), TS_LIB (typescript.js).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const TS_LIB = process.env.TS_LIB ||
  'D:/CocosEditors/Creator/3.8.8/resources/resources/3d/engine/node_modules/@cocos/typescript/lib/typescript.js';
const SERVER_SRC = path.resolve(process.env.SERVER_SRC || path.resolve(__dirname, '../../GameServer/src'));
const PORT_SRC = path.resolve(__dirname, '../assets/scripts/core');
const PORT_MODULES = ['ludo-types', 'ludo-rules', 'ludo-game', 'bot-brain'];

const GAMES = 6000;
const BASE_SEED = 20261230;
const TURN_CAP = 300;
const STEP_CAP = 5000;
const FORFEIT_RATE = 0.01;
const SNAPSHOT_RATE = 1 / 150;
const SAMPLE_RATE = 0.05;
const SCORE_TOLERANCE = 1e-9;
const PHASE_ROLL = 0;
const PHASE_MOVE = 1;

const CONFIGS = [
  { name: 'Classic-2', variant: 0, count: 2 },
  { name: 'Classic-3', variant: 0, count: 3 },
  { name: 'Classic-4', variant: 0, count: 4 },
  { name: 'Quick-2', variant: 1, count: 2 },
  { name: 'Quick-3', variant: 1, count: 3 },
  { name: 'Quick-4', variant: 1, count: 4 },
  { name: 'Team-4', variant: 2, count: 4 },
];

function transpilePort() {
  const ts = require(TS_LIB);
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-parity-'));
  process.on('exit', () => fs.rmSync(outDir, { recursive: true, force: true }));
  for (const name of PORT_MODULES) {
    const source = fs.readFileSync(path.join(PORT_SRC, name + '.ts'), 'utf8');
    const result = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
      fileName: name + '.ts',
      reportDiagnostics: true,
    });
    if (result.diagnostics && result.diagnostics.length) {
      const msg = result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ');
      throw new Error(`Transpile failed for ${name}.ts: ${msg}`);
    }
    fs.writeFileSync(path.join(outDir, name + '.js'), result.outputText);
  }
  return outDir;
}

const portDir = transpilePort();
const P = {
  types: require(path.join(portDir, 'ludo-types.js')),
  rules: require(path.join(portDir, 'ludo-rules.js')),
  Game: require(path.join(portDir, 'ludo-game.js')).LudoGame,
  bot: require(path.join(portDir, 'bot-brain.js')),
};
const S = require(path.join(SERVER_SRC, 'ludoEngine.js'));
const SB = require(path.join(SERVER_SRC, 'botBrain.js'));

const ctx = { variant: '-', seed: 0, game: 0, step: 0 };

function fail(field, serverValue, portValue) {
  console.error(`MISMATCH variant=${ctx.variant} seed=${ctx.seed} game=${ctx.game} step=${ctx.step} field=${field}`);
  console.error(`  server engine: ${JSON.stringify(serverValue)}`);
  console.error(`  ts port:       ${JSON.stringify(portValue)}`);
  process.exit(1);
}

function same(field, a, b) {
  if (JSON.stringify(a) !== JSON.stringify(b)) fail(field, a, b);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkConstants() {
  ctx.variant = 'constants';
  const r = P.rules;
  const t = P.types;
  same('PAWNS', S.PAWNS, r.PAWNS);
  same('TRACK', S.TRACK, r.TRACK_LENGTH);
  same('YARD', S.YARD, r.YARD);
  same('LAST_TRACK_STEP', S.LAST_TRACK_STEP, r.LAST_TRACK_STEP);
  same('HOME_LANE_FIRST', S.HOME_LANE_FIRST, r.HOME_LANE_FIRST);
  same('FINISH', S.FINISH, r.FINISH);
  same('Variant.Classic', S.Variant.Classic, t.GameVariant.Classic);
  same('Variant.Quick', S.Variant.Quick, t.GameVariant.Quick);
  same('Variant.Team', S.Variant.Team, t.GameVariant.Team);
  same('Phase.Roll', S.Phase.Roll, t.TurnPhase.Roll);
  same('Phase.Move', S.Phase.Move, t.TurnPhase.Move);
  same('Phase.Over', S.Phase.Over, t.TurnPhase.Over);
  same('Level.Easy', SB.Level.Easy, t.BotLevel.Easy);
  same('Level.Medium', SB.Level.Medium, t.BotLevel.Medium);
  same('Level.Hard', SB.Level.Hard, t.BotLevel.Hard);
  for (const v of [0, 1, 2]) {
    same(`pawnsToWin(${v})`, v === 1 ? 2 : 4, t.pawnsToWin(v));
  }
}

function checkGeometry() {
  ctx.variant = 'geometry';
  let checks = 0;
  for (let c = 0; c < 4; c++) {
    for (let step = -1; step <= 56; step++) {
      same(`trackIndex(color=${c}, step=${step})`, S.trackIndex(c, step), P.rules.trackIndex(c, step));
      checks++;
    }
    same(`partner(${c})`, S.partner(c), P.rules.partner(c));
    checks++;
  }
  for (let track = -1; track <= 60; track++) {
    same(`isSafe(track=${track})`, S.isSafe(track), P.rules.isSafeTrackIndex(track));
    checks++;
  }
  for (const v of [0, 1, 2]) {
    for (const n of [2, 3, 4]) {
      same(`seatsFor(${n}, ${v})`, S.seatsFor(n, v), P.types.seatsFor(n, v));
      checks++;
    }
  }
  return checks;
}

function compareState(s, p) {
  same('current', s.current, p.current);
  same('phase', s.phase, p.phase);
  same('lastRoll', s.lastRoll, p.lastRoll);
  same('sixStreak', s.sixStreak, p.sixStreak);
  same('turnNumber', s.turnNumber, p.turnNumber);
  for (let c = 0; c < 4; c++) {
    for (let k = 0; k < 4; k++) same(`steps[${c}][${k}]`, s.steps[c][k], p.getStep(c, k));
  }
  same('finished', s.finished, p.finished);
  for (let c = 0; c < 4; c++) same(`left[${c}]`, s.left[c], p.hasLeft(c));
  same('ranking', s.ranking, p.ranking);
  same('currentMovable', s.currentMovable(), p.currentMovable());
  same('isOver', s.isOver, p.isOver);
  same('pawnsToWin', s.pawnsToWin, p.pawnsToWin);
}

function compareRoll(o, q) {
  same('roll.player', o.player, q.player);
  same('roll.value', o.value, q.value);
  same('roll.turnLost', o.turnLost, q.turnLost);
  same('roll.noMoves', o.noMoves, q.noMoves);
  same('roll.movable', o.movable, q.movable);
  same('roll.nextPlayer', o.nextPlayer, q.nextPlayer);
  same('roll.nextPhase', o.nextPhase, q.nextPhase);
}

function compareMove(o, q) {
  same('move.player', o.player, q.player);
  same('move.pawn', o.pawn, q.pawn);
  same('move.fromStep', o.from, q.fromStep);
  same('move.toStep', o.to, q.toStep);
  same('move.captures',
    o.captures.map((c) => [c.color, c.pawn, c.from]),
    q.captures.map((c) => [c.color, c.pawn, c.fromStep]));
  same('move.reachedHome', o.reachedHome, q.reachedHome);
  same('move.extraTurn', o.extraTurn, q.extraTurn);
  same('move.playerFinished', o.playerFinished, q.playerFinished);
  same('move.gameOver', o.gameOver, q.gameOver);
  same('move.nextPlayer', o.nextPlayer, q.nextPlayer);
}

function compareScores(s, p, sampleAll, stats) {
  const combos = [];
  if (sampleAll) {
    for (let c = 0; c < 4; c++) {
      for (let pawn = 0; pawn < 4; pawn++) {
        for (let roll = 1; roll <= 6; roll++) combos.push([c, pawn, roll]);
      }
    }
  } else if (s.phase === PHASE_MOVE) {
    for (const pawn of s.currentMovable()) combos.push([s.current, pawn, s.lastRoll]);
  }
  for (const [c, pawn, roll] of combos) {
    const a = SB.score(s, c, pawn, roll);
    const b = P.bot.scoreMove(p, c, pawn, roll);
    stats.scores++;
    if (!(Math.abs(a - b) <= SCORE_TOLERANCE)) fail(`score(color=${c}, pawn=${pawn}, roll=${roll})`, a, b);
  }
}

function compareChoice(s, p, seedValue, stats) {
  for (const level of [0, 1, 2]) {
    const a = SB.chooseMove(s, level, mulberry32(seedValue));
    const b = P.bot.chooseMove(p, level, mulberry32(seedValue));
    stats.choices++;
    same(`chooseMove(level=${level})`, a, b);
  }
}

function playGame(cfg, gi, stats) {
  const seed = (BASE_SEED + gi * 7919) >>> 0;
  const rng = mulberry32(seed);
  const sampler = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  ctx.variant = cfg.name;
  ctx.seed = seed;
  ctx.game = gi;
  ctx.step = 0;

  const seats = S.seatsFor(cfg.count, cfg.variant);
  same('seatsFor', seats, P.types.seatsFor(cfg.count, cfg.variant));
  const forfeits = gi % 3 === 0;

  let s = new S.LudoGame(cfg.variant, seats);
  let p = new P.Game({ variant: cfg.variant, seats: seats.slice() });
  stats.games++;
  compareState(s, p);

  let step = 0;
  let capped = false;
  while (!s.isOver) {
    if (step >= STEP_CAP || s.turnNumber >= TURN_CAP) {
      s.endEarly();
      p.endEarly();
      ctx.step = ++step;
      stats.endEarly++;
      capped = true;
      compareState(s, p);
      stats.stepsCompared++;
      break;
    }
    ctx.step = ++step;

    if (rng() < SNAPSHOT_RATE) {
      const snap = s.snapshot();
      const restored = new P.Game({ variant: cfg.variant, seats: seats.slice() });
      restored.restore(snap.steps, snap.current, snap.phase, snap.lastRoll, snap.sixStreak, snap.finished, snap.left);
      if (restored.turnNumber !== s.turnNumber) stats.restoreTurnNumberGap++;
      // The snapshot carries no turnNumber, so the test copies it across.
      restored.turnNumber = s.turnNumber;
      p = restored;
      stats.restores++;
      compareState(s, p);
      stats.stepsCompared++;
    }

    compareScores(s, p, sampler() < SAMPLE_RATE, stats);
    if (s.phase === PHASE_MOVE && sampler() < SAMPLE_RATE) compareChoice(s, p, (sampler() * 4294967296) >>> 0, stats);

    if (forfeits && rng() < FORFEIT_RATE) {
      const c = seats[Math.floor(rng() * seats.length)];
      s.forfeit(c);
      p.forfeit(c);
      stats.forfeits++;
    } else if (s.phase === PHASE_ROLL) {
      const value = 1 + Math.floor(rng() * 6);
      compareRoll(s.roll(value), p.roll(value));
      stats.rolls++;
    } else {
      const movable = s.currentMovable();
      if (movable.length === 0) throw new Error('Move phase with no movable pawn (harness error).');
      const pawn = movable[Math.floor(rng() * movable.length)];
      compareMove(s.move(pawn), p.move(pawn));
      stats.moves++;
    }
    compareState(s, p);
    stats.stepsCompared++;
  }
  if (!capped) stats.completed++;
}

function main() {
  checkConstants();
  const geometryChecks = checkGeometry();
  const stats = {
    games: 0, completed: 0, endEarly: 0, stepsCompared: 0, rolls: 0, moves: 0, forfeits: 0,
    restores: 0, restoreTurnNumberGap: 0, scores: 0, choices: 0,
  };
  for (let gi = 0; gi < GAMES; gi++) {
    playGame(CONFIGS[gi % CONFIGS.length], gi, stats);
  }
  console.log(
    `parity ok: ${stats.games} games (${stats.completed} completed, ${stats.endEarly} ended by cap), ` +
    `${stats.stepsCompared} steps compared (${stats.rolls} rolls, ${stats.moves} moves, ${stats.forfeits} forfeits), ` +
    `${stats.restores} snapshot/restore round trips, ${stats.scores} bot score comparisons, ` +
    `${stats.choices} chooseMove comparisons, ${geometryChecks} geometry checks.`
  );
  console.log(
    `note: restore() does not take turnNumber; ${stats.restoreTurnNumberGap} of ${stats.restores} restored games ` +
    `started with turnNumber 0 and were corrected by the test.`
  );
}

main();
