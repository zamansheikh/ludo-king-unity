import { Color } from 'cc';
import { Sound } from '../app/audio';
import { El, Img } from '../ui/el';
import { Sprites } from '../ui/sprites';
import { Theme, withAlpha } from '../ui/theme';
import { Flow, Tween, scaleTo } from '../ui/tween';
import { image, node } from '../ui/ui';
import { GLOW } from './pawn';

const ROLL_STRIP = 'art/dice/dice_roll_strip';

export function dicePaths(skin: string): string[] {
    return [1, 2, 3, 4, 5, 6].map(n => dicePath(skin, n)).concat(ROLL_STRIP);
}

function dicePath(skin: string, value: number): string {
    const path = `art/dice/${skin}_${value}`;
    return Sprites.exists(path) ? path : `art/dice/dice_classic_${value}`;
}

/** A tappable die that tumbles and lands on a face. */
export class DiceView {
    readonly root: El;
    onTapped: () => void = () => { /* set by the screen */ };
    private readonly glow: Img;
    private readonly face: Img;
    private ready = false;
    private pulse = 0;

    constructor(parent: El, private readonly skin: string) {
        this.root = node(parent, 'Dice');
        this.glow = image(this.root, GLOW, 'Glow');
        this.glow.rect([-0.35, -0.35, 1.35, 1.35], 0, 0, 0, 0);
        this.glow.active = false;
        this.face = image(this.root, dicePath(skin, 6), 'Face').stretch();
        this.root.setTouchable(false);
        this.root.tap(() => { if (this.ready) this.onTapped(); }, true);
    }

    show(value: number): void { this.face.show(dicePath(this.skin, Math.max(1, Math.min(6, value)))); }

    /** Waiting for a tap: glow and breathe. */
    setReady(ready: boolean): void {
        this.ready = ready;
        this.glow.active = ready;
        this.root.setTouchable(ready);
        if (!ready) this.root.scale = 1;
    }

    dim(dim: boolean): void { this.face.tint = new Color(255, 255, 255, dim ? 115 : 255); }

    tick(dt: number): void {
        if (!this.ready) return;
        this.pulse += dt;
        const s = Math.sin(this.pulse * 6);
        this.root.scale = 1 + s * 0.06;
        this.glow.tint = withAlpha(Theme.goldLight, 0.55 + 0.35 * s);
    }

    *roll(value: number): Flow {
        this.setReady(false);
        Sound.play('dice_roll');
        const strip = Sprites.strip(ROLL_STRIP, 8);
        const duration = 0.6;
        for (let t = 0; t < duration;) {
            if (this.root.dead) return;
            t += Tween.dt;
            const k = Math.min(1, t / duration);
            if (strip && k < 0.75) this.face.frame = strip[Math.floor(t * 40) % strip.length];
            else if (Tween.frame % 3 === 0) this.show(1 + Math.floor(Math.random() * 6));
            this.root.angle = Math.sin(k * 30) * 18 * (1 - k);
            this.root.scale = 1 + Math.abs(Math.sin(k * Math.PI * 3)) * 0.14 * (1 - k);
            yield;
        }
        if (this.root.dead) return;
        this.root.angle = 0;
        this.show(value);
        Sound.play('dice_land');
        scaleTo(this.root, 1.25, 1, 0.3);
        yield 0.15;
    }
}
