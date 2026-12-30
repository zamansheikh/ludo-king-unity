import { BotLevel, PlayerColor } from './ludo-types';
import { FINISH, HOME_LANE_FIRST, LAST_TRACK_STEP, PAWNS, TRACK_LENGTH, YARD, isSafeTrackIndex, trackIndex } from './ludo-rules';
import { LudoGame } from './ludo-game';

/**
 * Chooses a pawn for a computer player. Hard plays the best scored move,
 * Medium adds noise, Easy is mostly random.
 */
export function chooseMove(game: LudoGame, level: BotLevel, random: () => number = Math.random): number {
    const movable = game.currentMovable();
    if (movable.length === 0) return -1;
    if (movable.length === 1) return movable[0];
    if (level === BotLevel.Easy && random() < 0.6) return movable[Math.floor(random() * movable.length)];

    let best = movable[0];
    let bestScore = -Infinity;
    for (const pawn of movable) {
        let s = scoreMove(game, game.current, pawn, game.lastRoll);
        if (level === BotLevel.Medium) s += random() * 30;
        if (level === BotLevel.Easy) s += random() * 60;
        if (s > bestScore) {
            bestScore = s;
            best = pawn;
        }
    }
    return best;
}

export function scoreMove(game: LudoGame, color: PlayerColor, pawn: number, roll: number): number {
    const from = game.getStep(color, pawn);
    const to = game.targetStep(color, pawn, roll);
    let score = to * 0.4;
    if (from === YARD) score += 55;
    if (to === FINISH) score += 75;
    else if (to >= HOME_LANE_FIRST) score += 38;

    const toTrack = trackIndex(color, to);
    if (toTrack >= 0) {
        if (isSafeTrackIndex(toTrack)) {
            score += 22;
        } else {
            const victims = countVictims(game, color, toTrack);
            score += victims.count * 95 + victims.progress * 0.5;
            if (victims.count === 0) score -= threatAt(game, color, toTrack) * (18 + to * 0.6);
        }
    }
    const fromTrack = trackIndex(color, from);
    if (fromTrack >= 0 && !isSafeTrackIndex(fromTrack)) score += threatAt(game, color, fromTrack) * (14 + from * 0.5);
    return score;
}

function countVictims(game: LudoGame, color: PlayerColor, track: number): { count: number; progress: number } {
    let count = 0;
    let progress = 0;
    for (const other of game.seats) {
        if (game.areTeammates(color, other) || game.hasLeft(other)) continue;
        for (let p = 0; p < PAWNS; p++) {
            const s = game.getStep(other, p);
            if (trackIndex(other, s) !== track) continue;
            count++;
            progress += s;
        }
    }
    return { count, progress };
}

/** How many enemy pawns could land on `track` with one roll. */
function threatAt(game: LudoGame, color: PlayerColor, track: number): number {
    let threats = 0;
    for (const other of game.seats) {
        if (game.areTeammates(color, other) || game.hasLeft(other) || game.hasFinished(other)) continue;
        for (let p = 0; p < PAWNS; p++) {
            const s = game.getStep(other, p);
            const t = trackIndex(other, s);
            if (t < 0) continue;
            const d = (track - t + TRACK_LENGTH) % TRACK_LENGTH;
            if (d >= 1 && d <= 6 && s + d <= LAST_TRACK_STEP) threats++;
        }
    }
    return threats;
}
