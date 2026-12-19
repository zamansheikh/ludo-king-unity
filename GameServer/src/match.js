'use strict';

const { LudoGame, Variant, Phase, seatsFor } = require('./ludoEngine');
const bot = require('./botBrain');
const names = require('./botNames');

const TURN_SECONDS = 15;
const MAX_MISSED_TURNS = 3;
// Pauses that give every client time to play its roll / move animation
// before the next action is taken.
const ROLL_ANIM_MS = 900;
const STEP_ANIM_MS = 140;
const AFTER_MOVE_MS = 450;
const BOT_THINK_MS = 650;

// Prize multipliers of the entry fee, by finishing place.
function prizeTable(variant, players) {
  if (variant === Variant.Team) return [1.8, 1.8, 0, 0];
  if (players === 2) return [1.8, 0];
  if (players === 3) return [2.0, 0.7, 0];
  return [2.6, 0.9, 0, 0];
}

let nextMatchId = 1;

/**
 * One running game. Seats hold either a connected player or a bot. Players who
 * leave or miss too many turns are handed to a bot so the game can finish.
 */
class Match {
  constructor({ variant, players, fee, members, wallet, onEnd, botLevel = bot.Level.Medium }) {
    this.id = `m${nextMatchId++}`;
    this.variant = variant;
    this.fee = fee;
    this.wallet = wallet;
    this.onEnd = onEnd;
    this.botLevel = botLevel;
    const colors = seatsFor(players, variant);
    this.game = new LudoGame(variant, colors);
    this.seats = colors.map((color, i) => {
      const m = members[i];
      if (m) {
        return { color, id: m.id, name: m.name, avatar: m.avatar, frame: m.frame, client: m.client, bot: false, missed: 0, connected: true };
      }
      const n = names.pick();
      return { color, id: `bot-${this.id}-${color}`, name: n.name, avatar: n.avatar, frame: n.frame, client: null, bot: true, missed: 0, connected: false };
    });
    this.pot = fee * this.seats.length;
    this.timer = null;
    this.deadline = 0;
    this.ended = false;
    for (const s of this.seats) if (s.client) s.client.match = this;
  }

  seatOf(client) { return this.seats.find((s) => s.client === client); }
  seatByColor(color) { return this.seats.find((s) => s.color === color); }

