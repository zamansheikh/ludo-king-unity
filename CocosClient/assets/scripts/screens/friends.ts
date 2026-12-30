import { FriendBook } from '../app/friend-book';
import { Profile } from '../app/profile';
import { commas } from '../core/format';
import { GameVariant, PlayerColor, seatsFor } from '../core/ludo-types';
import { FriendInfo, MemberInfo, ServerMessage } from '../net/net-messages';
import { OnlineClient } from '../net/online-client';
import { WebBridge } from '../net/web-bridge';
import { Align, El, Fit, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, ToastKind, UiScreen } from '../ui/router';
import { avatarPath } from '../ui/sprites';
import { TextField } from '../ui/text-field';
import { Theme, hex } from '../ui/theme';
import { Tween, pop } from '../ui/tween';
import { avatarCircle, box, dropArrow, frame, gameButton, gradient, hit, icon, label, node, seatAvatar, seatStyle } from '../ui/ui';
import { FEES, notEnoughCoins } from './online-setup';
import { choice, header, section, sheet } from './widgets';

const DOT_GREEN = hex('35B44A');
const REMOVE_RED = hex('AD1733');

/** The small round red cross that removes a person. */
function crossButton(parent: El, x: number, y: number, onTap: () => void): void {
    const cross = gradient(parent, REMOVE_RED, REMOVE_RED, 32, 'Remove').place(x, y, 64, 64).tap(onTap);
    label(cross, '\u00D7', 48, Theme.ivory, true, Align.Center, 'X').stretch().fit(Fit.Over);
}

/** Play with Friends (Figma 2.5): create or join a private room. */
export class FriendsScreen extends UiScreen {
    private online!: El;

    build(): void {
        const { root, router } = this;
        header(root, router, 'Play with Friends');
        this.card(FrameStyle.GameBlue, 'friends', 'Create Room', 100, () => router.show(() => new CreateRoomScreen(), true));
        this.card(FrameStyle.GamePurple, 'invite', 'Join Room', 552, () => router.show(() => new JoinRoomScreen(), true));
        section(root, 'Friends online', 100, 886);
        this.online = node(root, 'Online').place(0, 0, 1080, 1440);
        this.refresh();
    }

    onShow(): void {
        FriendBook.changed.on(this.refresh);
        OnlineClient.ensureConnected(() => OnlineClient.requestFriends());
    }

    onHide(): void { FriendBook.changed.off(this.refresh); }

    /** Up to four friends to invite, or a way to find some. */
    private readonly refresh = (): void => {
        const { online, router } = this;
        online.clear();
        const friends = FriendBook.onlineFriends.slice(0, 4);
        friends.forEach((friend, i) => {
            const x = 100 + i * 224;
            avatarCircle(online, friend.avatar, 'Avatar_' + i).place(x + 34, 978, 140, 140);
            gradient(online, DOT_GREEN, DOT_GREEN, 20, 'Dot_' + i, 3).place(x + 136, 1086, 40, 40);
            label(online, friend.name, 36, Theme.ivory, false, Align.Center, 'Name_' + i).place(x, 1134, 208, 60).fit(Fit.Shrink);
            gameButton(online, 'Invite', FrameStyle.GameGreen, () => router.show(() => new CreateRoomScreen(friend.id), true), 38, false).place(x, 1210, 208, 104);
        });
        if (friends.length > 0) return;
        const strip = frame(online, FrameStyle.GameTeal, 30, 'Nobody').place(100, 966, 880, 360);
        icon(strip, 'add_friend').place(40, 36, 154, 154);
        label(strip, 'No friends online', 44, Theme.goldLight, true, Align.Left, 'Title').place(224, 50, 620, 64);
        label(strip, 'Create a room and share its code.', 32, Theme.ivory, false, Align.Left, 'Hint').place(224, 118, 620, 60);
        gameButton(strip, 'Add friend', FrameStyle.GameGreen, () => router.show(() => new FriendListScreen(), true)).place(40, 222, 800, 110);
    };

    private card(style: FrameStyle, iconName: string, text: string, x: number, onTap: () => void): void {
        const card = frame(this.root, style, 30, 'Card_' + text).place(x, 474, 428, 358).tap(onTap);
        icon(card, iconName).place(102, 14, 224, 224);
        label(card, text, 50, Theme.ivory, true, Align.Center, 'Label').place(0, 244, 428, 78);
    }
}

