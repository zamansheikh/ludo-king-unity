'use strict';

const { LudoGame, Variant, Phase, partner, seatsFor } = require('./ludoEngine');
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
// How long a match with nobody playing (everyone away or idle) keeps running.
const ABANDON_MS = Number(process.env.ABANDON_MS || 60000);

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
  constructor({ variant, players, fee, members, wallet, onEnd, room = false, botLevel = bot.Level.Medium }) {
    this.id = `m${nextMatchId++}`;
    this.variant = variant;
    this.fee = fee;
    this.room = room;
    this.wallet = wallet;
    this.onEnd = onEnd;
    this.botLevel = botLevel;
    const colors = seatsFor(players, variant);
    this.game = new LudoGame(variant, colors);
    const taken = members.map((m) => m.name);
    this.seats = colors.map((color, i) => {
      const m = members[i];
      if (m) {
        return { color, id: m.id, name: m.name, avatar: m.avatar, frame: m.frame, level: m.level || 1, winRate: m.winRate || 0, client: m.client, human: true, bot: false, missed: 0, connected: true };
      }
      const n = names.pick(taken);
      taken.push(n.name);
      return { color, id: `bot-${this.id}-${color}`, name: n.name, avatar: n.avatar, frame: n.frame, level: 0, winRate: 0, client: null, human: false, bot: true, missed: 0, connected: false };
    });
    this.pot = fee * this.seats.length;
    this.prize = Math.round(prizeTable(variant, this.seats.length)[0] * fee);
    this.abandonTimer = null;
    this.timer = null;
    this.deadline = 0;
    this.missedTurn = -1;   // the last turn counted as missed
    this.ended = false;
    for (const s of this.seats) if (s.client) s.client.match = this;
  }

  seatOf(client) { return this.seats.find((s) => s.client === client); }
  seatByColor(color) { return this.seats.find((s) => s.color === color); }

  publicSeats() {
    return this.seats.map((s) => ({ color: s.color, id: s.id, name: s.name, avatar: s.avatar, frame: s.frame, level: s.level, winRate: s.winRate, bot: !s.human }));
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

  sendStart(seat, resumed = false) {
    seat.client.send({
      t: 'matchStart',
      matchId: this.id,
      variant: this.variant,
      fee: this.fee,
      pot: this.pot,
      prize: this.prize,
      room: this.room,
      resumed,
      seats: this.publicSeats(),
      you: seat.color,
      turnSeconds: TURN_SECONDS,
      coins: this.wallet.get(seat.id).coins,
      state: this.game.snapshot(),
    });
  }

  /** A player came back on a fresh socket. */
  reattach(seat, client) {
    if (seat.client && seat.client !== client) seat.client.match = null;
    seat.client = client;
    seat.connected = true;
    client.match = this;
    seat.bot = false;
    seat.missed = 0;
    this.watchAbandoned();
    this.sendStart(seat, true);
    for (const s of this.seats) {
      if (s.human && s !== seat && (s.bot || !s.connected)) client.send({ t: 'seat', color: s.color, bot: s.bot, connected: s.connected });
    }
    this.broadcast({ t: 'seat', color: seat.color, bot: seat.bot, connected: true });
    // During an animation the next turn message is already on its way.
    if (this.busy) return;
    if (this.game.current === seat.color && this.deadline <= Date.now()) this.beginTurn();
    else this.sendTurn();
  }

  /** A player whose seat went to a bot after missed turns wants it back. */
  takeBack(seat) {
    if (this.ended || !seat.human || !seat.bot) return;
    seat.bot = false;
    seat.missed = 0;
    this.watchAbandoned();
    this.broadcast({ t: 'seat', color: seat.color, bot: false, connected: true });
    if (!this.busy && this.game.current === seat.color) this.beginTurn();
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
      this.deadline = 0;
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
    // Not rolling and then not picking a pawn is still one missed turn.
    if (timedOut && !seat.bot && this.missedTurn !== this.game.turnNumber) {
      this.missedTurn = this.game.turnNumber;
      seat.missed++;
      this.broadcast({ t: 'missed', color: seat.color, missed: seat.missed });
      if (seat.missed >= MAX_MISSED_TURNS) {
        seat.bot = true;
        this.broadcast({ t: 'seat', color: seat.color, bot: true, connected: seat.connected });
        this.watchAbandoned();
      }
    }
    if (this.game.phase === Phase.Roll) this.doRoll(seat);
    else if (this.game.phase === Phase.Move) this.doMove(seat, bot.chooseMove(this.game, this.botLevel));
  }

  handle(client, msg) {
    const seat = this.seatOf(client);
    if (!seat || this.ended) return;
    if (seat.bot && (msg.t === 'roll' || msg.t === 'move')) this.takeBack(seat);
    switch (msg.t) {
      case 'back':
        this.takeBack(seat);
        break;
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
      if (this.game.isOver || !this.anyoneCanPlay()) this.finish();
      else this.scheduleTurn(0);
    }, delay);
  }

  /** People still in the game, including those away or idle who may come back. */
  playersIn() {
    return this.seats.filter((s) => s.human && !s.quit && !this.game.finished.includes(s.color));
  }

  anyoneCanPlay() { return this.playersIn().length > 0; }

  /** Bots cover for absent players; end the match if nobody returns in time. */
  watchAbandoned() {
    const active = this.playersIn().some((s) => s.connected && !s.bot);
    if (active || this.ended) {
      clearTimeout(this.abandonTimer);
      this.abandonTimer = null;
    } else if (!this.abandonTimer) {
      this.abandonTimer = setTimeout(() => this.finish(), ABANDON_MS);
    }
  }

  leave(seat) {
    if (this.ended) return;
    seat.connected = false;
    seat.gone = true;
    seat.quit = !this.game.finished.includes(seat.color);   // leaving after being placed costs nothing
    if (seat.client) seat.client.match = null;
    seat.client = null;
    const mate = this.variant === Variant.Team ? this.seatByColor(partner(seat.color)) : null;
    if (mate && seat.quit && mate.human && !mate.quit) {
      // A bot plays on for the partner, who could not win with half a team.
      seat.bot = true;
      this.broadcast({ t: 'seat', color: seat.color, bot: true, connected: false });
    } else {
      // Nobody is left on a team once its last player quits, so the other team wins.
      const out = mate && seat.quit ? [seat, mate] : [seat];
      for (const s of out) {
        this.game.forfeit(s.color);
        this.broadcast({ t: 'left', color: s.color });
      }
      if (out.length > 1) return this.finish();
    }
    if (this.game.isOver || !this.anyoneCanPlay()) this.finish();
    else {
      this.watchAbandoned();
      if (!this.busy) this.scheduleTurn(300);
    }
  }

  disconnected(client) {
    const seat = this.seatOf(client);
    if (!seat || this.ended) return;
    seat.connected = false;
    seat.client = null;
    this.broadcast({ t: 'seat', color: seat.color, bot: seat.bot, connected: false });
    this.watchAbandoned();
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    this.clearTimer();
    this.watchAbandoned();
    if (!this.game.isOver) this.game.endEarly();
    const table = prizeTable(this.variant, this.seats.length);
    const rewards = this.game.ranking.map((color, place) => {
      const seat = this.seatByColor(color);
      const quit = !!(seat && seat.quit);   // quitting gives up the prize
      const coins = quit ? 0 : Math.round((table[place] || 0) * this.fee);
      if (coins > 0 && seat && !seat.id.startsWith('bot-')) this.wallet.adjust(seat.id, coins);
      if (seat && !seat.id.startsWith('bot-')) {
        this.wallet.recordGame(seat.id, !quit && (place === 0 || (this.variant === Variant.Team && place < 2)));
      }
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
