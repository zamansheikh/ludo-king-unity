import { Profile } from '../app/profile';
import { commas } from '../core/format';
import { GameVariant, seatsFor } from '../core/ludo-types';
import { ServerMessage } from '../net/net-messages';
import { OnlineClient } from '../net/online-client';
import { Align, Fit, Img, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, UiScreen } from '../ui/router';
import { avatarPath } from '../ui/sprites';
import { Theme } from '../ui/theme';
import { SeatAvatar, frame, gameButton, icon, label, node, seatAvatar } from '../ui/ui';
import { nav } from './nav';
import { choice, header, section } from './widgets';

/** Play Online (Figma 2.1): pick Classic, Quick or Team. */
export class PlayOnlineScreen extends UiScreen {
    build(): void {
        header(this.root, this.router, 'Play Online');
        this.mode(GameVariant.Classic, FrameStyle.GameBlue, 'dice', 'Classic Ludo', '2-4 Players', 468);
        this.mode(GameVariant.Quick, FrameStyle.GameGreen, 'lightning', 'Quick Ludo', 'Faster Game', 764);
        this.mode(GameVariant.Team, FrameStyle.GamePurple, 'team', 'Team Ludo', '2 vs 2', 1060);
    }

    private mode(variant: GameVariant, style: FrameStyle, iconName: string, title: string, sub: string, y: number): void {
        const card = node(this.root, 'Mode_' + title).place(96, y, 888, 252).tap(() => this.router.show(() => new OnlineSetupScreen(variant), true));
        frame(card, style, 40, 'Face').stretch();
        icon(card, iconName).place(24, 20, 212, 212);
        label(card, title, 64, Theme.ivory, true, Align.Left, 'Title').place(266, 46, 500, 86);
        label(card, sub, 38, Theme.ivory, false, Align.Left, 'Subtitle').place(268, 136, 500, 60);
        label(card, '\u203A', 92, Theme.ivory, true, Align.Center, 'Chevron').place(764, 44, 100, 150);
    }
}

export const FEES = [0, 100, 500, 2000, 10000];

/** What the winner gets, as a multiple of the entry fee. */
export function firstPrize(variant: GameVariant, players: number): number {
    return variant === GameVariant.Team || players === 2 ? 1.8 : players === 3 ? 2 : 2.6;
}

/** Figma 13.3: coin icon, the amount needed, Get Coins / Cancel. */
export function notEnoughCoins(router: Router, fee: number): void {
    router.confirm('Not enough coins', `You need ${commas(fee)} coins`, 'Get Coins', 'Cancel', () => nav.coins(router), false, 'coin');
}

/** Online Setup (Figma 2.2): seats, entry fee and the prize. */
export class OnlineSetupScreen extends UiScreen {
    // Remembered while the game runs, so coming back shows the last choice.
    private static players = 4;
    private static fee = 2000;
    private prize!: Txt;

    constructor(private readonly variant: GameVariant) { super(); }

    build(): void {
        const S = OnlineSetupScreen;
        const { root, router } = this;
        header(root, router, 'Online Setup');
        section(root, 'Players', 100, 454);
        if (this.variant === GameVariant.Team) gameButton(root, '2 vs 2', FrameStyle.GameGreen, null, 36, false).place(100, 536, 880, 118);
        else {
            choice(root, 'Players', ['2 Players', '3 Players', '4 Players'], S.players - 2, i => {
                S.players = i + 2;
                this.refreshPrize();
            }, 100, 536, 880, 118);
        }
        section(root, 'Entry fee', 100, 704);
        choice(root, 'Fee', FEES.map(f => (f === 0 ? 'Free' : commas(f))), FEES.indexOf(S.fee), i => {
            S.fee = FEES[i];
            this.refreshPrize();
        }, 100, 788, 880, 118, 16, 32);

        const plate = frame(root, FrameStyle.GameTeal, 30, 'Prize').place(100, 968, 880, 154);
        icon(plate, 'coin').place(184, 15, 124, 124);
        this.prize = label(plate, '', 64, Theme.goldLight, true, Align.Left, 'Amount').place(326, 0, 450, 154).fit(Fit.Over);
        this.refreshPrize();
        gameButton(root, 'Find Match', FrameStyle.GameGreen, () => this.play(), 56).place(100, 1180, 880, 142);
    }

    private refreshPrize(): void {
        const { fee, players } = OnlineSetupScreen;
        this.prize.text = fee === 0 ? 'Just for fun' : 'Win: ' + commas(fee * firstPrize(this.variant, players));
    }

    private play(): void {
        const { fee } = OnlineSetupScreen;
        if (Profile.data.coins < fee) {
            notEnoughCoins(this.router, fee);
            return;
        }
        const players = this.variant === GameVariant.Team ? 4 : OnlineSetupScreen.players;
        this.router.show(() => new MatchmakingScreen(this.variant, players, fee), true);
    }
}