/** Shared server plumbing for the create and join screens. */
abstract class RoomRequestScreen extends UiScreen {
    /** Set while the server hasn't answered yet. */
    private waiting: (() => void) | null = null;
    /** A friend to invite as soon as the room exists. */
    protected guest = '';

    onShow(): void { OnlineClient.messageReceived.on(this.onMessage); }
    onHide(): void { OnlineClient.messageReceived.off(this.onMessage); }

    protected send(request: () => void): void {
        this.waiting = request;
        OnlineClient.ensureConnected(request);
        Tween.delay(8, () => {
            if (this.waiting !== request || this.router.current !== this) return;
            this.waiting = null;
            if (OnlineClient.isReady) return;
            OnlineClient.clearPending();
            this.router.info('Connection lost', '', 'Retry', () => this.send(request), 'wifi_off');
        });
    }

    protected roomNotFound(): void { this.router.info('Room not found', '', 'Try Again', null, 'lock'); }

    private readonly onMessage = (m: ServerMessage): void => {
        const { router } = this;
        if (m.t === 'room') {
            this.waiting = null;
            const { guest } = this;
            router.show(() => new RoomScreen(m, guest), true);
        } else if (m.t === 'error') {
            this.waiting = null;
            if (m.code === 'no_room') this.roomNotFound();
            else if (m.code === 'room_full') router.info('Room is full', '', 'Back to Lobby', () => router.showHome(), 'friends');
            else if (m.code === 'no_coins' || m.code === 'bad_fee') notEnoughCoins(router, m.fee);
            else if (m.code !== 'bad_token') router.toast(m.message, 2.2, ToastKind.Error);
        }
    };
}

const MODES = ['Classic', 'Quick', 'Team'];

/** Create Room (Figma 3.1): seats, entry fee and game mode. */
export class CreateRoomScreen extends RoomRequestScreen {
    // Remembered while the game runs, so coming back shows the last choice.
    private static players = 4;
    private static fee = 0;
    private static variant = GameVariant.Classic;

    constructor(guest = '') {
        super();
        this.guest = guest;
    }

    build(): void {
        const S = CreateRoomScreen;
        const { root } = this;
        const heading = (text: string, y: number): Txt => label(root, text, 44, Theme.ivory, true, Align.Center, 'Section_' + text).place(90, y, 900, 72);
        header(root, this.router, 'Create Room');
        heading('Players', 452);
        const players = choice(root, 'Players', ['2 Players', '3 Players', '4 Players'], S.players - 2, i => { S.players = i + 2; }, 100, 532, 880, 108, 12, 35);
        // Team is always four seats: say so instead of offering a choice.
        const teams = gameButton(root, '2 vs 2', FrameStyle.GameGreen, null, 35, false).place(100, 532, 880, 108);
        const showPlayers = (): void => {
            players.active = S.variant !== GameVariant.Team;
            teams.active = S.variant === GameVariant.Team;
        };
        showPlayers();
        heading('Entry fee', 662);
        choice(root, 'Fee', FEES.map(f => (f === 0 ? 'Free' : commas(f))), FEES.indexOf(S.fee), i => { S.fee = FEES[i]; }, 100, 742, 880, 108, 12, 30);
        heading('Game mode', 882);
        const mode = gameButton(root, MODES[S.variant], FrameStyle.GameWhite, () => {
            S.variant = (S.variant + 1) % MODES.length;
            mode.text.text = MODES[S.variant];
            dropArrow(mode);
            showPlayers();
        }, 44).place(100, 968, 880, 116);
        dropArrow(mode);
        gameButton(root, 'Create Room', FrameStyle.GameGreen, () => this.create(), 44).place(100, 1192, 880, 116);
    }

    private create(): void {
        const { fee, variant } = CreateRoomScreen;
        if (Profile.data.coins < fee) {
            notEnoughCoins(this.router, fee);
            return;
        }
        const players = variant === GameVariant.Team ? 4 : CreateRoomScreen.players;
        this.send(() => OnlineClient.createRoom(variant, players, fee));
    }
}

const KEYS = '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CODE_LENGTH = 6;

