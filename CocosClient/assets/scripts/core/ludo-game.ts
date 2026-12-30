import { Capture, GameConfig, GameVariant, MoveOutcome, PlayerColor, RollOutcome, TurnPhase, pawnsToWin } from './ludo-types';
import { FINISH, PAWNS, YARD, isSafeTrackIndex, partner, trackIndex } from './ludo-rules';

/**
 * Ludo rules state machine. Deterministic: the same config, rolls and moves
 * always reach the same state, so the online client mirrors the server by
 * replaying its events. The server's ludoEngine.js follows the same rules
 * and the two must stay in step.
 */
export class LudoGame {
    readonly variant: GameVariant;
    readonly seats: PlayerColor[];
    current: PlayerColor;
    phase = TurnPhase.Roll;
    lastRoll = 0;
    sixStreak = 0;
    turnNumber = 0;
    /** Players in the order they completed, winners first. */
    finished: PlayerColor[] = [];
    /** Final standings; filled when the game is over. */
    ranking: PlayerColor[] = [];

    private readonly steps: number[][];
    private left = [false, false, false, false];
    private leftOrder: PlayerColor[] = [];

    constructor(config: GameConfig) {
        this.variant = config.variant;
        this.seats = config.seats.filter((c, i, all) => all.indexOf(c) === i).sort((a, b) => a - b);
        if (this.seats.length < 2) throw new Error('Need at least two seats.');
        if (this.variant === GameVariant.Team && this.seats.length !== 4) throw new Error('Team mode needs four seats.');
        const start = this.variant === GameVariant.Quick ? 0 : YARD;
        this.steps = [0, 1, 2, 3].map(() => [start, start, start, start]);
        this.current = this.seats[0];
    }

    get isOver(): boolean { return this.phase === TurnPhase.Over; }
    get pawnsToWin(): number { return pawnsToWin(this.variant); }

    hasLeft(c: PlayerColor): boolean { return this.left[c]; }
    hasFinished(c: PlayerColor): boolean { return this.finished.indexOf(c) >= 0; }
    getStep(c: PlayerColor, pawn: number): number { return this.steps[c][pawn]; }
    getSteps(c: PlayerColor): number[] { return this.steps[c].slice(); }
    pawnsHome(c: PlayerColor): number { return this.steps[c].filter(s => s === FINISH).length; }

    /** Sum of steps, used to rank unfinished players. */
    progress(c: PlayerColor): number { return this.steps[c].reduce((sum, s) => sum + Math.max(0, s + 1), 0); }

    areTeammates(a: PlayerColor, b: PlayerColor): boolean {
        return a === b || (this.variant === GameVariant.Team && partner(a) === b);
    }

    canMove(c: PlayerColor, pawn: number, roll: number): boolean {
        const step = this.steps[c][pawn];
        if (step === FINISH) return false;
        if (step === YARD) return roll === 6;
        return step + roll <= FINISH;
    }

    targetStep(c: PlayerColor, pawn: number, roll: number): number {
        const step = this.steps[c][pawn];
        return step === YARD ? 0 : step + roll;
    }

    movablePawns(c: PlayerColor, roll: number): number[] {
        return [0, 1, 2, 3].filter(p => this.canMove(c, p, roll));
    }

    /** Movable pawns for the current roll (empty outside the Move phase). */
    currentMovable(): number[] {
        return this.phase === TurnPhase.Move ? this.movablePawns(this.current, this.lastRoll) : [];
    }

    roll(value: number): RollOutcome {
        if (this.phase !== TurnPhase.Roll) throw new Error(`Cannot roll during ${TurnPhase[this.phase]}.`);
        if (!(value >= 1 && value <= 6)) throw new Error(`Bad roll ${value}.`);
        const out: RollOutcome = {
            player: this.current, value, turnLost: false, noMoves: false, movable: [],
            nextPlayer: this.current, nextPhase: this.phase,
        };
        this.lastRoll = value;
        this.sixStreak = value === 6 ? this.sixStreak + 1 : 0;

        if (this.sixStreak >= 3) {
            out.turnLost = true;
            this.advanceTurn();
        } else {
            out.movable = this.movablePawns(this.current, value);
            if (out.movable.length === 0) {
                out.noMoves = true;
                // A six still earns another roll even when nothing can use it.
                if (value !== 6) this.advanceTurn();
            } else {
                this.phase = TurnPhase.Move;
            }
        }
        out.nextPlayer = this.current;
        out.nextPhase = this.phase;
        return out;
    }

