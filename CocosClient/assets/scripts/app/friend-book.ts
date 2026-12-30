import { Signal } from '../core/signal';
import { FriendInfo, ServerMessage } from '../net/net-messages';
import type { Router } from '../ui/router';
import { ToastKind } from '../ui/router';

/** An invitation into a friend's room, waiting in the bell list. */
export interface RoomInvite {
    code: string;
    fromId: string;
    from: string;
    until: number;
    /** Set when the player joins with it, so going back never joins again. */
    used: boolean;
}

const INVITE_MS = 5 * 60 * 1000;

/** The player's friends, friend requests and room invites, as last sent by the server. */
class Friends {
    readonly changed = new Signal();
    /** False until the server has sent the list once. */
    loaded = false;
    /** Requests, friends (online first), then suggestions. */
    people: FriendInfo[] = [];
    private allInvites: RoomInvite[] = [];

    get requests(): FriendInfo[] { return this.people.filter(p => p.status === 'request'); }
    get onlineFriends(): FriendInfo[] { return this.people.filter(p => p.status === 'online'); }
    get invites(): RoomInvite[] { return this.allInvites.filter(i => !i.used && i.until > Date.now()); }
    get waitingCount(): number { return this.requests.length + this.invites.length; }

    statusOf(id: string): string {
        const p = this.people.filter(x => x.id === id)[0];
        return p ? p.status : '';
    }

    isFriend(id: string): boolean { return ['online', 'playing', 'offline'].indexOf(this.statusOf(id)) >= 0; }

    take(invite: RoomInvite): void {
        invite.used = true;
        this.changed.emit();
    }

    /** Keeps the lists up to date and announces news, whichever screen is open. */
    handle(m: ServerMessage, router: Router): void {
        switch (m.t) {
            case 'friends':
                this.loaded = true;
                this.people = m.friends;
                this.changed.emit();
                break;
            case 'invite':
                this.allInvites = this.invites.filter(i => i.fromId !== m.id);
                this.allInvites.unshift({ code: m.code, fromId: m.id, from: m.name, until: Date.now() + INVITE_MS, used: false });
                this.changed.emit();
                router.toast(`${m.name} invited you to a room`, 3);
                break;
            case 'friendRequest': router.toast(`${m.name} wants to be friends`, 2.6); break;
            case 'requestSent': router.toast('Friend request sent', 2, ToastKind.Success); break;
            case 'friendAdded': router.toast(`You and ${m.name} are friends`, 2.4, ToastKind.Success); break;
            case 'inviteSent': router.toast('Invite sent', 2, ToastKind.Success); break;
            case 'reported': router.toast("Thanks, we'll take a look.", 2, ToastKind.Success); break;
        }
    }
}

export const FriendBook = new Friends();