  publicSeats() {
    return this.seats.map((s) => ({ color: s.color, id: s.id, name: s.name, avatar: s.avatar, frame: s.frame, bot: s.bot }));
  }

  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const s of this.seats) if (s.client && s.connected) s.client.sendRaw(text);
  }

  start() {
    for (const s of this.seats) {
      if (!s.client || s.bot) continue;
      this.wallet.adjust(s.id, -this.fee);
    }
    for (const s of this.seats) if (s.client) this.sendStart(s);
    this.scheduleTurn(1600);
  }

  sendStart(seat) {
    seat.client.send({
      t: 'matchStart',
      matchId: this.id,
      variant: this.variant,
      fee: this.fee,
      pot: this.pot,
      seats: this.publicSeats(),
      you: seat.color,
      turnSeconds: TURN_SECONDS,
      coins: this.wallet.get(seat.id).coins,
      state: this.game.snapshot(),
    });
  }

  /** A player came back on a fresh socket. */
  reattach(seat, client) {
    seat.client = client;
    seat.connected = true;
    client.match = this;
    seat.bot = false;
    seat.missed = 0;
    this.sendStart(seat);
    this.broadcast({ t: 'seat', color: seat.color, bot: seat.bot, connected: true });
    this.sendTurn();
  }

  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  scheduleTurn(delay) {
    this.clearTimer();
    this.timer = setTimeout(() => this.beginTurn(), delay);
  }

  beginTurn() {
    if (this.ended) return;
    if (this.game.isOver) return this.finish();
    const seat = this.seatByColor(this.game.current);
    this.sendTurn();
    this.clearTimer();
    if (seat.bot || !seat.connected) {
      this.timer = setTimeout(() => this.autoAct(seat, false), BOT_THINK_MS);
    } else {
      this.deadline = Date.now() + TURN_SECONDS * 1000;
      this.timer = setTimeout(() => this.autoAct(seat, true), TURN_SECONDS * 1000);
    }
  }

  sendTurn() {
    const g = this.game;
    this.broadcast({
      t: 'turn',
      color: g.current,
      phase: g.phase,
      movable: g.currentMovable(),
      seconds: TURN_SECONDS,
      remaining: Math.max(0, Math.round((this.deadline - Date.now()) / 1000)),
    });
  }

  autoAct(seat, timedOut) {
    if (this.ended || this.game.current !== seat.color) return;
    if (timedOut && !seat.bot) {
      seat.missed++;
      this.broadcast({ t: 'missed', color: seat.color, missed: seat.missed });
      if (seat.missed >= MAX_MISSED_TURNS) {
        seat.bot = true;
        this.broadcast({ t: 'seat', color: seat.color, bot: true, connected: seat.connected });
      }
    }
    if (this.game.phase === Phase.Roll) this.doRoll(seat);
    else if (this.game.phase === Phase.Move) this.doMove(seat, bot.chooseMove(this.game, this.botLevel));
  }

  handle(client, msg) {
    const seat = this.seatOf(client);
    if (!seat || this.ended) return;
    switch (msg.t) {
      case 'roll':
        if (this.game.current === seat.color && this.game.phase === Phase.Roll && !this.busy) {
          seat.missed = 0;
          this.doRoll(seat);
        }
        break;
      case 'move':
        if (this.game.current === seat.color && this.game.phase === Phase.Move) {
          seat.missed = 0;
          const pawn = Number(msg.pawn);
          if (!this.game.currentMovable().includes(pawn)) break;
          // A pick that arrives during the roll animation is kept and applied
          // when the animation ends, so a quick tap is never lost.
          if (this.busy) this.pendingMove = { color: seat.color, pawn };
          else this.doMove(seat, pawn);
        }
        break;
      case 'emote':
        this.broadcast({ t: 'emote', color: seat.color, id: String(msg.id || '').slice(0, 24) });
        break;
      case 'leave':
        this.leave(seat);
        break;
      default:
        break;
    }
  }

  doRoll(seat) {
    this.clearTimer();
    const value = 1 + Math.floor(Math.random() * 6);
    const out = this.game.roll(value);
    this.broadcast({
      t: 'rolled', color: seat.color, value, turnLost: out.turnLost, noMoves: out.noMoves, movable: out.movable,
    });
    this.busy = true;
    this.pendingMove = null;
    setTimeout(() => {
      this.busy = false;
      if (this.ended) return;
      if (this.game.phase === Phase.Move && this.game.current === seat.color) {
        if (seat.bot || !seat.connected) {
          this.timer = setTimeout(() => this.autoAct(seat, false), BOT_THINK_MS / 2);
        } else if (this.pendingMove && this.pendingMove.color === seat.color) {
          const { pawn } = this.pendingMove;
          this.pendingMove = null;
          this.doMove(seat, pawn);
        } else {
          // Human picks a pawn; the remaining turn time still applies.
          const remaining = Math.max(3000, this.deadline - Date.now());
          this.sendTurn();
          this.timer = setTimeout(() => this.autoAct(seat, true), remaining);
        }
      } else {
        this.scheduleTurn(out.turnLost || out.noMoves ? 500 : 0);
      }
    }, ROLL_ANIM_MS);
  }

  doMove(seat, pawn) {
    this.clearTimer();
    const out = this.game.move(pawn);
    this.broadcast({
      t: 'moved',
      color: seat.color,
      pawn,
      from: out.from,
      to: out.to,
      captures: out.captures,
      reachedHome: out.reachedHome,
      extraTurn: out.extraTurn,
      finished: out.playerFinished,
      gameOver: out.gameOver,
    });
    const steps = out.from < 0 ? 1 : out.to - out.from;
    const delay = steps * STEP_ANIM_MS + AFTER_MOVE_MS + (out.captures.length ? 700 : 0);
    this.busy = true;
    setTimeout(() => {
      this.busy = false;
      if (this.ended) return;
      if (this.game.isOver || this.onlyBotsLeft()) this.finish();
      else this.scheduleTurn(0);
    }, delay);
  }

  onlyBotsLeft() {
    return this.seats.every((s) => s.bot || !s.connected || this.game.finished.includes(s.color) || this.game.left[s.color]);
  }

  leave(seat) {
    if (this.ended) return;
    seat.connected = false;
    if (seat.client) seat.client.match = null;
    seat.client = null;
    this.game.forfeit(seat.color);
    this.broadcast({ t: 'left', color: seat.color });
    if (this.game.isOver || this.onlyBotsLeft()) this.finish();
    else if (!this.busy) this.scheduleTurn(300);
  }

  disconnected(client) {
    const seat = this.seatOf(client);
    if (!seat || this.ended) return;
    seat.connected = false;
    seat.client = null;
    this.broadcast({ t: 'seat', color: seat.color, bot: seat.bot, connected: false });
    if (this.onlyBotsLeft()) {
      // Nobody is watching: give the absent players up to a minute to return.
      this.clearTimer();
      this.timer = setTimeout(() => this.finish(), 60000);
    }
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    this.clearTimer();
    if (!this.game.isOver) this.game.endEarly();
    const table = prizeTable(this.variant, this.seats.length);
    const rewards = this.game.ranking.map((color, place) => {
      const seat = this.seatByColor(color);
      const coins = Math.round((table[place] || 0) * this.fee);
      if (coins > 0 && seat && !seat.id.startsWith('bot-')) this.wallet.adjust(seat.id, coins);
      if (seat && !seat.id.startsWith('bot-')) this.wallet.recordGame(seat.id, place === 0 || (this.variant === Variant.Team && place < 2));
      return { color, coins };
    });
    for (const s of this.seats) {
      if (!s.client || !s.connected) continue;
      s.client.send({ t: 'gameOver', ranking: this.game.ranking, rewards, coins: this.wallet.get(s.id).coins });
      s.client.match = null;
    }
    if (this.onEnd) this.onEnd(this);
  }
}

module.exports = { Match, TURN_SECONDS, prizeTable };
