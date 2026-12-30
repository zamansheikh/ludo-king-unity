// JSON shapes of the realtime protocol. One superset covers every server
// message; fields a message doesn't carry get these defaults.

export interface SeatInfo { color: number; id: string; name: string; avatar: number; frame: string; level: number; winRate: number; bot: boolean }
export interface MemberInfo { id: string; name: string; avatar: number; frame: string; level: number }

export interface FriendInfo {
    id: string; name: string; avatar: number; level: number;
    /** online, playing or offline for friends; request, sent or suggested for others. */
    status: string;
}

export interface StateInfo { steps: number[]; current: number; phase: number; lastRoll: number; sixStreak: number; finished: number[]; left: number[] }

export class ServerMessage {
    t = '';

    // welcome / gameOver
    playerId = '';
    coins = 0;
    gems = 0;
    inMatch = false;

    // queued / room / matchStart
    variant = 0;
    players = 0;
    fee = 0;
    waiting = 0;
    fillSeconds = 0;
    code = '';
    hostId = '';
    members: MemberInfo[] = [];
    matchId = '';
    pot = 0;
    prize = 0;
    room = false;
    resumed = false;
    seats: SeatInfo[] = [];
    you = 0;
    turnSeconds = 0;
    state: StateInfo | null = null;

    // turn / rolled / moved
    color = 0;
    phase = 0;
    movable: number[] = [];
    seconds = 0;
    remaining = 0;
    value = 0;
    turnLost = false;
    noMoves = false;
    pawn = 0;
    from = 0;
    to = 0;
    reachedHome = false;
    extraTurn = false;
    finished = false;
    gameOver = false;

    // seat / missed / emote
    bot = false;
    connected = false;
    missed = 0;
    id = '';

    // gameOver
    ranking: number[] = [];
    rewards: { color: number; coins: number }[] = [];

    // friends / found / invite
    friends: FriendInfo[] = [];
    name = '';

    // error
    message = '';
}

/** Null when the text isn't a message. */
export function parseMessage(text: string): ServerMessage | null {
    try {
        const raw = JSON.parse(text);
        if (!raw || typeof raw.t !== 'string' || !raw.t) return null;
        const m = new ServerMessage();
        for (const key of Object.keys(raw)) if (raw[key] !== null && raw[key] !== undefined) (m as any)[key] = raw[key];
        return m;
    } catch (e) {
        return null;
    }
}
