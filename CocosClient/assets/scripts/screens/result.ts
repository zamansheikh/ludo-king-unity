import { Sound } from '../app/audio';
import { CatalogItem, fullTitle, previewOf, rarity } from '../app/catalog';
import { MatchMode, MatchSetup } from '../app/match-setup';
import { Profile, XP_PER_LEVEL } from '../app/profile';
import { commas } from '../core/format';
import { GameVariant, PlayerColor } from '../core/ludo-types';
import { Align, El, Fit } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, UiScreen } from '../ui/router';
import { Theme } from '../ui/theme';
import { Ease, Tween, pop } from '../ui/tween';
import { box, frame, gameButton, icon, image, label, node, seatAvatar } from '../ui/ui';
import { GameScreen } from './game';
import { nav } from './nav';
import { MatchmakingScreen, notEnoughCoins } from './online-setup';
import { header, progressBar, sheet } from './widgets';

export interface MatchResult {
    /** Best first. */
    ranking: PlayerColor[];
    /** Coins won, by colour. */
    rewards: { [color: number]: number };
    xp: number;
    /** Everyone else walked out. */
    deserted: boolean;
}

// Place 1, 2 and 3: x, top, height and look of each step.
const STEPS: [number, number, number, FrameStyle][] = [
    [400, 558, 258, FrameStyle.PodiumGold], [108, 602, 214, FrameStyle.PodiumSilver], [692, 646, 170, FrameStyle.PodiumBronze],
];

/**
 * Match result (Figma 8.1 You Won, 8.2 Final Standings, 8.3 You Lost, 8.6
 * Opponents left). Two-seat games get the big win/lose card; bigger tables get
 * the podium.
 */
export class ResultScreen extends UiScreen {
    constructor(private readonly setup: MatchSetup, private readonly result: MatchResult) { super(); }

    private get won(): boolean {
        const { ranking } = this.result;
        const { mode, variant, viewColor } = this.setup;
        if (ranking.length === 0 || mode === MatchMode.Local) return false;
        return ranking[0] === viewColor || (variant === GameVariant.Team && ranking[1] === viewColor);
    }

    private get podium(): boolean {
        return this.setup.mode === MatchMode.Local || (this.result.ranking.length > 2 && this.setup.variant !== GameVariant.Team);
    }

    private get myCoins(): number { return this.result.rewards[this.setup.viewColor] || 0; }

    build(): void {
        header(this.root, this.router, this.podium ? 'Final Standings' : this.won ? 'You Won!' : 'You Lost', this.home);
        if (this.podium) this.buildPodium();
        else if (this.won) this.buildWin();
        else this.buildLoss();
    }

    // 8.1 and 8.6
    private buildWin(): void {
        const { root } = this;
        const { deserted, xp } = this.result;
        confetti(root);
        pop(icon(root, 'trophy', 'Trophy').place(372, 504, 336, 336), 0.5);
        icon(root, 'crown', 'Crown').place(469, 440, 142, 142);
        if (deserted) label(root, 'Your opponents left the game', 40, Theme.ivory, true, Align.Center, 'Deserted').place(80, 836, 920, 68);
        const coins = this.myCoins;
        label(root, coins > 0 ? '+' + commas(coins) : 'Well played!', 62, Theme.goldLight, true, Align.Center, 'Coins').place(90, deserted ? 902 : 858, 900, 96);
        label(root, `+${xp} EXP`, 42, Theme.ivory, true, Align.Center, 'Exp').place(90, deserted ? 992 : 962, 900, 82);
        this.expBar();
        this.buttons('Play Again');
    }

    // 8.3
    private buildLoss(): void {
        const me = this.setup.seat(this.setup.viewColor);
        seatAvatar(this.root, me.color, me.picture).place(372, 504, 336, 336);
        label(this.root, 'Better luck next time!', 62, Theme.goldLight, true, Align.Center, 'Headline').place(90, 858, 900, 96);
        label(this.root, `+${this.result.xp} EXP`, 42, Theme.ivory, true, Align.Center, 'Exp').place(90, 962, 900, 82);
        this.expBar();
        this.buttons('Rematch');
    }

    // 8.2
    private buildPodium(): void {
        const { root, setup } = this;
        const { ranking, rewards, xp } = this.result;
        const coinsOf = (c: PlayerColor): string => commas(rewards[c] || 0);
        ranking.slice(0, 3).forEach((color, i) => {
            const seat = setup.seat(color);
            const [x, top, h, style] = STEPS[i];
            const block = frame(root, style, 30, 'Place' + (i + 1)).place(x, top, 278, h);
            label(block, `${i + 1} \u2022 ${seat.name}`, 36, Theme.ivory, false, Align.Center, 'Name').place(8, 46, 262, 58).fit(Fit.Shrink);
            label(block, coinsOf(color), 38, Theme.ivory, false, Align.Center, 'Coins').place(0, 108, 278, 50);
            seatAvatar(root, color, seat.picture, 'Avatar' + (i + 1)).place(x + 66, top - 102, 146, 146);
        });
        if (ranking.length > 3) {
            const seat = setup.seat(ranking[3]);
            const row = frame(root, FrameStyle.GameTeal, 30, 'Place4').place(96, 832, 888, 118);
            seatAvatar(row, seat.color, seat.picture).place(16, 12, 94, 94);
            label(row, '4   ' + seat.name, 36, Theme.ivory, false, Align.Left, 'Name').place(134, 8, 690, 64);
            label(row, coinsOf(seat.color) + ' coins', 30, Theme.goldLight, false, Align.Left, 'Coins').place(134, 59, 666, 50);
        }
        if (setup.mode !== MatchMode.Local) {
            const text = this.myCoins > 0 ? `+${commas(this.myCoins)}     \u2022     +${xp} EXP` : `+${xp} EXP`;
            label(root, text, 54, Theme.goldLight, true, Align.Center, 'Rewards').place(90, 988, 900, 100);
        }
        this.buttons('Play Again');
    }

