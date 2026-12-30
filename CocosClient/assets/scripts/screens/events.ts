import { Sound } from '../app/audio';
import { findItem } from '../app/catalog';
import { DAILY_COINS, DAILY_DAY7_GEMS, EVENT_GOAL, Profile } from '../app/profile';
import { commas } from '../core/format';
import { LeaderboardEntry, LeaderboardResponse, getLeaderboard } from '../net/api-client';
import { WebBridge } from '../net/web-bridge';
import { PlayerColor } from '../core/ludo-types';
import { Align, El, Fit, Frame, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, ToastKind, UiScreen } from '../ui/router';
import { avatarPath } from '../ui/sprites';
import { Theme, hex } from '../ui/theme';
import { pop } from '../ui/tween';
import { avatarCircle, box, fadeContents, frame, gameButton, icon, image, label, node, seatAvatar } from '../ui/ui';
import { nav } from './nav';
import { openNewItem } from './result';
import { choice, header, progressBar, sheet } from './widgets';

/** Events (Figma 11.2): daily rewards, the weekly special event and tournaments. */
export class EventsScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Events');
        Profile.rollEventWeek();

        const can = Profile.canClaimDaily;
        const daily = this.card('Daily Rewards', 'gift', 472);
        const day = can ? Profile.nextDailyIndex + 1 : Profile.data.dailyStreak;
        label(daily, 'Day ' + Math.max(1, day), 30, Theme.goldLight, false, Align.Left, 'Detail').place(244, 114, 448, 96);
        gameButton(daily, can ? 'Claim' : 'Open', can ? FrameStyle.GameGreen : FrameStyle.GameMenu, () => openDailyReward(router), 34).place(650, 66, 218, 96);

        const special = this.card('Special Event', 'dice', 752);
        const wins = Math.min(EVENT_GOAL, Profile.data.eventWins);
        label(special, `${wins} / ${EVENT_GOAL} games`, 30, Theme.goldLight, false, Align.Left, 'Detail').place(244, 106, 448, 64);
        progressBar(special, 252, 184, 322, 26, 3).set(Math.max(0.07, wins / EVENT_GOAL));
        gameButton(special, 'View', FrameStyle.GameGreen, () => router.show(() => new SpecialEventScreen(), true), 34).place(650, 66, 218, 96);

        const tournament = this.card('Tournament', 'lock', 1032);
        label(tournament, 'Coming soon', 30, Theme.goldLight, false, Align.Left, 'Detail').place(244, 114, 628, 96);
        fadeContents(tournament, 0.65);
    }

    private card(title: string, iconName: string, y: number): Frame {
        const card = frame(this.root, FrameStyle.GameTeal, 30, title).place(96, y, 888, 228);
        icon(card, iconName).place(16, 12, 204, 204);
        label(card, title, 36, Theme.ivory, false, Align.Left, 'Title').place(244, 8, 460, 123);
        return card;
    }
}

const PRIZE = 'dice_golden';
const COINS_IF_OWNED = 2000;

/** Special Event (Figma 11.3): win five online games this week for the Golden Dice. */
export class SpecialEventScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Special Event');
        Profile.rollEventWeek();
        pop(image(root, 'art/dice/dice_golden_6', 'Dice').place(386, 494, 308, 308), 0.5);
        label(root, 'Win 5 games to earn the Golden Dice', 44, Theme.ivory, true, Align.Center, 'Goal').place(90, 838, 900, 106);
        const wins = Math.min(EVENT_GOAL, Profile.data.eventWins);
        progressBar(root, 164, 984, 752, 26).set(Math.max(0.03, wins / EVENT_GOAL));
        const hours = Math.floor(Profile.eventMsLeft / 3600000);
        label(root, `${wins} / ${EVENT_GOAL}     \u2022     ${Math.floor(hours / 24)}d ${hours % 24}h`, 46, Theme.goldLight, true, Align.Center, 'Status').place(90, 1042, 900, 82);

        const claimed = Profile.data.eventClaimed;
        const done = wins >= EVENT_GOAL;
        const text = claimed ? 'Claimed - see you next week' : done ? 'Claim Golden Dice' : 'Play Online';
        gameButton(root, text, claimed ? FrameStyle.GameDisabled : FrameStyle.GameGreen, claimed ? null : () => {
            if (done) this.claim();
            else nav.online(router);
        }, 44).place(100, 1192, 880, 116);
    }

    private claim(): void {
        const { router } = this;
        const again = (): void => router.replace(() => new SpecialEventScreen());
        Profile.data.eventClaimed = true;
        if (Profile.owns(PRIZE)) {
            Profile.addCoins(COINS_IF_OWNED);
            Sound.play('coins');
            router.toast(`+${commas(COINS_IF_OWNED)} coins!`, 2, ToastKind.Success);
            again();
            return;
        }
        Profile.grant(PRIZE);
        openNewItem(router, findItem(PRIZE)!, again);
    }
}

