import type { El } from './el';

export enum Ease { Linear, OutQuad, InQuad, InOutQuad, OutBack, OutCubic, OutBounce }

export function ease(kind: Ease, t: number): number {
    t = Math.max(0, Math.min(1, t));
    switch (kind) {
        case Ease.OutQuad: return 1 - (1 - t) * (1 - t);
        case Ease.InQuad: return t * t;
        case Ease.InOutQuad: return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        case Ease.OutCubic: return 1 - Math.pow(1 - t, 3);
        case Ease.OutBack: return 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
        case Ease.OutBounce: {
            const n = 7.5625;
            const d = 2.75;
            if (t < 1 / d) return n * t * t;
            if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
            if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
            return n * (t -= 2.625 / d) * t + 0.984375;
        }
        default: return t;
    }
}

/**
 * A step-by-step animation or game flow. `yield` waits a frame, `yield 0.5`
 * waits half a second and `yield* other()` runs another flow to its end.
 */
export type Flow = Generator<number | undefined, void, unknown>;

export class FlowHandle {
    wait = 0;
    done = false;
    constructor(readonly flow: Flow) {}
    stop(): void { this.done = true; }
}

/** Runs every flow and tween. One running tween per (target, channel): a new one replaces the old. */
class Runner {
    /** Game time in seconds, and the length of the current frame. */
    time = 0;
    dt = 0;
    frame = 0;
    private flows: FlowHandle[] = [];
    private channels = new Map<object, { [channel: string]: FlowHandle }>();

    play(flow: Flow): FlowHandle {
        const h = new FlowHandle(flow);
        this.advance(h);
        if (!h.done) this.flows.push(h);
        return h;
    }

    delay(seconds: number, action: () => void): FlowHandle {
        return this.play((function* (): Flow {
            yield seconds;
            action();
        })());
    }

    run(target: El, channel: string, duration: number, kind: Ease, step: (t: number) => void, done?: () => void): FlowHandle {
        let mine = this.channels.get(target);
        if (!mine) this.channels.set(target, mine = {});
        if (mine[channel]) mine[channel].stop();
        const runner = this;
        const h = this.play((function* (): Flow {
            for (let t = 0; t < duration; t += runner.dt) {
                if (target.dead) return;
                step(ease(kind, t / duration));
                yield;
            }
            if (target.dead) return;
            step(1);
            if (done) done();
        })());
        mine[channel] = h;
        return h;
    }

    tick(dt: number): void {
        this.dt = dt;
        this.time += dt;
        this.frame++;
        const now = this.flows;
        this.flows = [];
        for (const h of now) {
            if (h.done) continue;
            if (h.wait > 0) {
                h.wait -= dt;
                if (h.wait > 0) {
                    this.flows.push(h);
                    continue;
                }
            }
            this.advance(h);
            if (!h.done) this.flows.push(h);
        }
        if (this.frame % 600 === 0) this.channels.forEach((_, el) => { if ((el as El).dead) this.channels.delete(el); });
    }

    private advance(h: FlowHandle): void {
        try {
            const r = h.flow.next();
            if (r.done) h.done = true;
            else h.wait = typeof r.value === 'number' ? r.value : 0;
        } catch (e) {
            h.done = true;
            console.error(e);
        }
    }
}

export const Tween = new Runner();

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function scaleTo(el: El, from: number, to: number, duration: number, kind = Ease.OutBack, done?: () => void): FlowHandle {
    el.scale = from;
    return Tween.run(el, 'scale', duration, kind, t => { el.scale = lerp(from, to, t); }, done);
}

export function pop(el: El, duration = 0.35): FlowHandle {
    return scaleTo(el, 0.6, 1, duration);
}

export function punch(el: El, amount = 0.15, duration = 0.25): FlowHandle {
    return Tween.run(el, 'scale', duration, Ease.Linear, t => { el.scale = 1 + Math.sin(t * Math.PI) * amount; });
}

export function moveTo(el: El, x: number, y: number, duration: number, kind = Ease.OutQuad, done?: () => void): FlowHandle {
    const fx = el.x;
    const fy = el.y;
    return Tween.run(el, 'move', duration, kind, t => el.setPos(lerp(fx, x, t), lerp(fy, y, t)), done);
}

export function fadeTo(el: El, to: number, duration: number, kind = Ease.OutQuad, done?: () => void): FlowHandle {
    const from = el.alpha;
    return Tween.run(el, 'fade', duration, kind, t => { el.alpha = lerp(from, to, t); }, done);
}
