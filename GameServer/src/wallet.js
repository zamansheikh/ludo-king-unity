'use strict';

// In-memory wallet and stats, keyed by player id. A development stand-in for
// the host app's real wallet service: production should debit entry fees and
// credit prizes there, not here. See docs/INTEGRATION.md.

const STARTING_COINS = 5000;
const STARTING_GEMS = 50;

class Wallet {
  constructor() { this.players = new Map(); }

  get(id) {
    let p = this.players.get(id);
    if (!p) {
      p = { id, coins: STARTING_COINS, gems: STARTING_GEMS, games: 0, wins: 0, name: 'Player' };
      this.players.set(id, p);
    }
    return p;
  }

  /** Dev only: a client without a backend reports its local balance on connect. */
  seed(id, coins, name) {
    const p = this.get(id);
    if (Number.isFinite(coins) && coins >= 0) p.coins = Math.floor(coins);
    if (name) p.name = String(name).slice(0, 18);
    return p;
  }

  adjust(id, delta) {
    const p = this.get(id);
    p.coins = Math.max(0, p.coins + Math.round(delta));
    return p.coins;
  }

  recordGame(id, won) {
    const p = this.get(id);
    p.games++;
    if (won) p.wins++;
  }

  leaderboard(limit = 50) {
    return [...this.players.values()]
      .sort((a, b) => b.wins - a.wins || b.coins - a.coins)
      .slice(0, limit)
      .map((p, i) => ({ rank: i + 1, name: p.name, wins: p.wins, coins: p.coins }));
  }
}

module.exports = { Wallet, STARTING_COINS };
