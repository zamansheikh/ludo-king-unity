import { Sound } from '../app/audio';
import { LudoGame } from '../core/ludo-game';
import { FINISH, GridCell, PAWNS, cellFor } from '../core/ludo-rules';
import { PlayerColor } from '../core/ludo-types';
import { El } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Theme, withAlpha } from '../ui/theme';
import { Ease, Flow, Tween, fadeTo, scaleTo } from '../ui/tween';
import { box, frame, image, node } from '../ui/ui';
import { PawnView } from './pawn';

export const BOARD_SIZE = 990;
export const CELL = 66;
const HALF = BOARD_SIZE / 2;

// Pawns waiting in their yard are drawn larger than on the track (Figma 5.1).
const YARD_SCALE = 1.38;
const YARD_LIFT = -16;
const YARD_ORIGINS = [[0, 9], [0, 0], [9, 0], [9, 9]];
const YARD_SLOTS = [[1.64, 1.64], [4.36, 1.64], [1.64, 4.36], [4.36, 4.36]];

export type Spot = [x: number, y: number];

/** From grid units (column, row from the top-left) to board pixels. */
const spot = (col: number, row: number): Spot => [col * CELL - HALF, HALF - row * CELL];
const cellSpot = (c: GridCell): Spot => spot(c.col + 0.5, c.row + 0.5);

function yardSpot(color: PlayerColor, slot: number): Spot {
    return spot(YARD_ORIGINS[color][0] + YARD_SLOTS[slot][0], YARD_ORIGINS[color][1] + YARD_SLOTS[slot][1]);
}

export function finishSpot(color: PlayerColor, index: number): Spot {
    const spread = (index - 1.5) * 0.36;
    switch (color) {
        case PlayerColor.Red: return spot(7.5 + spread, 8.55);
        case PlayerColor.Green: return spot(6.45, 7.5 + spread);
        case PlayerColor.Yellow: return spot(7.5 - spread, 6.45);
        default: return spot(8.55, 7.5 - spread);
    }
}

/** Where a pawn passing through or landing on `step` stands. */
export const stepSpot = (color: PlayerColor, step: number): Spot => (step >= FINISH ? finishSpot(color, 1) : cellSpot(cellFor(color, step)));

/**
 * The 990x990 board, its pawns and on-board effects. The board rotates so
 * the local player's yard is always bottom-left; pawns and effects turn
 * back to stay upright.
 */
export class BoardView {
    readonly root: El;
    readonly angle: number;
    onPawnTapped: (color: PlayerColor, pawn: number) => void = () => { /* set by the screen */ };

    private readonly marks: El;
    private readonly pawnLayer: El;
    private readonly effects: El;
    private pawns: PawnView[] = [];
    private game!: LudoGame;

    constructor(parent: El, boardId: string, viewColor: PlayerColor) {
        this.root = node(parent, 'Board').place(45, 236, BOARD_SIZE, BOARD_SIZE);
        this.angle = 90 * viewColor;
        this.root.angle = this.angle;
        image(this.root, 'art/board/' + boardId.replace('board_', 'board_tray_'), 'Tray').fill().middle(1034, 1034);
        image(this.root, 'art/board/' + boardId, 'BoardArt').fill().middle(1004, 1009, 0, -2.5);
        if (viewColor !== PlayerColor.Red) {
            // The picture has its emblem painted on, which would turn with the board: cover it and draw it upright.
            image(this.root, 'art/board/board_centre', 'Centre').fill().middle(150, 150, 0, 1);
            image(this.root, 'art/board/' + boardId.replace('board_', 'emblem_'), 'Emblem').fill().middle(150, 150, 0, 1).angle = -this.angle;
        }
        this.marks = node(this.root, 'Highlights').stretch();
        this.pawnLayer = node(this.root, 'Pawns').stretch();
        this.effects = node(this.root, 'Fx').stretch();
    }

    bind(game: LudoGame, pawnSkin: string): void {
        this.game = game;
        for (const color of game.seats) {
            for (let p = 0; p < PAWNS; p++) {
                this.pawns.push(new PawnView(this.pawnLayer, color, p, pawnSkin, -this.angle, () => this.onPawnTapped(color, p)));
            }
        }
        this.relayout(false);
    }

    pawn(color: PlayerColor, index: number): PawnView {
        return this.pawns.filter(v => v.color === color && v.index === index)[0];
    }

    setLeft(color: PlayerColor): void {
        for (const v of this.pawns) if (v.color === color) v.setFaded(true);
    }

