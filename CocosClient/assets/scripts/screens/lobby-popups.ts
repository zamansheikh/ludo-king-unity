import { FriendBook } from '../app/friend-book';
import { Profile } from '../app/profile';
import { commas } from '../core/format';
import { OnlineClient } from '../net/online-client';
import { Align } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router } from '../ui/router';
import { Theme } from '../ui/theme';
import { pop } from '../ui/tween';
import { glyphButton, icon, label, panel, pillButton, ribbonDialog } from '../ui/ui';
import { nav } from './nav';

const MAX_CARDS = 3;

export function unreadCount(): number {
    return (Profile.canClaimDaily ? 1 : 0) + FriendBook.waitingCount;
}

/** Lobby bell list (Figma 1.4): cream cards for things waiting for the player. */
export function openNotifications(router: Router): void {
    const layer = router.openPopup('Notifications');
    const dialog = ribbonDialog(layer, 'Notifications', 72, 302, 936, 860);
    let row = 0;
    // With an action name the card gets a button, otherwise all of it can be tapped.
    const card = (iconName: string, text: string, onTap: () => void, action = ''): void => {
        if (row >= MAX_CARDS) return;
        const c = panel(dialog, FrameStyle.Cream, 'Card_' + row).place(48, 134 + row * 208, 840, 176);
        icon(c, iconName).place(36, 35, 106, 106);
        label(c, text, 32, Theme.tealDeep, false, Align.Left, 'Text').place(168, 0, action ? 410 : 640, 176);
        const go = (): void => {
            router.closePopup(layer);
            onTap();
        };
        if (action) pillButton(c, action, FrameStyle.Green, go, 36).place(592, 36, 200, 108);
        else c.tap(go);
        row++;
    };
    for (const invite of FriendBook.invites) {
        card('invite', `${invite.from} invited you to a room`, () => {
            FriendBook.take(invite);
            nav.joinRoom(router, invite.code);
        }, 'Join');
    }
    for (const person of FriendBook.requests) card('add_friend', `${person.name} wants to be friends`, () => OnlineClient.addFriend(person.id), 'Accept');
    if (Profile.canClaimDaily) card('rewards', 'Daily reward ready', () => nav.dailyReward(router));
    card('calendar', 'Events are running', () => nav.events(router));
    card('invite', 'Invite friends to a room', () => nav.friends(router));
    glyphButton(layer, '\u2039', () => router.closePopup(layer), 'Back').place(48, 84, 104, 104);
}

/** Menu behind the lobby's chevron button. */
export function openLobbyMenu(router: Router): void {
    const layer = router.openPopup('LobbyMenu');
    const p = ribbonDialog(layer, 'Menu', 72, 302, 936, 700);
    const go = (to: (r: Router) => void) => (): void => {
        router.closePopup(layer);
        to(router);
    };
    pillButton(p, 'Settings', FrameStyle.Ivory, go(nav.settings)).place(120, 140, 696, 124);
    pillButton(p, 'How to Play', FrameStyle.Ivory, go(nav.howToPlayPopup)).place(120, 300, 696, 124);
    pillButton(p, 'Close', FrameStyle.Green, () => router.closePopup(layer)).place(120, 460, 696, 124);
}

/** First-run welcome over the lobby (Figma 1.3). */
export function openWelcome(router: Router): void {
    const layer = router.openPopup('Welcome');
    const p = ribbonDialog(layer, 'Welcome to Royal Ludo!', 72, 302, 936, 860);
    pop(p);
    icon(p, 'chest').place(323, 161, 290, 290);
    label(p, `Here's ${commas(Profile.data.coins)} coins to start.`, 44, Theme.ivory, true, Align.Center, 'Body').place(40, 483, 856, 50);
    pillButton(p, 'How to play', FrameStyle.Ivory, () => {
        router.closePopup(layer);
        nav.howToPlay(router);
    }).place(48, 570, 406, 124);
    pillButton(p, "Let's play", FrameStyle.Green, () => router.closePopup(layer)).place(482, 570, 406, 124);
}
