'use strict';

const fs = require('fs');
const path = require('path');

// Wallet, stats and leaderboard, keyed by player id and saved to a JSON file so
// rankings survive a restart. The coin balance is a development stand-in for the
// host app's real wallet service: production should debit entry fees and credit
// prizes there, not here. See docs/INTEGRATION.md.

const STARTING_COINS = 5000;
const STARTING_GEMS = 50;
const DAY_MS = 86400000;
const KEEP_DAYS = 8;           // enough for the running week
const SAVE_DELAY_MS = 500;
const PERIODS = ['daily', 'weekly', 'all'];
const SCOPES = ['global', 'friends', 'country'];

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

/** First day (UTC) counted by a period; weeks start on Monday like the weekly event. */
function periodStart(period, now) {
  if (period === 'daily') return dayKey(now);
  const sinceMonday = (new Date(now).getUTCDay() + 6) % 7;
  return dayKey(now - sinceMonday * DAY_MS);
}

class Wallet {
  /** @param file JSON file to keep players in; empty keeps them in memory only. */
  constructor(file = '', clock = Date.now) {
    this.players = new Map();
    this.file = file;
    this.clock = clock;
    this.saveTimer = null;
    if (file) this.load();
  }

  load() {
    let text;
    try { text = fs.readFileSync(this.file, 'utf8'); } catch (err) {
      if (err.code === 'ENOENT') return;
      throw err;
    }
    // A damaged file stops the start-up rather than being overwritten with nothing.
    for (const p of JSON.parse(text).players) this.players.set(p.id, p);
  }

  changed() {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      try { this.save(); } catch (err) { console.error(`Could not save ${this.file}: ${err.message}`); }
    }, SAVE_DELAY_MS);
  }

  /** Writes to a temporary file first, so a crash never leaves half a file. */
  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.file) return;
    // Guests who never finished a game or made a friend are not worth keeping.
    const social = (p) => (p.friends || []).length > 0 || (p.requests || []).length > 0;
    const players = [...this.players.values()].filter((p) => p.games > 0 || p.id.startsWith('u_') || social(p));
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify({ players }));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  get(id) {
    let p = this.players.get(id);
    if (!p) {
      p = { id, coins: STARTING_COINS, gems: STARTING_GEMS, games: 0, wins: 0, name: 'Player', avatar: 1, level: 1, country: '', days: {} };
      this.players.set(id, p);
    }
    return p;
  }

  /** What other players see. The country (two letters) comes from the host app and may be empty. */
  describe(id, name, avatar, level = 1, country = '') {
    const p = this.get(id);
    p.name = name;
    p.avatar = avatar;
    p.level = level;
    if (country) p.country = country;
    this.changed();
    return p;
  }

  /** Dev only: a client without a backend reports its local balance on connect. */
  seed(id, coins) {
    const p = this.get(id);
    if (Number.isFinite(coins) && coins >= 0) p.coins = Math.floor(coins);
    return p;
  }

  adjust(id, delta) {
    const p = this.get(id);
    p.coins = Math.max(0, p.coins + Math.round(delta));
    this.changed();
    return p.coins;
  }

  recordGame(id, won) {
    const p = this.get(id);
    const now = this.clock();
    p.games++;
    if (won) {
      p.wins++;
      const today = dayKey(now);
      p.days[today] = (p.days[today] || 0) + 1;
    }
    const oldest = dayKey(now - KEEP_DAYS * DAY_MS);
    for (const day of Object.keys(p.days)) if (day < oldest) delete p.days[day];
    this.changed();
  }

  winsIn(p, period) {
    if (period === 'all') return p.wins;
    const from = periodStart(period, this.clock());
    return Object.keys(p.days).reduce((sum, day) => (day >= from ? sum + p.days[day] : sum), 0);
  }

  winRate(id) {
    const p = this.players.get(id);
    return p && p.games > 0 ? Math.round((100 * p.wins) / p.games) : 0;
  }

  /** Who counts in a scope: everybody, the viewer with their friends, or the viewer's country. */
  inScope(scope, viewerId) {
    const viewer = this.players.get(viewerId);
    if (scope === 'friends') {
      const ids = new Set([viewerId, ...((viewer && viewer.friends) || [])]);
      return (p) => ids.has(p.id);
    }
    if (scope === 'country') return (p) => !!(viewer && viewer.country) && p.country === viewer.country;
    return () => true;
  }

  /** Players with at least one win in the period, best first, plus the viewer's own place. */
  leaderboard(period = 'all', viewerId = '', limit = 50, scope = 'global') {
    const ranked = [...this.players.values()]
      .filter(this.inScope(scope, viewerId))
      .map((p) => ({ p, wins: this.winsIn(p, period) }))
      .filter((r) => r.wins > 0)
      .sort((a, b) => b.wins - a.wins || a.p.games - b.p.games || (a.p.id < b.p.id ? -1 : 1))
      // Ids identify a guest to the server, so they are never sent out.
      .map(({ p, wins }, i) => ({ rank: i + 1, name: p.name, avatar: p.avatar, wins, coins: p.coins, you: p.id === viewerId }));
    return { period, scope, entries: ranked.slice(0, limit), me: ranked.find((r) => r.you) || null };
  }
}

module.exports = { Wallet, STARTING_COINS, PERIODS, SCOPES };
