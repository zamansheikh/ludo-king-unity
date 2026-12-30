import { MatchMode, MatchSetup, SeatKind, SeatSetup } from '../app/match-setup';
import { Profile } from '../app/profile';
import { BotLevel, GameVariant, PlayerColor, seatsFor } from '../core/ludo-types';
import { El, Img } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { UiScreen } from '../ui/router';
import { emblemPath } from '../ui/sprites';
import { TextField } from '../ui/text-field';
import { colorKey } from '../ui/theme';
import { frame, gameButton, icon, image, node } from '../ui/ui';
import { GameScreen } from './game';
import { VersusScreen } from './versus';
import { choice, header, section } from './widgets';

const COLORS = [PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow, PlayerColor.Blue];

/** A seat colour as its round emblem (Sun, Leaf, Star, Moon). */
function emblem(parent: El, color: PlayerColor, x: number, y: number, size: number, name = 'Emblem'): Img {
    // The art carries its drop shadow, so it is a little larger than the circle.
    const pad = (size * 7) / 148;
    return image(parent, emblemPath(colorKey(color)), name).place(x - pad, y - pad * 0.4, size + pad * 2, size + pad * 2);
}

/** Seats for `count` players with `mine` among them, turning the whole table when needed. */
function seatsWith(count: number, mine: PlayerColor): PlayerColor[] {
    const seats = seatsFor(count, GameVariant.Classic);
    return seats.indexOf(mine) >= 0 ? seats : seats.map(c => (c + mine - PlayerColor.Red + 4) % 4);
}

/** Vs Computer (Figma 2.3): bots, difficulty and your colour. */
export class BotSetupScreen extends UiScreen {
    // Remembered while the game runs, so coming back shows the last choice.
    private static bots = 2;
    private static level = BotLevel.Medium;
    private static color = PlayerColor.Red;
    private check!: Img;

    build(): void {
        const S = BotSetupScreen;
        const { root, router } = this;
        header(root, router, 'Vs Computer');
        section(root, 'Number of bots', 100, 434);
        choice(root, 'Bots', ['1', '2', '3'], S.bots - 1, i => { S.bots = i + 1; }, 100, 504, 880, 118);
        section(root, 'Difficulty', 100, 644);
        choice(root, 'Difficulty', ['Easy', 'Medium', 'Hard'], S.level, i => { S.level = i; }, 100, 724, 880, 118);
        // One, two and three stars under the difficulties.
        for (let d = 0; d < 3; d++) {
            const middle = 100 + d * 298.5 + 141.5;
            for (let k = 0; k <= d; k++) image(root, 'art/ui/controls/star_gold', `Star_${d}_${k}`).place(middle - (d + 1) * 18 + k * 36, 826, 36, 36);
        }

        section(root, 'Choose your colour', 100, 894);
        COLORS.forEach((color, c) => emblem(root, color, 128 + c * 224, 980, 148, 'Colour_' + colorKey(color)).tap(() => {
            S.color = color;
            this.placeCheck();
        }));
        this.check = icon(root, 'check', 'Chosen');
        this.placeCheck();
        gameButton(root, 'Start Game', FrameStyle.GameGreen, () => this.play(), 56).place(100, 1180, 880, 142);
    }

    private placeCheck(): void {
        this.check.place(220 + COLORS.indexOf(BotSetupScreen.color) * 224, 1068, 66, 66);
    }

    private play(): void {
        const { bots, level, color: mine } = BotSetupScreen;
        const setup = new MatchSetup(MatchMode.VsComputer, mine);
        const d = Profile.data;
        let b = 0;
        for (const color of seatsWith(bots + 1, mine)) {
            if (color === mine) setup.seats.push(new SeatSetup({ color, name: d.name, avatar: d.avatar, frame: d.frame, level: Profile.level }));
            else {
                b++;
                setup.seats.push(new SeatSetup({
                    color, kind: SeatKind.Bot, botLevel: level, name: 'Bot ' + b, frame: ['frame_ruby', 'frame_emerald', 'frame_sapphire'][b % 3],
                }));
            }
        }
        this.router.show(() => new VersusScreen(setup));
    }
}

interface LocalSeat { name: string; bot: boolean }

const DEFAULT_NAMES = ['', 'Mira', 'Leo', 'Noor'];

/** Local Multiplayer (Figma 2.4): up to four seats, each human or bot, on one device. */
export class LocalSetupScreen extends UiScreen {
    // Remembered while the game runs, so a second game keeps the same names.
    private static readonly seats: LocalSeat[] = [];
    private list!: El;

    build(): void {
        const { seats } = LocalSetupScreen;
        header(this.root, this.router, 'Local Multiplayer');
        if (seats.length === 0) seats.push({ name: Profile.data.name, bot: false }, { name: DEFAULT_NAMES[1], bot: false });
        this.list = node(this.root, 'Seats').place(0, 0, 1080, 1440);
        this.rebuild();
        gameButton(this.root, 'Start Game', FrameStyle.GameGreen, () => this.play(), 56).place(100, 1180, 880, 142);
    }

    private rebuild(): void {
        const { seats } = LocalSetupScreen;
        const { list } = this;
        list.clear();
        const colors = seatsFor(seats.length, GameVariant.Classic);
        const setBot = (seat: LocalSeat, bot: boolean): void => {
            seat.bot = bot;
            this.rebuild();
        };
        seats.forEach((seat, i) => {
            const row = frame(list, FrameStyle.GameTeal, 30, 'Seat_' + (i + 1)).place(100, 468 + i * 180, 880, 154);
            emblem(row, colors[i], 20, 20, 114);
            const field = new TextField(row, seat.name, { size: 42 }, text => {
                seat.name = text.trim() || seat.name;
                field.set(seat.name);
            }, 'Name').place(158, 0, 218, 154);
            icon(row, 'edit').place(380, 29, 96, 96).tap(() => field.edit());
            gameButton(row, 'Human', seat.bot ? FrameStyle.GameMenu : FrameStyle.GameGreen, () => setBot(seat, false), 34, false).place(498, 24, 206, 106);
            gameButton(row, 'Bot', seat.bot ? FrameStyle.GameGreen : FrameStyle.GameMenu, () => {
                if (i === 0) this.router.toast('Player 1 plays on this device', 2);
                else setBot(seat, true);
            }, 34, false).place(714, 24, 142, 106);
        });
        const n = seats.length;
        if (n < 4) {
            gameButton(list, '+  Add player', FrameStyle.GameWhite, () => {
                seats.push({ name: DEFAULT_NAMES[n], bot: false });
                this.rebuild();
            }).place(100, 468 + n * 180 - (n === 3 ? 18 : 0), 880, 110);
        }
        if (n > 2) {
            // A small cross on the last row removes that seat.
            gameButton(list, '\u00D7', FrameStyle.GameRed, () => {
                seats.pop();
                this.rebuild();
            }, 40).place(944, 468 + (n - 1) * 180 - 14, 56, 56);
        }
    }

    private play(): void {
        const { seats } = LocalSetupScreen;
        const setup = new MatchSetup(MatchMode.Local);
        setup.seats = seatsFor(seats.length, GameVariant.Classic).map((color, i) => {
            const { name, bot } = seats[i];
            return bot ? new SeatSetup({ color, kind: SeatKind.Bot, name, frame: 'frame_ruby' })
                : new SeatSetup({ color, name, avatar: i === 0 ? Profile.data.avatar : 1 + (i * 5) % 24 });
        });
        this.router.show(() => new GameScreen(setup));
    }
}