    private expBar(): void {
        const bar = progressBar(this.root, 178, 1094, 724, 26);
        const target = Profile.levelProgress;
        Tween.run(bar.track, 'fill', 0.8, Ease.OutQuad, t => bar.set(target * t));
    }

    private buttons(again: string): void {
        gameButton(this.root, again, FrameStyle.GameGreen, () => this.playAgain()).place(100, 1194, 428, 120);
        gameButton(this.root, 'Back to Lobby', FrameStyle.GameWhite, this.home).place(552, 1194, 428, 120);
    }

    onShow(): void {
        Sound.play(this.won || this.setup.mode === MatchMode.Local ? 'win' : 'lose');
        if (this.myCoins > 0) Tween.delay(0.6, () => Sound.play('coins'));
        const { xp } = this.result;
        const before = 1 + Math.floor(Math.max(0, Profile.data.xp - xp) / XP_PER_LEVEL);
        if (xp > 0 && Profile.level > before) {
            const level = Profile.level;
            Tween.delay(1.4, () => { if (this.router.current === this) openLevelUp(this.router, level); });
        }
    }

    onBack(): boolean {
        this.home();
        return true;
    }

    private readonly home = (): void => this.router.showHome();

    private playAgain(): void {
        const { router, setup } = this;
        switch (setup.mode) {
            case MatchMode.Online:
                if (Profile.data.coins < setup.fee) {
                    notEnoughCoins(router, setup.fee);
                    return;
                }
                router.showHome();
                router.show(() => new MatchmakingScreen(setup.variant, setup.seats.length, setup.fee), true);
                break;
            case MatchMode.Friends:
                router.showHome();
                nav.friends(router);
                break;
            default: {
                const again = new MatchSetup(setup.mode, setup.viewColor);
                again.variant = setup.variant;
                again.seats = setup.seats;
                router.show(() => new GameScreen(again));
            }
        }
    }
}

// x, y, width, height
const CONFETTI = [
    [128, 456, 14, 30], [439, 537, 28, 33], [750, 621, 33, 24], [238, 703, 32, 20], [542, 435, 31, 31], [849, 523, 19, 32],
    [329, 617, 25, 33], [632, 717, 33, 28], [126, 476, 30, 15], [443, 565, 32, 29], [768, 654, 23, 33], [269, 740, 21, 32],
    [580, 476, 32, 30], [891, 561, 32, 18], [376, 638, 33, 26], [681, 720, 27, 33], [168, 466, 16, 31], [465, 561, 30, 32],
    [773, 665, 33, 23], [268, 763, 33, 22], [589, 506, 30, 32], [916, 595, 17, 31], [410, 677, 26, 33], [721, 761, 33, 26],
];

/** Figma confetti: 24 rounded bits in the four seat colours. */
export function confetti(parent: El): void {
    const layer = node(parent, 'Confetti').stretch();
    const colors = [Theme.red, Theme.green, Theme.yellow, Theme.blue];
    CONFETTI.forEach(([x, y, w, h], i) => { box(layer, colors[i % 4], 8, 'Bit').place(x, y, w, h).angle = (i * 37) % 60 - 30; });
}

const LEVEL_REWARD = 500;

/** Level Up (Figma 8.4): coins for every new level. */
export function openLevelUp(router: Router, level: number): void {
    Profile.addCoins(LEVEL_REWARD);
    const unlocked = Profile.unlockLevelItems();
    Sound.play('win');
    const layer = router.openPopup('LevelUp');
    sheet(layer, 'Level Up', () => router.closePopup(layer));
    confetti(layer);
    pop(icon(layer, 'exp').place(372, 504, 336, 336), 0.5);
    label(layer, 'Level ' + level, 62, Theme.goldLight, true, Align.Center, 'Level').place(90, 858, 900, 96);
    const items = unlocked.length > 0 ? '   \u2022   ' + unlocked.map(fullTitle).join(' and ') + ' unlocked' : '';
    label(layer, `+${LEVEL_REWARD} coins${items}`, unlocked.length > 1 ? 34 : 42, Theme.ivory, true, Align.Center, 'Reward').place(90, 962, 900, 82);
    gameButton(layer, 'Continue', FrameStyle.GameGreen, () => router.closePopup(layer), 44).place(100, 1188, 880, 116);
}

/** New Item (Figma 8.5): shown after buying or unlocking a cosmetic. */
export function openNewItem(router: Router, item: CatalogItem, onClose: () => void = () => { /* nothing more */ }): void {
    Sound.play('win');
    const layer = router.openPopup('NewItem');
    const close = (): void => {
        router.closePopup(layer);
        onClose();
    };
    sheet(layer, 'New Item', close);
    confetti(layer);
    pop(image(layer, previewOf(item), 'Item').place(372, 504, 336, 336), 0.5);
    label(layer, fullTitle(item), 62, Theme.goldLight, true, Align.Center, 'Title').place(90, 858, 900, 96);
    label(layer, rarity(item), 42, Theme.ivory, true, Align.Center, 'Rarity').place(90, 962, 900, 82);
    gameButton(layer, 'Equip', FrameStyle.GameGreen, () => {
        Profile.equip(item);
        close();
    }).place(100, 1194, 428, 120);
    gameButton(layer, 'Later', FrameStyle.GameWhite, close).place(552, 1194, 428, 120);
}
