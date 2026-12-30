import { GameVariant } from '../core/ludo-types';
import { Signal } from '../core/signal';
import { Profile } from '../app/profile';
import { ServerMessage, parseMessage } from './net-messages';
import { WebBridge } from './web-bridge';

interface SocketEvent { kind: 'open' | 'close' | 'message'; data?: string }

const MATCH_MESSAGES = ['turn', 'rolled', 'moved', 'emote', 'missed', 'seat', 'left', 'gameOver'];
const VARIANTS = ['classic', 'quick', 'team'];

/** Seconds without any answer to a ping before the connection counts as dead. */
const PING_TIMEOUT = 8;

const now = (): number => performance.now() / 1000;

/**
 * The realtime connection to the game server. Owns one socket, says hello
 * with the local profile, reconnects with back-off, and hands every server
 * message to listeners from `tick`, so nothing arrives in the middle of a frame.
 */
class Online {
    readonly messageReceived = new Signal<ServerMessage>();
    readonly connectionChanged = new Signal<boolean>();

    /**
     * Match messages that arrived while no game screen was listening (the VS
     * intro plays while the server already starts the first turn).
     */
    backlog: ServerMessage[] = [];

    /** Set by the game screen while it consumes match messages itself. */
    inMatchScreen = false;

    isReady = false;
    playerId = '';

    /** The friends room we are waiting in, or null. */
    room: ServerMessage | null = null;

    private stayConnected = false;
    private socket: WebSocket | null = null;
    private events: SocketEvent[] = [];
    private reconnectAt = -1;
    private backoff = 1;
    private pingAt = 0;
    /** When the unanswered ping went out, or -1. */
    private pingSentAt = -1;
    private onReady: (() => void)[] = [];

    /** Connect if needed, then run `onReady` once welcomed. */
    ensureConnected(onReady?: () => void): void {
        this.stayConnected = true;
        if (this.isReady) {
            if (onReady) onReady();
            return;
        }
        if (onReady) this.onReady.push(onReady);
        if (!this.socket) this.open();
    }

    /** Forget what was going to run after connecting; keeps trying to connect. */
    clearPending(): void { this.onReady = []; }

    disconnect(): void {
        this.stayConnected = false;
        this.onReady = [];
        this.closeSocket();
    }

    /** Drops the current socket, even one that still looks open, and connects again. */
    reconnect(): void {
        this.closeSocket();
        this.stayConnected = true;
        this.open();
    }

    private open(): void {
        this.closeSocket();
        this.reconnectAt = -1;
        try {
            const ws = new WebSocket(WebBridge.socketUrl);
            this.socket = ws;
            const push = (ev: SocketEvent): void => { if (this.socket === ws) this.events.push(ev); };
            ws.onopen = () => push({ kind: 'open' });
            ws.onmessage = e => { if (typeof e.data === 'string') push({ kind: 'message', data: e.data }); };
            ws.onclose = () => push({ kind: 'close' });
        } catch (e) {
            this.socket = null;
            this.retryLater();
        }
    }

    private closeSocket(): void {
        const wasReady = this.isReady;
        this.isReady = false;
        const ws = this.socket;
        this.socket = null;
        this.events = [];
        this.pingSentAt = -1;
        if (ws) {
            try { ws.close(); } catch (e) { /* already closed */ }
        }
        if (wasReady) this.connectionChanged.emit(false);
    }

    private retryLater(): void {
        if (!this.stayConnected) return;
        this.reconnectAt = now() + this.backoff;
        this.backoff = Math.min(this.backoff * 2, 8);
    }

    /** Called every frame. */
    tick(): void {
        while (this.events.length > 0) this.handle(this.events.shift()!);
        if (!this.socket && this.stayConnected && this.reconnectAt > 0 && now() >= this.reconnectAt) this.open();
        if (this.isReady && now() >= this.pingAt) {
            this.pingAt = now() + 20;
            if (this.pingSentAt < 0) this.pingSentAt = now();
            this.send({ t: 'ping' });
        }
        // A phone that changes network can keep a dead socket open for minutes: replace it.
        if (this.pingSentAt > 0 && now() - this.pingSentAt > PING_TIMEOUT) this.reconnect();
    }