/** Join Room (Figma 3.3): six code tiles and an on-screen keypad. */
export class JoinRoomScreen extends RoomRequestScreen {
    private readonly tiles: Txt[] = [];
    private caption!: Txt;

    /** With a `code` (from an invitation) it joins right away. */
    constructor(private code = '') { super(); }

    build(): void {
        const { root } = this;
        header(root, this.router, 'Join Room');
        for (let i = 0; i < CODE_LENGTH; i++) {
            const tile = frame(root, FrameStyle.GameWhite, 30, 'Tile_' + i).place(100 + i * 148.8, 456, 137, 118);
            this.tiles.push(label(tile, '', 44, Theme.ink, true, Align.Center, 'Char').stretch());
        }
        this.caption = label(root, '', 36, Theme.goldLight, false, Align.Center, 'Caption').place(90, 586, 900, 60);
        KEYS.split('').forEach((c, k) => {
            gameButton(root, c, FrameStyle.GameMenu, () => this.type(c), 38, false).place(98 + (k % 9) * 99, 662 + Math.floor(k / 9) * 108, 96, 100);
        });
        gameButton(root, 'Join', FrameStyle.GameGreen, () => this.join()).place(100, 1172, 428, 120);
        gameButton(root, 'Delete', FrameStyle.GameWhite, () => {
            this.code = this.code.slice(0, -1);
            this.paint();
        }).place(552, 1172, 428, 120);
        this.paint();
    }

    onShow(): void {
        super.onShow();
        if (this.code) this.join();
    }

    /** Figma 3.3b: said right under the code. */
    protected roomNotFound(): void {
        this.caption.text = 'Room not found';
        this.caption.color = hex('FF9A8B');
    }

    private type(c: string): void {
        if (this.code.length >= CODE_LENGTH) return;
        this.code += c;
        this.paint();
        if (this.code.length === CODE_LENGTH) this.join();
    }

    private paint(): void {
        this.caption.text = 'Room code';
        this.caption.color = Theme.goldLight;
        this.tiles.forEach((t, i) => { t.text = this.code.charAt(i); });
    }

    private join(): void {
        const { code } = this;
        if (code.length !== CODE_LENGTH) this.router.toast('Room codes have 6 letters and numbers.', 2.2, ToastKind.Error);
        else this.send(() => OnlineClient.joinRoom(code));
    }
}

/**
 * A friends room: the code to share while seats are free (Figma 3.2), then
 * "Room Ready" with everyone's card once it is full (Figma 3.5).
 */
export class RoomScreen extends UiScreen {
    private view!: El;
    private title!: Txt;
    private dropped = false;

    /** `guest` is a friend to invite once the room is open. */
    constructor(private room: ServerMessage, private readonly guest = '') { super(); }

    private get isHost(): boolean { return this.room.hostId === OnlineClient.playerId; }

    build(): void {
        header(this.root, this.router, 'Room Code', this.leave);
        this.title = this.root.find('TitlePlate')!.find('Title') as Txt;
        this.view = node(this.root, 'View').place(0, 0, 1080, 1440);
        this.refresh();
    }

    private refresh(): void {
        this.view.clear();
        const colors = seatsFor(this.room.players, this.room.variant);
        const full = this.room.members.length >= colors.length;
        this.title.text = full ? 'Room Ready' : 'Room Code';
        if (full) this.buildReady(colors);
        else this.buildWaiting(colors);
    }

