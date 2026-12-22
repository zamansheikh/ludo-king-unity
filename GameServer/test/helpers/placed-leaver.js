'use strict';

// In-process run of a 3-player classic game in which one player finishes (is placed),
// then leaves at once and queues again. Sockets cannot show how many games a wallet
// counted, so this drives the real Lobby and Match with fake clients instead.
// Prints one JSON line; online.test.js asserts on it.

const realSetTimeout = global.setTimeout;
const { scaleTimers } = require('./fast-timers');
scaleTimers(Number(process.env.TIMER_SCALE || 0.1));

const { Wallet } = require('../../src/wallet');
const { Lobby } = require('../../src/lobby');

const FEE = 100;
const MAX_ATTEMPTS = 40;
const ATTEMPT_MS = 120000;

function fakeClient(id, name) {
  return {
    id, name, avatar: 1, frame: 'frame_gold', match: null, queueKey: null, roomCode: null,
    inbox: [], starts: [], you: null, gameOver: null, onMessage: null,
    sendRaw(text) {
      const msg = JSON.parse(text);
      this.inbox.push(msg);
      setImmediate(() => { if (this.onMessage) this.onMessage(msg); });
    },
    send(msg) { this.sendRaw(JSON.stringify(msg)); },
    error(code, message) { this.send({ t: 'error', code, message }); },
  };
}

function runOnce(attempt) {
  return new Promise((resolve) => {
    const wallet = new Wallet('');
    const games = new Map();
    const recordGame = wallet.recordGame.bind(wallet);
    wallet.recordGame = (id, won) => { games.set(id, (games.get(id) || 0) + 1); recordGame(id, won); };
    const lobby = new Lobby(wallet);
    const [A, B, C] = ['A', 'B', 'C'].map((l) => fakeClient(`inproc-${attempt}-${l}`, `P${l}${attempt}`));
    for (const c of [A, B, C]) wallet.describe(c.id, c.name, 1);

    const finishOrder = [];
    let leaverPlacedAt = null;
    let requeueStartedAt = 0;
    let requeueMs = null;

    const act = (client, msg) => {
      if (!client.match || client.gameOver) return;
      if (msg.t !== 'turn' || msg.color !== client.you) return;
      if (msg.phase === 0) client.match.handle(client, { t: 'roll' });
      else if (msg.phase === 1) client.match.handle(client, { t: 'move', pawn: msg.movable[0] });
    };

    const finishAt = realSetTimeout(() => resolve({ retry: true, reason: 'timed out' }), ATTEMPT_MS);

    let onRequeue = null;
    const finishResult = () => {
      const requeue = A.starts[1] || null;
      resolve({
        retry: false,
        reason: null,
        attempt,
        aId: A.id, aColor: A.you, finishOrder, ranking: B.gameOver.ranking, rewards: B.gameOver.rewards,
        gameOverSeen: { B: !!B.gameOver, C: !!C.gameOver, A: !!A.gameOver },
        games: { A: games.get(A.id) || 0, B: games.get(B.id) || 0, C: games.get(C.id) || 0 },
        coins: { A: wallet.get(A.id).coins, B: wallet.get(B.id).coins, C: wallet.get(C.id).coins },
        requeue: requeue && {
          matchId: requeue.matchId,
          firstMatchId: A.starts[0].matchId,
          seatIds: requeue.seats.map((s) => s.id),
          ms: requeueMs,
        },
      });
    };
    const onGameOver = () => {
      if (!B.gameOver || !C.gameOver) return;
      clearTimeout(finishAt);
      if (!leaverPlacedAt) resolve({ retry: true, reason: 'leaver was not placed before the game ended', attempt });
      else if (A.starts.length >= 2) finishResult();
      else {
        onRequeue = finishResult;
        realSetTimeout(() => { if (onRequeue) { onRequeue = null; resolve({ retry: false, reason: 'no matchStart after requeue', attempt }); } }, 6000);
      }
    };

    A.onMessage = (msg) => {
      if (msg.t === 'matchStart') {
        A.starts.push(msg);
        if (!A.you) A.you = msg.you;
        if (A.starts.length === 2) requeueMs = Date.now() - requeueStartedAt;
        if (A.starts.length === 2 && onRequeue) { const done = onRequeue; onRequeue = null; done(); }
      }
      if (msg.t === 'gameOver') A.gameOver = msg;
      if (msg.t === 'moved' && msg.finished && msg.color === A.you && !leaverPlacedAt && A.match) {
        leaverPlacedAt = Date.now();
        const match = A.match;
        match.handle(A, { t: 'leave' });
        requeueStartedAt = Date.now();
        lobby.queue(A, { t: 'queue', variant: 'classic', players: 2, fee: 0 });
        return;
      }
      act(A, msg);
    };

    for (const c of [B, C]) {
      c.onMessage = (msg) => {
        if (msg.t === 'matchStart') { c.starts.push(msg); c.you = msg.you; }
        if (msg.t === 'moved' && msg.finished && c === B) finishOrder.push(msg.color);
        if (msg.t === 'gameOver') { c.gameOver = msg; onGameOver(); }
        act(c, msg);
      };
    }

    for (const c of [A, B, C]) lobby.queue(c, { t: 'queue', variant: 'classic', players: 3, fee: FEE });
  });
}

async function main() {
  let result = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS && !(result && !result.retry); attempt++) {
    result = await runOnce(attempt);
    result.attemptsUsed = attempt;
  }
  console.log(JSON.stringify(result));
  process.exit(0);
}

main();
