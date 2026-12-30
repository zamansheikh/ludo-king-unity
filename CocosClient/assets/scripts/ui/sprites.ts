import { Rect, Size, SpriteFrame, resources } from 'cc';

type Waiting = ((frame: SpriteFrame | null) => void)[];

/**
 * Loads art from assets/resources by its path without the extension, e.g.
 * "art/icons/icon_coin". Each picture is fetched once, when first needed.
 */
class SpriteStore {
    private cache = new Map<string, SpriteFrame | null>();
    private waiting = new Map<string, Waiting>();
    private strips = new Map<string, SpriteFrame[]>();

    /** The picture if it has already been loaded. */
    peek(path: string): SpriteFrame | null {
        return this.cache.get(path) || null;
    }

    exists(path: string): boolean {
        return !!resources.getInfoWithPath(path + '/spriteFrame');
    }

    load(path: string, done?: (frame: SpriteFrame | null) => void): void {
        if (this.cache.has(path)) {
            if (done) done(this.cache.get(path)!);
            return;
        }
        const queue = this.waiting.get(path);
        if (queue) {
            if (done) queue.push(done);
            return;
        }
        const mine: Waiting = done ? [done] : [];
        this.waiting.set(path, mine);
        resources.load(path + '/spriteFrame', SpriteFrame, (err, frame) => {
            this.waiting.delete(path);
            if (err) console.warn(`Missing art: ${path}`);
            else frame.addRef();
            this.cache.set(path, err ? null : frame);
            for (const cb of mine) cb(err ? null : frame);
        });
    }

    /** Loads several pictures; `progress` gets 0-1. */
    loadAll(paths: string[], progress?: (p: number) => void, done?: () => void): void {
        let left = paths.length;
        if (left === 0 && done) done();
        for (const p of paths) {
            this.load(p, () => {
                left--;
                if (progress) progress(1 - left / paths.length);
                if (left === 0 && done) done();
            });
        }
    }

    /** Cuts equal frames out of a horizontal strip that is already loaded. */
    strip(path: string, frames: number): SpriteFrame[] | null {
        const cut = this.strips.get(path);
        if (cut) return cut;
        const whole = this.peek(path);
        if (!whole) return null;
        const w = whole.rect.width / frames;
        const list: SpriteFrame[] = [];
        for (let i = 0; i < frames; i++) {
            const f = new SpriteFrame();
            f.texture = whole.texture;
            f.rect = new Rect(whole.rect.x + i * w, whole.rect.y, w, whole.rect.height);
            f.originalSize = new Size(w, whole.rect.height);
            f.packable = false;
            list.push(f);
        }
        this.strips.set(path, list);
        return list;
    }
}

export const Sprites = new SpriteStore();

export const iconPath = (name: string): string => 'art/icons/icon_' + name;
export const avatarPath = (index: number): string => {
    const n = Math.max(1, Math.min(24, Math.floor(index) || 1));
    return 'art/avatars/avatar_' + (n < 10 ? '0' + n : n);
};
export const emblemPath = (color: string): string => 'art/ui/controls/seat_' + color;