    // ── Waiting for players (Figma 3.2) ─────────────────────────────────
    private buildWaiting(colors: PlayerColor[]): void {
        const { room, router, view, isHost } = this;
        const plate = frame(view, FrameStyle.GameGold, 30, 'Code').place(112, 454, 700, 132);
        label(plate, room.code, 68, Theme.ivory, true, Align.Center, 'Text').stretch();
        icon(view, 'copy', 'Copy').place(834, 454, 132, 132).tap(() => {
            WebBridge.copy(room.code);
            router.toast('Code copied', 2, ToastKind.Success);
        });
        gameButton(view, 'Share Invite', FrameStyle.GameBlue, () => {
            WebBridge.shareRoom(room.code);
            if (WebBridge.isEmbedded) return;
            WebBridge.copy(room.code);
            router.toast('Code copied. Send it to a friend!', 2, ToastKind.Success);
        }, 44).place(100, 612, 880, 116);

        const left = 540 - (colors.length * 220 - 56) / 2;
        colors.forEach((color, i) => {
            const cell = node(view, 'Seat_' + i).place(left + i * 220 - 15, 748, 196, 270);
            const member: MemberInfo | undefined = room.members[i];
            seatAvatar(cell, color, avatarPath(member ? member.avatar : 1 + (i * 7) % 24)).place(15, 26, 164, 164).alpha = member ? 1 : 0.22;
            label(cell, member ? member.name : 'Waiting...', 32, Theme.ivory, false, Align.Center, 'Name').place(0, 206, 196, 58).fit(Fit.Shrink);
            if (!member) {
                // An empty seat is also the way to invite a friend.
                icon(cell, 'add_friend', 'Add').place(57, 68, 80, 80);
                hit(cell).tap(() => openInviteFriends(router, this.room.members));
            } else if (member.id === room.hostId) icon(cell, 'crown', 'Host').place(106, 0, 94, 94);
            else if (isHost) crossButton(cell, 0, 20, () => this.askToRemove(member));
        });

        const ready = isHost && room.members.length >= 2;
        const text = !isHost ? 'Waiting for host...' : ready ? 'Start Game (bots fill)' : 'Start Game';
        gameButton(view, text, ready ? FrameStyle.GameGreen : FrameStyle.GameDisabled, ready ? () => OnlineClient.startRoom() : null, 44)
            .place(100, 1058, 880, 116).alpha = ready ? 1 : 0.5;
        gameButton(view, isHost ? 'Cancel Room' : 'Leave Room', FrameStyle.GameRed, this.leave, 44).place(100, 1204, 880, 116);
    }

    // ── Everyone is here (Figma 3.5) ────────────────────────────────────
    private buildReady(colors: PlayerColor[]): void {
        const { room, view, isHost } = this;
        colors.forEach((color, i) => {
            const member = room.members[i];
            const y = colors.length === 2 ? 622 : 462 + Math.floor(i / 2) * 326;
            const card = frame(view, seatStyle(color), 30, 'Card_' + i).place(i % 2 === 0 ? 108 : 554, y, 418, 284);
            seatAvatar(card, color, avatarPath(member.avatar)).place(128, 18, 162, 162);
            icon(card, 'check').place(316, 16, 84, 84);
            const ink = color === PlayerColor.Yellow ? Theme.ink : Theme.ivory;
            label(card, member.level > 0 ? `${member.name}  \u2022  Lv ${member.level}` : member.name, 37, ink, false, Align.Center, 'Name')
                .place(8, 190, 402, 76).fit(Fit.Shrink);
            if (member.id === room.hostId) icon(card, 'crown', 'Host').place(18, 16, 90, 90);
            else if (isHost) crossButton(card, 14, 14, () => this.askToRemove(member));
        });
        label(view, 'All players are ready!', 44, Theme.ivory, true, Align.Center, 'Ready').place(90, 1076, 900, 72);
        if (isHost) gameButton(view, 'Start Game', FrameStyle.GameGreen, () => OnlineClient.startRoom(), 44).place(100, 1194, 880, 116);
        else label(view, 'Waiting for host...', 44, Theme.ivory, true, Align.Center, 'WaitingForHost').place(90, 1206, 900, 72);
    }

    /** Figma 3.5e: the guest's face, Cancel and Remove. */
    private askToRemove(member: MemberInfo): void {
        const { router } = this;
        const layer = router.openPopup('RemoveGuest', false);
        const p = frame(layer, FrameStyle.GameTeal, 48, 'Panel').place(72, 356, 936, 740).block();
        pop(p);
        avatarCircle(p, member.avatar).place(344, 36, 248, 248);
        label(p, `Remove ${member.name} from the room?`, 48, Theme.goldLight, true, Align.Center, 'Title').place(20, 312, 896, 96).fit(Fit.Shrink);
        gameButton(p, 'Cancel', FrameStyle.GameMenu, () => router.closePopup(layer), 46).place(76, 542, 380, 120);
        gameButton(p, 'Remove', FrameStyle.GameRed, () => {
            router.closePopup(layer);
            OnlineClient.kickGuest(member.id);
        }, 46).place(480, 542, 380, 120);
    }

