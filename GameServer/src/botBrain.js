'use strict';

// Port of Assets/_Project/Scripts/Core/BotBrain.cs. Plays for empty seats and
// for players who time out or disconnect.

const { PAWNS, TRACK, YARD, LAST_TRACK_STEP, HOME_LANE_FIRST, FINISH, trackIndex, isSafe } = require('./ludoEngine');

const Level = Object.freeze({ Easy: 0, Medium: 1, Hard: 2 });

function threatAt(game, color, track) {
  let threats = 0;
  for (const o of game.seats) {
    if (game.areTeammates(color, o) || game.left[o] || game.finished.includes(o)) continue;
    for (let p = 0; p < PAWNS; p++) {
      const s = game.steps[o][p];
      const t = trackIndex(o, s);
      if (t < 0) continue;
      const d = (track - t + TRACK) % TRACK;
      if (d >= 1 && d <= 6 && s + d <= LAST_TRACK_STEP) threats++;
    }
  }
  return threats;
}

function victims(game, color, track) {
  let count = 0;
  let progress = 0;
  for (const o of game.seats) {
    if (game.areTeammates(color, o) || game.left[o]) continue;
    for (let p = 0; p < PAWNS; p++) {
      const s = game.steps[o][p];
      if (trackIndex(o, s) !== track) continue;
      count++;
      progress += s;
    }
  }
  return { count, progress };
}

function score(game, color, pawn, roll) {
  const from = game.steps[color][pawn];
  const to = game.targetStep(color, pawn, roll);
  let s = to * 0.4;
  if (from === YARD) s += 55;
  if (to === FINISH) s += 75;
  else if (to >= HOME_LANE_FIRST) s += 38;

  const toT = trackIndex(color, to);
  if (toT >= 0) {
    if (isSafe(toT)) s += 22;
    else {
      const v = victims(game, color, toT);
      s += v.count * 95 + v.progress * 0.5;
      if (v.count === 0) s -= threatAt(game, color, toT) * (18 + to * 0.6);
    }
  }
  const fromT = trackIndex(color, from);
  if (fromT >= 0 && !isSafe(fromT)) s += threatAt(game, color, fromT) * (14 + from * 0.5);
  return s;
}

function chooseMove(game, level = Level.Medium, rng = Math.random) {
  const movable = game.currentMovable();
  if (movable.length === 0) return -1;
  if (movable.length === 1) return movable[0];
  if (level === Level.Easy && rng() < 0.6) return movable[Math.floor(rng() * movable.length)];
  let best = movable[0];
  let bestScore = -Infinity;
  for (const p of movable) {
    let sc = score(game, game.current, p, game.lastRoll);
    if (level === Level.Medium) sc += rng() * 30;
    if (level === Level.Easy) sc += rng() * 60;
    if (sc > bestScore) { bestScore = sc; best = p; }
  }
  return best;
}

module.exports = { Level, chooseMove, score, threatAt };
