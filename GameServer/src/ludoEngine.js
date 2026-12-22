'use strict';

// Port of Assets/_Project/Scripts/Core/LudoGame.cs. The Unity client replays
// the server's rolls and moves through its own copy of the rules, so the two
// files must agree exactly. Colours: 0 Red, 1 Green, 2 Yellow, 3 Blue.

const PAWNS = 4;
const TRACK = 52;
const YARD = -1;
const LAST_TRACK_STEP = 50;
const HOME_LANE_FIRST = 51;
const FINISH = 56;
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const Variant = Object.freeze({ Classic: 0, Quick: 1, Team: 2 });
const Phase = Object.freeze({ Roll: 0, Move: 1, Over: 2 });

const startIndex = (color) => color * 13;
const trackIndex = (color, step) =>
  step < 0 || step > LAST_TRACK_STEP ? -1 : (startIndex(color) + step) % TRACK;
const isSafe = (t) => t < 0 || SAFE.has(t);
const partner = (c) => (c + 2) % 4;

function seatsFor(count, variant) {
  if (variant === Variant.Team) count = 4;
  if (count === 2) return [0, 2];
  if (count === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

class LudoGame {
  constructor(variant, seats) {
    this.variant = variant;
    this.seats = [...new Set(seats)].sort((a, b) => a - b);
    if (this.seats.length < 2) throw new Error('Need at least two seats.');
    if (variant === Variant.Team && this.seats.length !== 4) throw new Error('Team needs four seats.');
    const start = variant === Variant.Quick ? 0 : YARD;
    this.steps = [0, 1, 2, 3].map(() => [start, start, start, start]);
    this.active = [false, false, false, false];
    this.left = [false, false, false, false];
    this.leftOrder = [];   // colours in the order they quit
    for (const s of this.seats) this.active[s] = true;
    this.finished = [];
    this.ranking = [];
    this.current = this.seats[0];
    this.phase = Phase.Roll;
    this.lastRoll = 0;
    this.sixStreak = 0;
    this.turnNumber = 0;
  }

  get pawnsToWin() { return this.variant === Variant.Quick ? 2 : PAWNS; }
  get isOver() { return this.phase === Phase.Over; }

  pawnsHome(c) { return this.steps[c].filter((s) => s === FINISH).length; }
  progress(c) { return this.steps[c].reduce((a, s) => a + Math.max(0, s + 1), 0); }
  areTeammates(a, b) { return a === b || (this.variant === Variant.Team && partner(a) === b); }

  canMove(c, pawn, roll) {
    const s = this.steps[c][pawn];
    if (s === FINISH) return false;
    if (s === YARD) return roll === 6;
    return s + roll <= FINISH;
  }

  targetStep(c, pawn, roll) {
    const s = this.steps[c][pawn];
    return s === YARD ? 0 : s + roll;
  }

  movablePawns(c, roll) {
    const list = [];
    for (let p = 0; p < PAWNS; p++) if (this.canMove(c, p, roll)) list.push(p);
    return list;
  }

  currentMovable() {
    return this.phase === Phase.Move ? this.movablePawns(this.current, this.lastRoll) : [];
  }

  roll(value) {
    if (this.phase !== Phase.Roll) throw new Error('Cannot roll now.');
    const out = { player: this.current, value, turnLost: false, noMoves: false, movable: [] };
    this.lastRoll = value;
    this.sixStreak = value === 6 ? this.sixStreak + 1 : 0;
    if (this.sixStreak >= 3) {
      out.turnLost = true;
      this._advance();
    } else {
      out.movable = this.movablePawns(this.current, value);
      if (out.movable.length === 0) {
        out.noMoves = true;
        if (value === 6) this.phase = Phase.Roll;
        else this._advance();
      } else {
        this.phase = Phase.Move;
      }
    }
    out.nextPlayer = this.current;
    out.nextPhase = this.phase;
    return out;
  }

  move(pawn) {
    if (this.phase !== Phase.Move) throw new Error('Cannot move now.');
    const c = this.current;
    if (!(pawn >= 0 && pawn < PAWNS) || !this.canMove(c, pawn, this.lastRoll)) throw new Error('Illegal move.');
    const from = this.steps[c][pawn];
    const to = this.targetStep(c, pawn, this.lastRoll);
    this.steps[c][pawn] = to;
    const out = { player: c, pawn, from, to, captures: [], reachedHome: false, extraTurn: false, playerFinished: false, gameOver: false };

    const t = trackIndex(c, to);
    if (t >= 0 && !isSafe(t)) {
      for (const o of this.seats) {
        if (this.areTeammates(c, o) || this.left[o]) continue;
        for (let p = 0; p < PAWNS; p++) {
          const s = this.steps[o][p];
          if (trackIndex(o, s) !== t) continue;
          out.captures.push({ color: o, pawn: p, from: s });
          this.steps[o][p] = YARD;
        }
      }
    }

    out.reachedHome = to === FINISH;
    out.extraTurn = this.lastRoll === 6 || out.captures.length > 0 || out.reachedHome;
    if (out.reachedHome && this.pawnsHome(c) >= this.pawnsToWin && !this.finished.includes(c)) {
      this.finished.push(c);
      out.playerFinished = true;
    }

    if (this._checkOver()) {
      out.gameOver = true;
      out.extraTurn = false;
    } else if (out.playerFinished || !out.extraTurn) {
      out.extraTurn = false;
      this._advance();
    } else {
      this.phase = Phase.Roll;
    }
    out.nextPlayer = this.current;
    return out;
  }

  forfeit(c) {
    if (!this.active[c] || this.left[c] || this.isOver) return;
    if (this.finished.includes(c)) return;   // already placed: leaving changes nothing
    this.left[c] = true;
    this.leftOrder.push(c);
    for (let p = 0; p < PAWNS; p++) this.steps[c][p] = YARD;
    if (this._checkOver()) return;
    if (this.current === c) this._advance();
  }

  endEarly() { if (!this.isOver) this._finishRanking(); }

  _stillPlaying(c) { return !this.left[c] && !this.finished.includes(c); }
  _teamDone(c) { return this.finished.includes(c) && this.finished.includes(partner(c)); }
  _teamsStanding() {
    const red = !(this.left[0] && this.left[2]);
    const green = !(this.left[1] && this.left[3]);
    return (red ? 1 : 0) + (green ? 1 : 0);
  }

  _checkOver() {
    if (this.isOver) return true;
    const playing = this.seats.filter((c) => this._stillPlaying(c));
    let over;
    if (this.variant === Variant.Quick) over = this.finished.length >= 1 || playing.length <= 1;
    else if (this.variant === Variant.Team) over = this.seats.some((c) => this._teamDone(c)) || this._teamsStanding() <= 1;
    else over = playing.length <= 1;
    if (over) this._finishRanking();
    return over;
  }

  _teamScore(c) {
    const p = partner(c);
    const standing = (this.left[c] ? 0 : 1) + (this.left[p] ? 0 : 1);
    return standing * 10000 + this.progress(c) + this.progress(p);
  }

  _finishRanking() {
    this.ranking = [];
    if (this.variant === Variant.Team) {
      let winner = this.seats.find((c) => this._teamDone(c));
      if (winner === undefined) winner = this._teamScore(0) >= this._teamScore(1) ? 0 : 1;
      const loser = (winner + 1) % 4;
      this.ranking.push(winner, partner(winner), loser, partner(loser));
    } else {
      this.ranking.push(...this.finished);
      const rest = this.seats
        .filter((c) => !this.finished.includes(c) && !this.left[c])
        .sort((a, b) => this.progress(b) - this.progress(a) || a - b);
      this.ranking.push(...rest, ...[...this.leftOrder].reverse());   // first to quit is last
    }
    this.phase = Phase.Over;
  }

  _advance() {
    this.sixStreak = 0;
    this.turnNumber++;
    const idx = Math.max(0, this.seats.indexOf(this.current));
    for (let i = 1; i <= this.seats.length; i++) {
      const next = this.seats[(idx + i) % this.seats.length];
      if (this._stillPlaying(next)) {
        this.current = next;
        this.phase = Phase.Roll;
        return;
      }
    }
    this._finishRanking();
  }

  snapshot() {
    return {
      steps: this.steps.flat(),
      current: this.current,
      phase: this.phase,
      lastRoll: this.lastRoll,
      sixStreak: this.sixStreak,
      finished: [...this.finished],
      left: [...this.leftOrder],
    };
  }
}

module.exports = {
  LudoGame, Variant, Phase, PAWNS, TRACK, YARD, LAST_TRACK_STEP, HOME_LANE_FIRST, FINISH,
  trackIndex, isSafe, partner, seatsFor,
};