    onShow(): void {
        OnlineClient.messageReceived.on(this.onMessage);
        OnlineClient.connectionChanged.on(this.onConnection);
        if (!OnlineClient.room) {
            // Removed, or the room closed, while another page was open.
            this.router.toast('You are no longer in the room.');
            this.router.back();
        } else if (OnlineClient.room !== this.room) {
            this.room = OnlineClient.room;
            this.refresh();
        } else if (this.guest) OnlineClient.inviteFriend(this.guest);
    }

    onHide(): void {
        OnlineClient.messageReceived.off(this.onMessage);
        OnlineClient.connectionChanged.off(this.onConnection);
    }

    onBack(): boolean {
        this.leave();
        return true;
    }

    private readonly leave = (): void => {
        OnlineClient.leaveRoom();
        this.router.back();
    };

    /** The server frees our seat when the connection drops, so take one again. */
    private readonly onConnection = (connected: boolean): void => {
        if (connected && this.dropped) OnlineClient.joinRoom(this.room.code);
        else if (!connected) this.router.toast('Reconnecting...', 2.4, ToastKind.Error);
        this.dropped = !connected;
    };

    private readonly onMessage = (m: ServerMessage): void => {
        const { router } = this;
        if (m.t === 'room') {
            this.room = m;
            this.refresh();
        } else if (m.t === 'kicked') {
            router.back();
            router.info('Removed from room', 'The host removed you from the room.', 'OK', null, 'friends');
        } else if (m.t === 'error' && (m.code === 'no_room' || m.code === 'room_full')) {
            this.leave();
            router.info(m.code === 'no_room' ? 'Room closed' : 'Room is full', '', 'OK', null, 'friends');
        } else if (m.t === 'error' && m.code !== 'bad_token') router.toast(m.message, 2.2, ToastKind.Error);
    };
}

const PER_PAGE = 5;
const REFRESH_SECONDS = 10;
const LATE_SECONDS = 6;

/** Friends (Figma 11.5): search, requests, friends and people played with lately. */
export class FriendListScreen extends UiScreen {
    private list!: El;
    private found: FriendInfo[] | null = null;
    private query = '';
    private page = 0;
    private t = 0;
    private late = false;

    build(): void {
        header(this.root, this.router, 'Friends');
        const field = frame(this.root, FrameStyle.GameWhite, 30, 'Search').place(100, 452, 880, 116);
        new TextField(field, '', { size: 44, color: Theme.ink, maxLength: 18, hint: 'Search friends' }, text => this.search(text), 'Field').place(40, 0, 800, 116);
        this.list = node(this.root, 'List').place(0, 0, 1080, 1440);
        this.refresh();
    }

    onShow(): void {
        FriendBook.changed.on(this.refresh);
        OnlineClient.messageReceived.on(this.onMessage);
        OnlineClient.ensureConnected(() => OnlineClient.requestFriends());
    }

    onHide(): void {
        FriendBook.changed.off(this.refresh);
        OnlineClient.messageReceived.off(this.onMessage);
    }

    tick(dt: number): void {
        this.t += dt;
        if (!this.late && this.t > LATE_SECONDS && !FriendBook.loaded) {
            this.late = true;
            this.refresh();
        }
        if (this.t < REFRESH_SECONDS) return;
        this.t = 0;
        if (OnlineClient.isReady) OnlineClient.requestFriends();
    }

    private search(typed: string): void {
        const text = typed.trim();
        this.page = 0;
        this.found = null;
        this.query = text;
        if (!text) this.refresh();
        else if (text.length < 2) this.router.toast('Type at least 2 letters.', 2, ToastKind.Error);
        else OnlineClient.ensureConnected(() => OnlineClient.searchPlayers(text));
    }

    private readonly onMessage = (m: ServerMessage): void => {
        if (m.t === 'found') {
            this.found = m.friends;
            this.refresh();
        } else if (this.found && m.t === 'friends') OnlineClient.searchPlayers(this.query);
        else if (m.t === 'error' && m.code !== 'bad_token') this.router.toast(m.message, 2.2, ToastKind.Error);
    };

    private emptyText(): [string, string] {
        if (this.found) return ['No players found', 'Check the name and try again.'];
        if (FriendBook.loaded) return ['No friends yet', "Search for a player's name, or play online:\npeople you meet are suggested here."];
        return this.late ? ["Can't reach the server", "Friends appear here when you're online."] : ['Loading...', ''];
    }

