import { Profile } from '../app/profile';
import { Align, El } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, UiScreen } from '../ui/router';
import { Theme, hex } from '../ui/theme';
import { box, dropArrow, frame, gameButton, icon, image, label, node } from '../ui/ui';
import { header, sheet, toggle } from './widgets';

const VERSION = 'v1.0.0';

/** Settings (Figma 12.1): sound, vibration, chat, language and help links. */
export class SettingsScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Settings');
        buildToggles(root);
        const language = gameButton(root, `Language        ${Profile.data.language}`, FrameStyle.GameWhite,
            () => router.show(() => new LanguageScreen(), true), 36, false).place(100, 876, 880, 102);
        dropArrow(language);
        this.link('How to Play', 100, 1002, () => router.show(() => new HowToPlayScreen(), true));
        this.link('Help & Support', 546, 1002, () => router.info('Help & Support',
            'Stuck in a game? Use the menu to leave, or wait: a bot plays for anyone who drops out.', 'OK', null, 'help'));
        this.link('Privacy Policy', 100, 1126, () => router.info('Privacy Policy',
            'Your profile lives on this device. Online play shares your name and avatar with your table.', 'OK', null, 'privacy'));
        this.link('Terms of Service', 546, 1126, () => router.info('Terms of Service',
            'Coins and gems have no cash value. Play fair: bots take over for players who leave.', 'OK', null, 'terms'));
        label(root, VERSION, 30, Theme.ivory, false, Align.Center, 'Version').place(90, 1254, 900, 70);
    }

    private link(text: string, x: number, y: number, onTap: () => void): void {
        gameButton(this.root, text, FrameStyle.GameMenu, onTap, 34, false).place(x, y, 432, 108);
    }
}

/** The four switches, at their Figma rows. */
function buildToggles(parent: El, top = 442): void {
    const rows: [string, string, 'music' | 'sound' | 'vibration' | 'chat'][] = [
        ['music', 'Music', 'music'], ['sound_on', 'Sound FX', 'sound'], ['vibration', 'Vibration', 'vibration'], ['emoji', 'Chat & Emojis', 'chat'],
    ];
    rows.forEach(([art, text, key], i) => {
        const y = top + i * 105;
        icon(parent, art, 'Icon_' + text).place(100, y, 96, 96);
        label(parent, text, 38, Theme.ivory, false, Align.Left, 'Label_' + text).place(224, y, 464, 96);
        toggle(parent, text, Profile.data[key], on => {
            Profile.data[key] = on;
            Profile.save();
        }).place(758, y, 208, 96);
    });
}

/** In-game settings: the same switches over the board. */
export function openSettings(router: Router): void {
    const layer = router.openPopup('Settings');
    sheet(layer, 'Settings', () => router.closePopup(layer));
    buildToggles(layer);
    gameButton(layer, 'Done', FrameStyle.GameGreen, () => router.closePopup(layer), 44).place(100, 1192, 880, 116);
}

/** Language (Figma 12.3). */
export class LanguageScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Language');
        ['English', 'Bangla', 'Hindi', 'Arabic', 'Spanish', 'French'].forEach((language, i) => {
            const chosen = Profile.data.language === language;
            const button = gameButton(root, language, chosen ? FrameStyle.GameGreen : FrameStyle.GameWhite, () => {
                Profile.data.language = language;
                Profile.save();
                if (language !== 'English') router.toast('Translations are on the way. Text stays in English for now.', 2.6);
                router.back();
            }, 44).place(100, 454 + i * 146, 880, 116);
            if (chosen) icon(button, 'check').place(754, 10, 96, 96);
        });
    }
}

const TITLES = ['Roll a 6 to leave home', 'Move around the board', 'Land on others to capture', 'Get all 4 pawns home to win', 'Star cells are safe'];
const LAST = TITLES.length - 1;

/** One of the five How to Play pages (Figma 12.2), with its dots and button, in stage coordinates. */
function buildPage(art: El, page: number, next: () => void): void {
    if (page === 0) image(art, 'art/dice/dice_classic_6', 'Dice').place(370, 506, 340, 340);
    else if (page === 1) image(art, 'art/board/' + Profile.data.board, 'Board').place(327, 458, 426, 426);
    else if (page === 2) {
        image(art, 'art/pawns/piece_red', 'Red').place(242, 580, 176, 220);
        image(art, 'art/pawns/piece_yellow', 'Yellow').place(640, 580, 176, 220);
        const pow = frame(art, FrameStyle.GameRed, 30, 'Pow').place(380, 498, 320, 130);
        label(pow, 'POW!', 60, Theme.ivory, true, Align.Center, 'Text').stretch();
    } else if (page === 3) icon(art, 'trophy').place(339, 466, 402, 402);
    else image(art, 'art/ui/controls/star_gold', 'Star').place(422, 470, 236, 236);

    label(art, TITLES[page], 52, Theme.goldLight, true, Align.Center, 'Title').place(90, page === LAST ? 732 : 904, 900, 106);
    if (page === LAST) {
        label(art, 'Quick: Start on the track. First to 2 home wins.', 34, Theme.ivory, false, Align.Center, 'Quick').place(90, 846, 900, 90);
        label(art, 'Team: Both partners must bring all 8 pawns home.', 34, Theme.ivory, false, Align.Center, 'Team').place(90, 948, 900, 100);
    }
    TITLES.forEach((_, i) => box(art, i === page ? Theme.goldLight : hex('529091'), 12, 'Dot_' + i).place(430 + i * 50, 1100, 24, 24));
    gameButton(art, page === LAST ? "Let's play" : 'Next', FrameStyle.GameGreen, next, 44).place(100, 1192, 880, 116);
}

/** How to Play as a screen (from the lobby and settings). */
export class HowToPlayScreen extends UiScreen {
    private page = 0;
    private content!: El;

    build(): void {
        header(this.root, this.router, 'How to Play', () => this.turn(-1));
        this.content = node(this.root, 'Page').place(0, 0, 1080, 1440);
        this.turn(0);
    }

    private turn(by: number): void {
        const page = this.page + by;
        if (page < 0 || page > LAST) {
            this.router.back();
            return;
        }
        this.page = page;
        this.content.clear();
        buildPage(this.content, page, () => this.turn(1));
    }
}

/** How to Play over the board (from the pause menu) or the lobby. */
export function openHowToPlay(router: Router): void {
    let page = 0;
    const layer = router.openPopup('HowToPlay');
    const turn = (by: number): void => {
        page += by;
        if (page < 0 || page > LAST) {
            router.closePopup(layer);
            return;
        }
        content.clear();
        buildPage(content, page, () => turn(1));
    };
    sheet(layer, 'How to Play', () => turn(-1));
    const content = node(layer, 'Page').place(0, 0, 1080, 1440);
    turn(0);
}
