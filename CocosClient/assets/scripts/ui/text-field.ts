import { Color, Vec3, game, view } from 'cc';
import { Align, El, Fit, Fonts, Txt } from './el';
import { Theme } from './theme';
import { Tween } from './tween';

export interface FieldLook {
    size: number;
    color?: Color;
    maxLength?: number;
    /** Shown centred while the field is empty. */
    hint?: string;
}

/**
 * Single-line text drawn as a plain title label. Tapping it puts a real input
 * box over the canvas, so phones open their keyboard; `onEnd` gets the text on
 * Enter or when the player taps somewhere else.
 */
export class TextField extends El {
    private readonly shown: Txt;
    private readonly hint: Txt | null = null;
    private readonly look: FieldLook;
    private input: HTMLInputElement | null = null;

    constructor(parent: El, text: string, look: FieldLook, private readonly onEnd: (text: string) => void, name = 'Input') {
        super(parent, name);
        this.look = look;
        const color = look.color || Theme.ivory;
        this.shown = new Txt(this, text, look.size, color, true, Align.Left, 'Text').stretch().fit(Fit.Over);
        if (look.hint) this.hint = new Txt(this, look.hint, look.size, color, true, Align.Center, 'Hint').stretch().fit(Fit.Over);
        this.paint();
        this.tap(() => this.edit());
    }

    get text(): string { return this.shown.text; }
    get textWidth(): number { return this.shown.textWidth; }

    private paint(): void {
        this.shown.active = !this.input;
        if (this.hint) this.hint.active = !this.input && !this.text;
    }

    edit(): void {
        if (this.input) return;
        const el = this.input = document.createElement('input');
        const color = this.look.color || Theme.ivory;
        const font = Fonts.title.font as unknown as { _fontFamily?: string } | null;
        el.type = 'text';
        el.value = this.text;
        el.maxLength = this.look.maxLength || 12;
        el.autocomplete = 'off';
        el.spellcheck = false;
        el.setAttribute('enterkeyhint', 'done');
        Object.assign(el.style, {
            position: 'fixed', zIndex: '5', margin: '0', padding: '0', border: '0', outline: 'none', background: 'transparent',
            color: `rgb(${color.r},${color.g},${color.b})`, fontFamily: `"${(font && font._fontFamily) || 'Arial'}", sans-serif`, touchAction: 'manipulation',
        });
        el.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Enter') el.blur();
        });
        el.addEventListener('blur', () => this.finish(true));
        document.body.appendChild(el);
        this.follow();
        this.paint();
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        // The canvas swallows touches, so tapping it would leave the keyboard open.
        window.addEventListener('touchstart', this.outside, true);
        window.addEventListener('mousedown', this.outside, true);
        const self = this;
        Tween.play((function* () {
            while (self.input === el) {
                if (self.dead) self.finish(false);
                else self.follow();
                yield;
            }
        })());
    }

    private readonly outside = (e: Event): void => {
        if (this.input && e.target !== this.input) this.input.blur();
    };

    private finish(report: boolean): void {
        const el = this.input;
        if (!el) return;
        this.input = null;
        window.removeEventListener('touchstart', this.outside, true);
        window.removeEventListener('mousedown', this.outside, true);
        const text = el.value;
        el.remove();
        if (this.dead) return;
        this.shown.text = text;
        this.paint();
        if (report) this.onEnd(text);
    }

    /** Puts the text in the drawn label, for values the screen refuses. */
    set(text: string): void {
        this.shown.text = text;
        this.paint();
    }

    /** Keeps the input box on top of this one while the page resizes around the keyboard. */
    private follow(): void {
        if (!this.input || !game.canvas) return;
        const page = game.canvas.getBoundingClientRect();
        const k = page.width / view.getVisibleSize().width;
        const topLeft = this.box.convertToWorldSpaceAR(new Vec3(this.midX - this.w / 2, this.h / 2, 0));
        const scale = this.node.worldScale.x * k;
        Object.assign(this.input.style, {
            left: page.left + topLeft.x * k + 'px', top: page.bottom - topLeft.y * k + 'px',
            width: this.w * scale + 'px', height: this.h * scale + 'px', fontSize: this.look.size * scale + 'px',
        });
    }
}
