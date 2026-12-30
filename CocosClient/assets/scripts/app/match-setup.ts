import { BotLevel, GameVariant, PlayerColor } from '../core/ludo-types';
import { ServerMessage } from '../net/net-messages';
import { avatarPath } from '../ui/sprites';
import { Profile } from './profile';

export enum MatchMode { VsComputer, Local, Online, Friends }

export enum SeatKind {
    /** Played on this device by a person. */
    LocalHuman,
    /** Played on this device by the bot brain. */
    Bot,
    /** Played elsewhere; moves arrive from the server. */
    Remote,
}

export class SeatSetup {
    color = PlayerColor.Red;
    kind = SeatKind.LocalHuman;
    name = '';
    /** The server's player id; empty in games on this device. */
    id = '';
    /** 0 when unknown (bots, guests on this device). */
    level = 0;
    winRate = 0;
    avatar = 1;
    frame = 'frame_gold';
    botLevel = BotLevel.Medium;
    isServerBot = false;

    constructor(values: Partial<SeatSetup>) { Object.assign(this, values); }

    get isBot(): boolean { return this.kind === SeatKind.Bot || this.isServerBot; }
    get botLevelName(): string { return ['Easy', 'Medium', 'Hard'][this.botLevel]; }

    get picture(): string {
        return this.kind === SeatKind.Bot ? 'art/avatars/bot_' + this.botLevelName.toLowerCase() : avatarPath(this.avatar);
    }
}

/** Everything needed to start a game screen. */
export class MatchSetup {
    variant = GameVariant.Classic;
    seats: SeatSetup[] = [];
    fee = 0;
    /** Coins the winner gets. */
    prize = 0;
    turnSeconds = 0;
    /** The server's matchStart message (seats and starting state). */
    start: ServerMessage | null = null;

    /** `viewColor` is drawn in the bottom-left corner: the local player's. */
    constructor(readonly mode: MatchMode, readonly viewColor = PlayerColor.Red) {}

    get isOnline(): boolean { return this.mode === MatchMode.Online || this.mode === MatchMode.Friends; }

    seat(c: PlayerColor): SeatSetup { return this.seats.filter(s => s.color === c)[0]; }

    static fromServer(start: ServerMessage): MatchSetup {
        const setup = new MatchSetup(start.room ? MatchMode.Friends : MatchMode.Online, start.you);
        setup.variant = start.variant;
        setup.fee = start.fee;
        setup.prize = start.prize;
        setup.turnSeconds = start.turnSeconds;
        setup.start = start;
        setup.seats = start.seats.map(s => new SeatSetup({
            color: s.color,
            kind: s.color === start.you ? SeatKind.LocalHuman : SeatKind.Remote,
            name: s.name,
            id: s.id || '',
            level: s.color === start.you ? Profile.level : s.level || 0,
            winRate: s.winRate || 0,
            avatar: s.avatar,
            frame: s.frame || 'frame_gold',
            isServerBot: !!s.bot,
        }));
        return setup;
    }
}