/** Daily Rewards (Figma 11.4): a week of coins with a chest on day 7. */
export function openDailyReward(router: Router): void {
    const layer = router.openPopup('Daily');
    const close = (): void => router.closePopup(layer);
    sheet(layer, 'Daily Rewards', close);
    const can = Profile.canClaimDaily;
    const today = can ? Profile.nextDailyIndex : Math.max(0, Profile.data.dailyStreak - 1);
    for (let i = 0; i < 7; i++) {
        const claimed = can ? i < today : i <= today;
        const cell = frame(layer, FrameStyle.GameTeal, 30, 'Day' + (i + 1)).place(94 + i * 128, 476, 122, 186);
        icon(cell, claimed ? 'check' : i === 6 ? 'chest' : 'coin').place(11, 16, 100, 100);
        label(cell, 'Day ' + (i + 1), 28, Theme.ivory, false, Align.Center, 'Label').place(0, 120, 122, 54);
        if (i > today) fadeContents(cell, 0.5);
    }
    pop(icon(layer, today === 6 ? 'chest' : 'coin', 'Reward').place(352, 702, 376, 376), 0.5);
    const reward = commas(DAILY_COINS[today]) + ' coins' + (today === 6 ? `  +  ${DAILY_DAY7_GEMS} gems` : '');
    label(layer, `Day ${today + 1}   \u2022   ${reward}`, 48, Theme.goldLight, true, Align.Center, 'Day').place(90, 1090, 900, 66);
    gameButton(layer, can ? 'Claim Reward' : 'Come back tomorrow', can ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () => {
        close();
        const coins = Profile.claimDaily();
        if (!coins) return;
        Sound.play('coins');
        router.toast(`+${commas(coins)} coins!`, 2, ToastKind.Success);
        if (router.current instanceof EventsScreen) router.replace(() => new EventsScreen());
    }, 44).place(100, 1196, 880, 116);
}

const PERIODS: [string, string, string][] = [['Daily', 'daily', 'No wins yet today'], ['Weekly', 'weekly', 'No wins yet this week'], ['All-time', 'all', 'No wins yet']];
const SCOPES: [string, string][] = [['Friends', 'friends'], ['Country', 'country'], ['Global', 'global']];
const COUNTRY = 1;

/** Podium steps: left, top, height, colour and avatar ring. */
const STEPS: [number, number, number, FrameStyle, PlayerColor][] = [
    [400, 776, 258, FrameStyle.PodiumGold, PlayerColor.Green],
    [108, 820, 214, FrameStyle.PodiumSilver, PlayerColor.Red],
    [692, 864, 170, FrameStyle.PodiumBronze, PlayerColor.Blue],
];

/** Leaderboard (Figma 11.1): scope tabs, podium, fourth place and your row. */
export class LeaderboardScreen extends UiScreen {
    private board!: El;
    private status!: Txt;
    private period = 1;
    private scope = 2;
    private request = 0;

    build(): void {
        const { root } = this;
        header(root, this.router, 'Leaderboard');
        choice(root, 'Scope', SCOPES.map(s => s[0]), this.scope, i => {
            this.scope = i;
            this.refresh();
        }, 100, 446, 880, 96, 12, 35);
        choice(root, 'Period', PERIODS.map(p => p[0]), this.period, i => {
            this.period = i;
            this.refresh();
        }, 100, 558, 880, 96, 12, 35);
        this.board = node(root, 'Board').place(0, 0, 1080, 1440);
        this.status = label(root, '', 34, Theme.ivory, false, Align.Center, 'Status').place(90, 820, 900, 120);
    }

    onShow(): void { this.refresh(); }

    private refresh(): void {
        this.board.clear();
        this.status.text = '';
        this.skeleton();
        // Answers can arrive out of order when tabs are tapped quickly.
        const request = ++this.request;
        getLeaderboard(PERIODS[this.period][1], SCOPES[this.scope][1], res => {
            if (request === this.request && this.router.current === this) this.fill(res);
        });
    }

    /** Grey rows while the rankings load (Figma 13.8f). */
    private skeleton(): void {
        const grey = hex('5A8D8B');
        for (let i = 0; i < 4; i++) {
            const row = frame(this.board, FrameStyle.GameMenu, 30, 'Loading' + i).place(100, 690 + i * 142, 880, 122);
            box(row, grey, 46, 'Avatar').place(16, 15, 92, 92);
            box(row, grey, 17, 'Name').place(136, 26, 460, 34);
            box(row, grey, 11, 'Wins').place(136, 76, 250, 22);
        }
    }

    private fill(res: LeaderboardResponse | null): void {
        const { board, status } = this;
        board.clear();
        if (!res || !res.entries) {
            status.text = "Can't load the rankings right now.\nTap a tab to try again.";
            return;
        }
        const list = res.entries;
        if (list.length === 0) {
            status.text = PERIODS[this.period][2] + '\n' + (this.scope === COUNTRY && !WebBridge.param('country')
                ? 'Country rankings need your country from the app.' : 'Win an online match to take first place!');
        }
        list.slice(0, 3).forEach((e, i) => {
            const [x, top, h, style, ring] = STEPS[i];
            const block = frame(board, style, 30, 'Place' + (i + 1)).place(x, top, 278, h);
            label(block, `${i + 1} \u2022 ${e.name}`, 36, Theme.ivory, false, Align.Center, 'Name').place(8, 46, 262, 58).fit(Fit.Shrink);
            label(block, commas(e.wins), 38, Theme.ivory, false, Align.Center, 'Wins').place(0, 108, 278, 50);
            seatAvatar(board, ring, avatarPath(e.avatar), 'Avatar' + (i + 1)).place(x + 66, top - 102, 146, 146);
        });
        if (list.length > 3) this.row(list[3], 1056, 116, 92, 'Fourth');
        if (res.me && res.me.rank > 4) this.row(res.me, 1198, 124, 100, 'You');
    }

    private row(e: LeaderboardEntry, y: number, h: number, avatar: number, name: string): void {
        const row = frame(this.board, FrameStyle.GameTeal, 30, name).place(96, y, 888, h);
        avatarCircle(row, e.avatar).place(16, 12, avatar, avatar);
        const x = 48 + avatar;
        label(row, `${e.rank}   ${e.you ? 'You' : e.name}`, 36, Theme.ivory, false, Align.Left, 'Name').place(x, 8, 690, 63);
        label(row, `${commas(e.wins)} ${e.wins === 1 ? 'win' : 'wins'}`, 30, Theme.goldLight, false, Align.Left, 'Wins').place(x, h - 60, 666, 50);
    }
}