    private readonly refresh = (): void => {
        const { list, router } = this;
        list.clear();
        const people = this.found || FriendBook.people;
        if (people.length === 0) {
            const [title, detail] = this.emptyText();
            label(list, title, 56, Theme.goldLight, true, Align.Center, 'Title').place(90, 640, 900, 110);
            icon(list, 'friends').place(388, 770, 304, 304);
            label(list, detail, 34, Theme.ivory, false, Align.Center, 'Detail', true).place(110, 1110, 860, 120);
            return;
        }
        const pages = Math.ceil(people.length / PER_PAGE);
        this.page = Math.min(this.page, pages - 1);
        people.slice(this.page * PER_PAGE, (this.page + 1) * PER_PAGE).forEach((person, i) => {
            personRow(list, router, person, 96, 598 + i * 146, () => router.show(() => new CreateRoomScreen(person.id), true));
        });
        if (pages < 2) return;
        const turn = (by: number) => (): void => {
            this.page = (this.page + by + pages) % pages;
            this.refresh();
        };
        gameButton(list, '\u2039', FrameStyle.GameMenu, turn(-1)).place(380, 1318, 90, 58);
        label(list, `${this.page + 1} / ${pages}`, 30, Theme.ivory, false, Align.Center, 'Page').place(470, 1318, 140, 58);
        gameButton(list, '\u203A', FrameStyle.GameMenu, turn(1)).place(610, 1318, 90, 58);
    };
}

const STATUS: { [status: string]: string } = {
    online: 'Online', playing: 'In a game', offline: 'Offline', request: 'Wants to be friends', sent: 'Request sent',
};

/** One person in a friends list: avatar, name, status and what can be done. */
function personRow(parent: El, router: Router, person: FriendInfo, x: number, y: number, invite: () => void, canRemove = true): void {
    const { id, name, status } = person;
    const row = frame(parent, FrameStyle.GameTeal, 30, 'Person_' + id).place(x, y, 888, 132);
    avatarCircle(row, person.avatar).place(16, 12, 108, 108);
    if (status === 'online' || status === 'playing') box(row, DOT_GREEN, 16, 'OnlineDot').place(94, 86, 32, 32);
    label(row, `${name}   Lv ${person.level}`, 36, Theme.ivory, false, Align.Left, 'Name').place(148, 8, 400, 71).fit(Fit.Shrink);
    label(row, STATUS[status] || 'Suggested', 30, Theme.goldLight, false, Align.Left, 'Status').place(148, 66, 400, 55);

    const action = (text: string, onTap: () => void): void => {
        gameButton(row, text, FrameStyle.GameGreen, onTap, 32, false).place(650, 18, 218, 96);
    };
    if (status === 'online') action('Invite', invite);
    else if (status === 'request' || status === 'suggested') action(status === 'request' ? 'Accept' : 'Add', () => OnlineClient.addFriend(id));

    // The cross removes a friend, drops a suggestion, or turns down or takes back a request.
    if (!canRemove) return;
    crossButton(row, 566, 34, () => {
        const remove = (): void => OnlineClient.removeFriend(id);
        if (FriendBook.isFriend(id)) router.confirm('Remove friend?', `${name} leaves your friends list.`, 'Remove', 'Keep', remove, true);
        else remove();
    });
}

/** Friends who can be invited into the open room, from an empty seat. */
function openInviteFriends(router: Router, inRoom: MemberInfo[]): void {
    const layer = router.openPopup('InviteFriends');
    sheet(layer, 'Invite Friends', () => router.closePopup(layer));
    const friends = FriendBook.onlineFriends.filter(f => inRoom.every(m => m.id !== f.id)).slice(0, 5);
    friends.forEach((person, i) => personRow(layer, router, person, 96, 460 + i * 146, () => {
        router.closePopup(layer);
        OnlineClient.inviteFriend(person.id);
    }, false));
    if (friends.length > 0) return;
    label(layer, 'No friends online', 56, Theme.goldLight, true, Align.Center, 'Title').place(90, 520, 900, 110);
    icon(layer, 'friends').place(388, 660, 304, 304);
    label(layer, 'Share the room code to bring somebody in.', 36, Theme.ivory, false, Align.Center, 'Detail').place(90, 1000, 900, 80);
}
