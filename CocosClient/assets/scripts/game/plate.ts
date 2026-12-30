import { SeatSetup } from '../app/match-setup';
import { El, Fit, Frame, Img, Txt, Align } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { emblemPath } from '../ui/sprites';
import { Theme, colorKey, hex } from '../ui/theme';
import { punch } from '../ui/tween';
import { SeatAvatar, box, frame, gradient, image, label, node, seatAvatar } from '../ui/ui';
import { DiceView } from './dice';

const PIP_OFF = hex('577E7A');
const BOT_PURPLE = hex('80309E');
const TIMER_YELLOW = hex('FFE05B');

/**
 * A player's corner plate (Figma "plate_0..3"): avatar in a seat-coloured ring
 * with the turn-timer arc, "Name  Lv N", pawns-home pips, the seat emblem and,
 * for everyone but the local roller, a small die. Top plates are 420x84 and
 * bottom plates 420x156.
 */
export class PlayerPlate {
    readonly root: El;
    readonly dice: DiceView;
    readonly avatar: SeatAvatar;
    private readonly timer: Img;
    private readonly back: Frame;
    private readonly name: Txt;
    private readonly status: Txt;
    private readonly pips: { off: Frame; on: Frame; used: boolean }[] = [];
    private readonly badge: El;
    private readonly nameAndLevel: string;
    private active = false;
    private glowTime = 0;

    constructor(parent: El, readonly seat: SeatSetup, diceSkin: string, private readonly top: boolean, x: number, y: number, level: string, showDice: boolean) {
        this.root = node(parent, 'Plate_' + colorKey(seat.color)).place(x, y, 420, top ? 84 : 156);
        this.back = frame(this.root, FrameStyle.GameTeal, 32, 'Back').stretch();

        const size = top ? 76 : 108;
        const ay = top ? 4 : 24;
        this.avatar = seatAvatar(this.root, seat.color, seat.picture).place(4, ay, size, size);
        this.avatar.ring.stroke = top ? 3.5 : 6;

        this.timer = image(this.avatar, 'art/ui/avatar_timer_ring', 'Timer').stretch(-6);
        this.timer.active = false;

        this.badge = node(this.root, 'BotBadge').place(29, ay + size - 26, 54, 28);
        gradient(this.badge, BOT_PURPLE, BOT_PURPLE, 12, 'Bg', 2).stretch();
        label(this.badge, 'BOT', 18, Theme.ivory, true, Align.Center, 'Text').stretch().fit(Fit.Over);
        this.badge.active = seat.isBot;

        const textX = size + 8;
        this.nameAndLevel = level ? seat.name + '  ' + level : seat.name;
        this.name = label(this.root, this.nameAndLevel, 30, Theme.ivory, false, Align.Left, 'Name')
            .place(textX, top ? 1 : 8, top ? 202 : 264, top ? 42 : 80).fit(Fit.Shrink);
        this.status = label(this.root, '', top ? 22 : 28, top ? Theme.goldLight : Theme.ivory, false, Align.Left, 'Status')
            .place(textX, top ? 40 : 56, 220, 32).fit(Fit.Over);

        for (let i = 0; i < 4; i++) {
            const pip = (on: boolean): Frame => box(this.root, on ? Theme.goldLight : PIP_OFF, 11, 'Pip_' + i).place(textX + 10 + i * 34, top ? 50 : 96, 21, 21);
            this.pips.push({ off: pip(false), on: pip(true), used: true });
        }
        this.setPawnsHome(0, 4);

        image(this.root, emblemPath(colorKey(seat.color)), 'Emblem').place(top ? 248 : 270, top ? 41 : 84, 40, 40);

        this.dice = new DiceView(this.root, diceSkin);
        this.dice.root.place(332, top ? 4 : 40, 76, 76);
        this.dice.dim(true);
        this.dice.root.active = showDice;
    }

    get color(): number { return this.seat.color; }

    setStatus(text: string): void {
        const shown = !!text;
        this.status.text = text;
        this.status.active = shown;
        if (this.top) {
            this.pipsHidden = shown;
            this.showPips();
            return;
        }
        // The bottom plates have room for a line between the name and the pips (Figma 5.1).
        this.name.text = shown ? this.seat.name : this.nameAndLevel;
        this.name.setPos(this.name.x, shown ? -32 : -48);
    }

    /** A bot covers for a person who dropped out: robot face and a faded plate (Figma 7.4). */
    setTakenOver(taken: boolean): void {
        this.avatar.picture.show(taken ? 'art/avatars/bot_medium' : this.seat.picture);
        this.badge.active = taken || this.seat.isBot;
        this.root.alpha = taken ? 0.6 : 1;
    }

    private pipsHidden = false;
    private pawnsHome = 0;

    setPawnsHome(count: number, needed: number): void {
        this.pawnsHome = count;
        this.pips.forEach((p, i) => { p.used = i < needed; });
        this.showPips();
    }

    private showPips(): void {
        this.pips.forEach((p, i) => {
            const on = p.used && !this.pipsHidden;
            p.on.active = on && i < this.pawnsHome;
            p.off.active = on && i >= this.pawnsHome;
        });
    }

    setActive(active: boolean): void {
        this.active = active;
        this.dice.dim(!active);
        this.back.highlight = active;
        if (active) punch(this.root, 0.05, 0.25);
        else {
            this.root.scale = 1;
            this.setTimer(-1);
        }
    }

    /** Fraction of turn time left, or negative to hide. */
    setTimer(fraction: number): void {
        this.timer.active = fraction >= 0;
        if (fraction < 0) return;
        this.timer.ring(fraction);
        this.timer.tint = fraction < 0.3 ? Theme.red : fraction < 0.6 ? TIMER_YELLOW : Theme.goldLight;
    }

    setGone(text: string): void {
        this.setStatus(text);
        this.avatar.alpha = 0.45;
    }

    tick(dt: number): void {
        this.dice.tick(dt);
        if (!this.active) return;
        this.glowTime += dt;
        this.root.scale = 1 + 0.015 * Math.sin(this.glowTime * 4);
    }
}
