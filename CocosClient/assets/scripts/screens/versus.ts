import { Sound } from '../app/audio';
import { MatchSetup } from '../app/match-setup';
import { Profile } from '../app/profile';
import { commas } from '../core/format';
import { PlayerColor } from '../core/ludo-types';
import { dicePaths } from '../game/dice';
import { pawnPath } from '../game/pawn';
import { Align, Fit, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { UiScreen } from '../ui/router';
import { Sprites } from '../ui/sprites';
import { Theme } from '../ui/theme';
import { Ease, moveTo, pop, scaleTo } from '../ui/tween';
import { frame, icon, label, seatAvatar, seatStyle } from '../ui/ui';
import { GameScreen } from './game';
import { header } from './widgets';

const SPOTS: { [players: number]: number[][] } = {
    2: [[135, 600], [581, 600]],
    3: [[135, 434], [581, 434], [358, 834]],
    4: [[135, 434], [581, 434], [135, 834], [581, 834]],
};

/** Pictures the match needs from its first frame. */
export function matchArt(setup: MatchSetup): string[] {
    const d = Profile.data;
    const list = [
        'art/board/' + d.board, 'art/board/' + d.board.replace('board_', 'board_tray_'), 'art/pawns/pawn_ring_move',
        'art/generated/ui_glow', 'art/ui/avatar_timer_ring', 'art/ui/tap_pointer', 'art/effects/fx_land_puff', 'art/effects/fx_capture_pow',
        'art/icons/icon_chat', 'art/icons/icon_sound_on',
    ];
    return list.concat(dicePaths(d.dice), dicePaths('dice_classic'), setup.seats.map(s => pawnPath(d.pawn, s.color)), setup.seats.map(s => s.picture));
}

/** Versus (Figma 3.6): everyone at the table, then a 3-2-1 into the game. */
export class VersusScreen extends UiScreen {
    private t = 0;
    private count!: Txt;
    private ready = false;

    constructor(private readonly setup: MatchSetup) { super(); }

    build(): void {
        const { root, setup } = this;
        header(root, this.router, 'Versus', () => { /* no way back */ }).active = false;
        const spots = SPOTS[setup.seats.length] || SPOTS[4];
        setup.seats.forEach((seat, i) => {
            const [x, y] = spots[i];
            const card = frame(root, seatStyle(seat.color), 26, 'Seat_' + i, 3.5).place(x, y, 364, 247);
            seatAvatar(card, seat.color, seat.picture).place(111, 16, 141, 141);
            icon(card, seat.isBot ? 'robot' : 'dice', 'Badge').place(275, 14, 73, 73);
            if (i === 0) icon(card, 'crown', 'Crown').place(16, 14, 78, 78);
            const text = seat.level > 0 ? `${seat.name}  \u2022  Lv ${seat.level}` : seat.isBot ? `${seat.name}  \u2022  Bot` : seat.name;
            label(card, text, 32, seat.color === PlayerColor.Yellow ? Theme.ink : Theme.ivory, false, Align.Center, 'Name').place(8, 165, 348, 66).fit(Fit.Shrink);
            // Slides in from outside, away from the middle of the stage.
            const tx = card.x;
            const ty = card.y;
            card.setPos(tx + (x + 182 - 540) * 0.8, ty - (y + 123 - 720) * 0.8);
            moveTo(card, tx, ty, 0.5, Ease.OutBack);
        });
        const vs = frame(root, FrameStyle.GameRed, 23, 'VS', 3).place(455, 691, 170, 133);
        label(vs, 'VS', 70, Theme.goldLight, true).stretch();
        scaleTo(vs, 3, 1, 0.45, Ease.OutBounce);
        if (setup.prize > 0) label(root, 'Prize: ' + commas(setup.prize), 54, Theme.goldLight, true, Align.Center, 'Prize').place(90, 1088, 900, 90);
        this.count = label(root, '3', 80, Theme.ivory, true, Align.Center, 'Countdown').place(90, 1186, 900, 128);
        Sprites.loadAll(matchArt(setup), undefined, () => { this.ready = true; });
    }

    onShow(): void { Sound.play('your_turn'); }

    onBack(): boolean { return true; }

    tick(dt: number): void {
        const left = (): number => Math.ceil(2.4 - this.t * 1.25);
        const before = left();
        this.t += dt;
        if (left() !== before && left() >= 1) {
            this.count.text = String(left());
            pop(this.count, 0.25);
        }
        // A slow connection gets a few more seconds to fetch the board.
        if ((this.t >= 2.2 && this.ready) || this.t >= 8) {
            if (this.router.current === this) this.router.show(() => new GameScreen(this.setup));
        }
    }
}