    private handle(ev: SocketEvent): void {
        if (ev.kind === 'open') {
            this.backoff = 1;
            this.sendHello();
        } else if (ev.kind === 'close') {
            this.closeSocket();
            this.retryLater();
        } else {
            this.pingSentAt = -1;
            const m = parseMessage(ev.data!);
            if (m) this.take(m);
        }
    }

    private take(m: ServerMessage): void {
        if (m.t === 'welcome') {
            // A repeated hello on an open socket is answered too, but nothing reconnected.
            const fresh = !this.isReady;
            this.playerId = m.playerId;
            this.isReady = true;
            this.pingAt = now() + 20;
            if (WebBridge.hasSession) Profile.setCoins(m.coins);
            if (fresh) this.connectionChanged.emit(true);
            const ready = this.onReady;
            this.onReady = [];
            for (const fn of ready) fn();
        }
        if (m.t === 'room') this.room = m;
        else if (m.t === 'kicked' || m.t === 'matchStart') this.room = null;
        if (!this.inMatchScreen) {
            if (m.t === 'matchStart') this.backlog = [];
            else if (MATCH_MESSAGES.indexOf(m.t) >= 0) this.backlog.push(m);
        }
        if (m.t !== 'pong') this.messageReceived.emit(m);
    }

    private sendHello(): void {
        const d = Profile.data;
        this.send({
            t: 'hello', token: WebBridge.token, deviceId: d.deviceId, name: d.name, avatar: d.avatar, frame: d.frame,
            level: Profile.level, country: WebBridge.param('country'), coins: d.coins,
        });
    }

    private send(message: object): void {
        const ws = this.socket;
        if (ws && ws.readyState === 1) ws.send(JSON.stringify(message));
        else console.warn('[Online] Not connected, message dropped.');
    }

    // The socket stays open between games, so hello again first: the name, level
    // and coins may have changed since we connected.
    queue(variant: GameVariant, players: number, fee: number): void {
        this.sendHello();
        this.send({ t: 'queue', variant: VARIANTS[variant], players, fee });
    }

    cancelQueue(): void { this.send({ t: 'cancel' }); }

    createRoom(variant: GameVariant, players: number, fee: number): void {
        this.sendHello();
        this.send({ t: 'createRoom', variant: VARIANTS[variant], players, fee });
    }

    joinRoom(code: string): void {
        this.sendHello();
        this.send({ t: 'joinRoom', code });
    }

    startRoom(): void { this.send({ t: 'startRoom' }); }

    leaveRoom(): void {
        this.room = null;
        this.send({ t: 'leaveRoom' });
    }

    requestFriends(): void { this.send({ t: 'friends' }); }
    searchPlayers(text: string): void { this.send({ t: 'searchPlayers', text }); }
    addFriend(id: string): void { this.send({ t: 'addFriend', id }); }
    removeFriend(id: string): void { this.send({ t: 'removeFriend', id }); }
    /** Invites a friend into the room we are waiting in. */
    inviteFriend(id: string): void { this.send({ t: 'inviteFriend', id }); }
    /** Reports a player at our table. */
    report(id: string): void { this.send({ t: 'report', id }); }
    /** Host only: remove a guest from the room. */
    kickGuest(id: string): void { this.send({ t: 'kickGuest', id }); }

    roll(): void { this.send({ t: 'roll' }); }
    move(pawn: number): void { this.send({ t: 'move', pawn }); }
    emote(id: string): void { this.send({ t: 'emote', id }); }

    leaveMatch(): void {
        this.send({ t: 'leave' });
        Profile.setActiveMatch('');
    }

    /** Take our seat back from the bot that covered missed turns. */
    takeSeatBack(): void { this.send({ t: 'back' }); }
}

export const OnlineClient = new Online();