    /** Snap or glide every pawn to its resting place, spreading shared cells. */
    relayout(animate: boolean): void {
        const groups = new Map<string, { at: Spot; pawns: PawnView[] }>();
        for (const v of this.pawns) {
            const step = this.game.getStep(v.color, v.index);
            const at = step >= FINISH ? finishSpot(v.color, this.finishedBefore(v)) : step < 0 ? yardSpot(v.color, v.index) : stepSpot(v.color, step);
            const key = at.map(n => n.toFixed(1)).join();
            const g = groups.get(key);
            if (g) g.pawns.push(v);
            else groups.set(key, { at, pawns: [v] });
        }
        groups.forEach(({ at, pawns }) => {
            const n = pawns.length;
            pawns.forEach((v, i) => {
                const step = this.game.getStep(v.color, v.index);
                if (step < 0) {
                    v.setRest(at[0], at[1], 0, YARD_LIFT, YARD_SCALE, animate);
                    return;
                }
                const finished = step >= FINISH;
                const scale = finished ? 0.62 : n > 1 ? 0.8 : 1;
                v.setRest(at[0], at[1], n > 1 && !finished ? (i - (n - 1) / 2) * 20 : 0, 0, scale, animate);
            });
        });
        this.sortByDepth();
    }

    private finishedBefore(v: PawnView): number {
        let n = 0;
        for (let p = 0; p < v.index; p++) if (this.game.getStep(v.color, p) >= FINISH) n++;
        return n;
    }

    /** Pawns lower on screen draw in front. */
    private sortByDepth(): void {
        const list = this.pawns.slice().sort((a, b) => b.screenY(this.angle) - a.screenY(this.angle));
        for (const v of list) v.root.toFront();
    }

    setMovable(color: PlayerColor, pawns: number[], interactive: boolean): void {
        for (const v of this.pawns) {
            const on = v.color === color && pawns.indexOf(v.index) >= 0;
            v.setMovable(on, interactive && on);
        }
    }

    clearMovable(): void {
        for (const v of this.pawns) v.setMovable(false, false);
        this.clearHighlights();
    }

    /** Glow the cells a pawn would travel through. */
    showPath(color: PlayerColor, pawn: number, roll: number): void {
        this.clearHighlights();
        const from = this.game.getStep(color, pawn);
        const to = this.game.targetStep(color, pawn, roll);
        for (let s = from < 0 ? 0 : from + 1; s <= to; s++) {
            const [x, y] = stepSpot(color, s);
            box(this.marks, s === to ? withAlpha(Theme.ivory, 0.85) : withAlpha(Theme.goldLight, 0.45), 14, 'Path').middle(CELL - 6, CELL - 6, x, y);
        }
    }

    /** Gold squares on the cells each movable pawn would land on (Figma "Destination"). */
    showDestinations(color: PlayerColor, pawns: number[], roll: number): void {
        this.clearHighlights();
        const seen: string[] = [];
        for (const pawn of pawns) {
            const [x, y] = stepSpot(color, this.game.targetStep(color, pawn, roll));
            const key = `${x},${y}`;
            if (seen.indexOf(key) >= 0) continue;
            seen.push(key);
            const mark = frame(this.marks, FrameStyle.GameGold, 10, 'Destination').middle(CELL, CELL, x, y);
            mark.solid = 0.86;
        }
    }

    clearHighlights(): void { this.marks.clear(); }

    /** Hop a pawn cell by cell. */
    *animateMove(color: PlayerColor, pawn: number, from: number, to: number): Flow {
        const view = this.pawn(color, pawn);
        view.root.toFront();
        view.clearOffset();
        if (from < 0) {
            Sound.play('pop');
            const [x, y] = stepSpot(color, 0);
            yield* view.hopTo(x, y, 0.28, 70);
            this.burst([x, y], 'fx_land_puff', 120);
            return;
        }
        for (let s = from + 1; s <= to; s++) {
            const [x, y] = stepSpot(color, s);
            Sound.play('step', 0.7, 0.9 + 0.03 * (s - from));
            yield* view.hopTo(x, y, 0.13, 26);
        }
        this.burst([view.root.x, view.root.y], 'fx_land_puff', 110);
    }

    /** Send a captured pawn flying back to its yard. */
    *animateCapture(color: PlayerColor, pawn: number): Flow {
        const view = this.pawn(color, pawn);
        this.burst([view.root.x, view.root.y], 'fx_capture_pow', 260, 0.8);
        const [x, y] = yardSpot(color, pawn);
        yield* view.flyHome(x, y, 0.55);
    }

    /** A short-lived effect picture on the board, kept upright. */
    burst(at: Spot, art: string, size: number, life = 0.5): void {
        if (this.root.dead) return;
        const img = image(this.effects, 'art/effects/' + art, 'Burst').middle(size, size, at[0], at[1]);
        img.angle = -this.angle;
        scaleTo(img, 0.4, 1, life * 0.5);
        Tween.delay(life * 0.5, () => { if (!img.dead) fadeTo(img, 0, life * 0.5, Ease.Linear, () => img.destroy()); });
    }
}