    move(pawn: number): MoveOutcome {
        if (this.phase !== TurnPhase.Move) throw new Error(`Cannot move during ${TurnPhase[this.phase]}.`);
        if (!(pawn >= 0 && pawn < PAWNS) || !this.canMove(this.current, pawn, this.lastRoll))
            throw new Error(`Pawn ${pawn} cannot move ${this.lastRoll}.`);

        const color = this.current;
        const from = this.steps[color][pawn];
        const to = this.targetStep(color, pawn, this.lastRoll);
        this.steps[color][pawn] = to;

        const captures: Capture[] = [];
        const track = trackIndex(color, to);
        if (track >= 0 && !isSafeTrackIndex(track)) {
            for (const other of this.seats) {
                if (this.areTeammates(color, other) || this.left[other]) continue;
                for (let p = 0; p < PAWNS; p++) {
                    const s = this.steps[other][p];
                    if (trackIndex(other, s) !== track) continue;
                    captures.push({ color: other, pawn: p, fromStep: s });
                    this.steps[other][p] = YARD;
                }
            }
        }

        const reachedHome = to === FINISH;
        const out: MoveOutcome = {
            player: color, pawn, fromStep: from, toStep: to, captures, reachedHome,
            extraTurn: this.lastRoll === 6 || captures.length > 0 || reachedHome,
            playerFinished: false, gameOver: false, nextPlayer: color,
        };
        if (reachedHome && this.pawnsHome(color) >= this.pawnsToWin && !this.hasFinished(color)) {
            this.finished.push(color);
            out.playerFinished = true;
        }

        if (this.checkGameOver()) {
            out.gameOver = true;
            out.extraTurn = false;
        } else if (out.playerFinished || !out.extraTurn) {
            out.extraTurn = false;
            this.advanceTurn();
        } else {
            this.phase = TurnPhase.Roll;
        }
        out.nextPlayer = this.current;
        return out;
    }

    /** A player quit or was removed. Their pawns leave the board. */
    forfeit(color: PlayerColor): void {
        if (this.seats.indexOf(color) < 0 || this.left[color] || this.isOver) return;
        if (this.hasFinished(color)) return; // already placed: leaving changes nothing
        this.left[color] = true;
        this.leftOrder.push(color);
        this.steps[color] = [YARD, YARD, YARD, YARD];
        if (this.checkGameOver()) return;
        if (this.current === color) this.advanceTurn();
    }

    /** Overwrite the position with a server snapshot; `flatSteps` holds 16 steps, colour by colour. */
    restore(flatSteps: number[], current: PlayerColor, phase: TurnPhase, lastRoll: number, sixStreak: number,
        finished: PlayerColor[], left: PlayerColor[]): void {
        if (!flatSteps || flatSteps.length !== 16) throw new Error('Need 16 steps.');
        for (let c = 0; c < 4; c++) this.steps[c] = flatSteps.slice(c * 4, c * 4 + 4);
        this.finished = (finished || []).slice();
        this.leftOrder = (left || []).slice();
        this.left = [0, 1, 2, 3].map(c => this.leftOrder.indexOf(c) >= 0);
        this.current = current;
        this.lastRoll = lastRoll;
        this.sixStreak = sixStreak;
        this.phase = phase === TurnPhase.Over ? TurnPhase.Roll : phase;
        if (phase === TurnPhase.Over) this.finishRanking();
    }

    /** End now and rank everyone still playing by progress. */
    endEarly(): void {
        if (!this.isOver) this.finishRanking();
    }

    private stillPlaying(c: PlayerColor): boolean { return !this.left[c] && !this.hasFinished(c); }

    private checkGameOver(): boolean {
        if (this.isOver) return true;
        const playing = this.seats.filter(c => this.stillPlaying(c)).length;
        let over: boolean;
        if (this.variant === GameVariant.Quick) over = this.finished.length >= 1 || playing <= 1;
        else if (this.variant === GameVariant.Team) over = this.seats.some(c => this.teamDone(c)) || this.teamsStanding() <= 1;
        else over = playing <= 1;
        if (over) this.finishRanking();
        return over;
    }

    private teamDone(c: PlayerColor): boolean { return this.hasFinished(c) && this.hasFinished(partner(c)); }

    private teamsStanding(): number {
        return (this.left[0] && this.left[2] ? 0 : 1) + (this.left[1] && this.left[3] ? 0 : 1);
    }

    private finishRanking(): void {
        if (this.variant === GameVariant.Team) {
            let winner = this.seats.filter(c => this.teamDone(c))[0];
            if (winner === undefined) {
                // Decide by standing teams, then combined progress.
                winner = this.teamScore(PlayerColor.Red) >= this.teamScore(PlayerColor.Green) ? PlayerColor.Red : PlayerColor.Green;
            }
            const loser = (winner + 1) % 4;
            this.ranking = [winner, partner(winner), loser, partner(loser)];
        } else {
            const playing = this.seats.filter(c => this.stillPlaying(c))
                .sort((a, b) => this.progress(b) - this.progress(a) || a - b);
            this.ranking = this.finished.concat(playing, this.leftOrder.slice().reverse()); // first to quit is last
        }
        this.phase = TurnPhase.Over;
    }

    private teamScore(c: PlayerColor): number {
        const p = partner(c);
        const standing = (this.left[c] ? 0 : 1) + (this.left[p] ? 0 : 1);
        return standing * 10000 + this.progress(c) + this.progress(p);
    }

    private advanceTurn(): void {
        this.sixStreak = 0;
        this.turnNumber++;
        const idx = Math.max(0, this.seats.indexOf(this.current));
        for (let i = 1; i <= this.seats.length; i++) {
            const next = this.seats[(idx + i) % this.seats.length];
            if (this.stillPlaying(next)) {
                this.current = next;
                this.phase = TurnPhase.Roll;
                return;
            }
        }
        this.finishRanking();
    }
}
