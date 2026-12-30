import { Color } from 'cc';
import { PlayerColor } from '../core/ludo-types';
import { El, Img } from '../ui/el';
import { Sprites } from '../ui/sprites';
import { colorKey, rgba } from '../ui/theme';
import { Ease, Flow, FlowHandle, Tween, ease, moveTo, pop, scaleTo } from '../ui/tween';
import { hit, image, node } from '../ui/ui';

const WIDTH = 80;
const HEIGHT = 86;
// The pawn's base sits this far below the picture's centre.
const BASE_LIFT = 20;
export const GLOW = 'art/generated/ui_glow';

export function pawnPath(skin: string, color: PlayerColor): string {
    const path = `art/pawns/${skin}_${colorKey(color)}`;
    return Sprites.exists(path) ? path : `art/pawns/pawn_classic_${colorKey(color)}`;
}

/** One pawn on the board: picture, shadow, "can move" ring and tap target. */
export class PawnView {
    readonly root: El;
    private readonly visual: El;
    private readonly body: El;
    private readonly ring: Img;
    private readonly glow: Img;
    private readonly picture: Img;
    private readonly touch: El;
    private movable = false;
    private bobbing: FlowHandle | null = null;

    constructor(layer: El, readonly color: PlayerColor, readonly index: number, skin: string, upright: number, onTap: () => void) {
        this.root = node(layer, `Pawn_${colorKey(color)}_${index}`).middle(WIDTH, HEIGHT);
        this.root.angle = upright;
        this.visual = node(this.root, 'Visual').middle(WIDTH, HEIGHT);

        const shadow = image(this.visual, GLOW, 'Shadow').fill();
        shadow.middle(58, 22, 0, -6);
        shadow.tint = new Color(0, 0, 0, 140);

        this.glow = image(this.visual, GLOW, 'Glow').fill();
        this.glow.middle(WIDTH * 1.9, WIDTH * 1.3, 0, -4);
        this.glow.active = false;

        this.ring = image(this.visual, 'art/pawns/pawn_ring_move', 'Ring');
        this.ring.middle(WIDTH * 1.25, HEIGHT * 1.25, 0, BASE_LIFT);
        this.ring.active = false;

        this.body = node(this.visual, 'Body').middle(WIDTH, HEIGHT, 0, BASE_LIFT);
        this.picture = image(this.body, pawnPath(skin, color), 'Picture').middle(WIDTH, HEIGHT);

        this.touch = hit(this.root).middle(66, 82, 0, 10);
        this.touch.setTouchable(false);
        this.touch.tap(onTap, true);
    }

    /** Height on screen when the board is turned by `boardAngle`. */
    screenY(boardAngle: number): number {
        const a = boardAngle * Math.PI / 180;
        return this.root.x * Math.sin(a) + this.root.y * Math.cos(a);
    }

    setRest(x: number, y: number, dx: number, dy: number, scale: number, animate: boolean): void {
        if (animate) {
            moveTo(this.root, x, y, 0.18);
            moveTo(this.visual, dx, dy, 0.18);
            scaleTo(this.visual, this.visual.scale, scale, 0.18, Ease.OutQuad);
        } else {
            this.root.setPos(x, y);
            this.visual.setPos(dx, dy);
            this.visual.scale = scale;
        }
    }

    clearOffset(): void {
        this.visual.setPos(0, 0);
        this.visual.scale = 1;
    }

    setFaded(faded: boolean): void { this.picture.tint = new Color(255, 255, 255, faded ? 89 : 255); }

    setMovable(movable: boolean, interactive: boolean): void {
        this.touch.setTouchable(interactive);
        if (this.movable === movable) return;
        this.movable = movable;
        this.ring.active = movable;
        this.glow.active = movable;
        if (this.bobbing) this.bobbing.stop();
        this.bobbing = null;
        if (movable) this.bobbing = Tween.play(this.bob());
        else {
            this.body.setPos(0, BASE_LIFT);
            this.ring.scale = 1;
        }
    }

    private *bob(): Flow {
        for (let t = 0; this.movable && !this.root.dead; t += Tween.dt) {
            this.body.setPos(0, BASE_LIFT + Math.abs(Math.sin(t * 5.5)) * 10);
            this.ring.scale = 1 + 0.08 * Math.sin(t * 6);
            this.glow.tint = rgba(1, 0.86, 0.3, 0.55 + 0.4 * Math.abs(Math.sin(t * 3)));
            yield;
        }
    }

    /** Jump to a board position along an arc. */
    *hopTo(x: number, y: number, duration: number, height: number): Flow {
        const fx = this.root.x;
        const fy = this.root.y;
        for (let t = 0; t < duration;) {
            if (this.root.dead) return;
            t += Tween.dt;
            const k = Math.min(1, t / duration);
            const up = Math.sin(k * Math.PI);
            this.root.setPos(fx + (x - fx) * k, fy + (y - fy) * k);
            this.body.setPos(0, BASE_LIFT + up * height);
            this.body.node.setScale(1 - up * 0.08, 1 + up * 0.08, 1);
            yield;
        }
        this.settle(x, y);
    }

    *flyHome(x: number, y: number, duration: number): Flow {
        const fx = this.root.x;
        const fy = this.root.y;
        for (let t = 0; t < duration;) {
            if (this.root.dead) return;
            t += Tween.dt;
            const k = ease(Ease.InOutQuad, t / duration);
            this.root.setPos(fx + (x - fx) * k, fy + (y - fy) * k);
            this.body.setPos(0, BASE_LIFT + Math.sin(k * Math.PI) * 160);
            this.body.angle = k * 720;
            yield;
        }
        this.settle(x, y);
        pop(this.body, 0.3);
    }

    private settle(x: number, y: number): void {
        if (this.root.dead) return;
        this.root.setPos(x, y);
        this.body.setPos(0, BASE_LIFT);
        this.body.angle = 0;
        this.body.scale = 1;
    }
}