/** Finding Players (Figma 3.4). Bots fill empty seats after a short wait. */
export class MatchmakingScreen extends UiScreen {
    private status!: Txt;
    private elapsed!: Txt;
    private spinner!: Img;
    private t = 0;
    private found = false;
    private searching = false;
    /** The server has confirmed the search. */
    private queued = false;
    private askedAt = 0;
    private waiting = 1;
    private readonly seats: SeatAvatar[] = [];
    private readonly players: number;

    constructor(private readonly variant: GameVariant, players: number, private readonly fee: number) {
        super();
        this.players = variant === GameVariant.Team ? 4 : players;
    }

    build(): void {
        const { root } = this;
        header(root, this.router, 'Finding Players', this.cancel);
        frame(root, FrameStyle.GameTeal, 160, 'Orbit').place(380, 458, 320, 320);
        this.spinner = icon(root, 'dice', 'Dice').place(418, 496, 244, 244);
        this.status = label(root, '', 44, Theme.ivory, true, Align.Center, 'Status').place(90, 800, 900, 72);
        const colors = seatsFor(this.players, this.variant);
        const left = 540 - (colors.length * 212 - 52) / 2;
        colors.forEach((color, i) => {
            const face = avatarPath(i === 0 ? Profile.data.avatar : 1 + (i * 7) % 24);
            this.seats.push(seatAvatar(root, color, face, 'Seat_' + i).place(left + i * 212, 898, 160, 160));
        });
        this.elapsed = label(root, '0:00', 54, Theme.goldLight, true, Align.Center, 'Timer').place(90, 1078, 900, 84);
        // It sits where Find Match was, so a double tap there must not cancel the search.
        gameButton(root, 'Cancel', FrameStyle.GameRed, () => { if (this.t > 0.8) this.cancel(); }, 44).place(100, 1204, 880, 116);
        this.updateStatus();
    }

    private updateStatus(): void {
        this.status.text = `Searching for players... (${this.waiting}/${this.players})`;
        this.seats.forEach((s, i) => { s.alpha = i < this.waiting ? 1 : 0.25; });
    }

    onShow(): void {
        OnlineClient.messageReceived.on(this.onMessage);
        OnlineClient.connectionChanged.on(this.onConnection);
        OnlineClient.ensureConnected(this.search);
    }

    onHide(): void {
        OnlineClient.messageReceived.off(this.onMessage);
        OnlineClient.connectionChanged.off(this.onConnection);
        // Leaving this page always ends the search, so no match starts behind another page.
        if (this.found) return;
        OnlineClient.clearPending();
        if (OnlineClient.isReady) OnlineClient.cancelQueue();
    }

    private readonly search = (): void => {
        if (this.router.current !== this) return;
        this.searching = true;
        this.queued = false;
        this.askedAt = this.t;
        this.updateStatus();
        OnlineClient.queue(this.variant, this.players, this.fee);
    };

    /** The server forgets our search when the connection drops: ask again. */
    private readonly onConnection = (connected: boolean): void => {
        if (connected && this.searching) this.search();
    };

    onBack(): boolean {
        this.cancel();
        return true;
    }

    private readonly cancel = (): void => {
        if (!this.found) this.router.back();
    };

    private readonly onMessage = (m: ServerMessage): void => {
        if (m.t === 'queued') {
            this.queued = true;
            this.waiting = Math.max(1, Math.min(this.players, m.waiting));
            this.updateStatus();
        } else if (m.t === 'matchStart') this.found = true;
        else if (m.t === 'error' && m.code !== 'bad_token') {
            if (m.code === 'no_coins') notEnoughCoins(this.router, this.fee);
            else this.router.info('Match cancelled', m.message, 'Back to Lobby', () => this.router.showHome(), 'coin');
        }
    };

    tick(dt: number): void {
        this.t += dt;
        this.spinner.angle = -this.t * 160;
        const s = Math.floor(this.t);
        this.elapsed.text = `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
        // Empty seats flick through faces while we wait.
        if (!this.found) {
            for (let i = this.waiting; i < this.seats.length; i++) this.seats[i].picture.show(avatarPath(1 + (Math.floor(this.t * 6) + i * 7) % 24));
        }
        const lost = OnlineClient.isReady ? !this.queued && this.t - this.askedAt > 12 : this.t > 12;
        if (!this.found && lost) {
            this.found = true;
            OnlineClient.clearPending();
            this.router.info('Connection lost', '', 'Retry', () => {
                this.found = false;
                this.t = this.askedAt = 0;
                this.searching = false;
                OnlineClient.clearPending();
                OnlineClient.reconnect();
                OnlineClient.ensureConnected(this.search);
            }, 'wifi_off');
        }
    }
}
