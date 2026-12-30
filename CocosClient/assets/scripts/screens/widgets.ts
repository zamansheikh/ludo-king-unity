import { FriendBook } from '../app/friend-book';
import { Profile } from '../app/profile';
import { backgroundFor } from '../app/catalog';
import { commas } from '../core/format';
import { Signal } from '../core/signal';
import { WebBridge } from '../net/web-bridge';
import { Align, El, Fit, Frame, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router } from '../ui/router';
import { avatarPath } from '../ui/sprites';
import { Theme, hex } from '../ui/theme';
import { Button, avatarCircle, badge, box, frame, framedAvatar, gameButton, hit, icon, image, label, line, node, skin } from '../ui/ui';
import { openLobbyMenu, openNotifications, unreadCount } from './lobby-popups';
import { nav } from './nav';

/** Runs `refresh` on every change for as long as `el` exists. */
export function whileAlive(el: El, signal: Signal, refresh: () => void): void {
    const listen = (): void => {
        if (el.dead) signal.off(listen);
        else refresh();
    };
    signal.on(listen);
}

/** The scene and the grab handle at the top of the sheet. */
export function backdrop(root: El): void {
    image(root, backgroundFor(Profile.data.theme, false), 'Background').fill().stretch();
    box(root, Theme.ivory, 6, 'Handle').place(480, 24, 120, 12);
}

/** Gems are sold by the host app's wallet. */
export function getGems(router: Router): void {
    WebBridge.requestRecharge();
    if (!WebBridge.isEmbedded) router.toast("Gems are bought in the app's wallet.");
}

/** Lobby top bar (Figma "Player and wallet"): avatar, name, level, coins, gems, bell and menu. */
export function topBar(root: El, router: Router): void {
    const bar = node(root, 'PlayerAndWallet').place(48, 76, 984, 136).block();
    skin(bar, 'lobby_bar');

    const d = Profile.data;
    const player = node(bar, 'Player').place(20, 18, 300, 100).tap(() => nav.profile(router));
    // The gold frame comes with every profile, so the bar only shows one the player picked.
    if (d.frame === 'frame_gold') avatarCircle(player, d.avatar).place(0, 0, 100, 100);
    else framedAvatar(player, avatarPath(d.avatar), d.frame, 100, 6).place(0, 0, 100, 100);
    line(player, d.name, 40, Theme.ivory, Align.Left, 'Name').place(114, 5, 140, 48).fit(Fit.Shrink);
    line(player, 'Lv. ' + Profile.level, 32, Theme.goldLight, Align.Left, 'Level').place(114, 55, 180, 39);

    const coins = walletChip(bar, 'coin', 293, 242, 18, 94, 203, () => nav.coins(router));
    const gems = walletChip(bar, 'gem', 549, 196, 15, 91, 160, () => getGems(router));
    const refresh = (): void => {
        coins.text = commas(Profile.data.coins);
        gems.text = commas(Profile.data.gems);
    };
    refresh();
    whileAlive(bar, Profile.changed, refresh);

    const bell = node(bar, 'Notifications').place(759, 20, 96, 96).tap(() => openNotifications(router));
    skin(bell, 'lobby_chip');
    icon(bell, 'bell').place(17, 17, 62, 62);
    const unread = badge(bell, '');
    unread.root.place(54, -8, 48, 48);
    const count = (): void => {
        const n = unreadCount();
        unread.count.text = String(n);
        unread.root.active = n > 0;
    };
    count();
    whileAlive(bar, Profile.changed, count);
    whileAlive(bar, FriendBook.changed, count);

    const more = node(bar, 'More').place(869, 20, 96, 96).tap(() => openLobbyMenu(router));
    skin(more, 'lobby_chip');
    line(more, '\u2039', 52, Theme.ivory, Align.Center, 'Chevron').stretch().angle = 90;
}

/** Figma wallet chip (96 tall): icon, amount and a green plus, at the Figma offsets. */
function walletChip(parent: El, iconName: string, x: number, w: number, iconX: number, textX: number, plusX: number, onPlus: () => void): Txt {
    const chip = node(parent, 'Pill_' + iconName).place(x, 20, w, 96).tap(onPlus);
    skin(chip, 'lobby_chip');
    icon(chip, iconName).place(iconX, 17, 62, 62);
    line(chip, '+', 40, hex('83F05B'), Align.Left, 'Plus').place(plusX, 24, 30, 48);
    return line(chip, '', 32, Theme.ivory, Align.Left, 'Amount').place(textX, 29, plusX - textX - 4, 39).fit(Fit.Shrink);
}

/**
 * The Figma setup-screen template: scene, top bar, a big teal panel
 * (48,342 984x1040), a back button and a red title plate. Content is placed on
 * the screen root in the same stage coordinates as Figma.
 */
export function header(root: El, router: Router, title: string, onBack: (() => void) | null = null, panel = true): Button {
    backdrop(root);
    topBar(root, router);
    return sheet(root, title, onBack || (() => router.back()), panel);
}

/** The panel, back button (returned) and title plate of the setup template. */
export function sheet(root: El, title: string, onBack: () => void, panel = true): Button {
    if (panel) frame(root, FrameStyle.GameSheet, 48, 'Sheet', 7).place(48, 342, 984, 1040).block();
    const back = gameButton(root, '\u2039', FrameStyle.GameMenu, onBack, 76).place(48, 278, 108, 122);
    const plate = frame(root, FrameStyle.GameRed, 30, 'TitlePlate').place(170, 270, 740, 138);
    label(plate, title, 60, Theme.ivory, true, Align.Center, 'Title').stretch(10).fit(Fit.Shrink);
    return back;
}

/** On / Off pill switch (Figma settings toggle, 208x96). */
export function toggle(parent: El, name: string, on: boolean, onChange: (on: boolean) => void): El {
    const root = node(parent, 'Switch_' + name);
    const track = frame(root, FrameStyle.GameTeal, 48, 'Track').stretch();
    const knob = box(root, Theme.ivory, 38, 'Knob');
    const text = label(root, '', 32, Theme.ivory, false).fit(Fit.Over);
    let state = on;
    const paint = (): void => {
        track.style = state ? FrameStyle.GameGreen : FrameStyle.GameTeal;
        knob.place(state ? 122 : 10, 10, 76, 76);
        text.place(state ? 6 : 90, 0, 108, 96);
        text.text = state ? 'On' : 'Off';
    };
    paint();
    hit(root).tap(() => {
        state = !state;
        paint();
        onChange(state);
    });
    return root;
}

/** Figma empty state (13.8d/e): gold title, big icon and one action. */
export function emptyState(parent: El, title: string, iconName: string, action = '', onAction: (() => void) | null = null): El {
    const root = node(parent, 'Empty').place(0, 0, 1080, 1440);
    label(root, title, 56, Theme.goldLight, true, Align.Center, 'Title').place(90, 454, 900, 110);
    icon(root, iconName).place(388, 600, 304, 304);
    if (action) gameButton(root, action, FrameStyle.GameGreen, onAction, 44).place(100, 1078, 880, 116);
    return root;
}

/** Gold section heading inside a setup panel. */
export function section(parent: El, text: string, x: number, y: number, w = 880, size = 42): Txt {
    return label(parent, text, size, Theme.goldLight, true, Align.Left, 'Section_' + text).place(x, y, w, 64);
}

/** Row of option buttons: ivory when idle, green when chosen. `canPick` may refuse one. */
export function choice(parent: El, name: string, options: string[], selected: number, onChange: (i: number) => void,
    x: number, y: number, w: number, h: number, gap = 16, size = 36, canPick: ((i: number) => boolean) | null = null): El {
    const root = node(parent, 'Choice_' + name).place(x, y, w, h);
    const cell = (w - gap * (options.length - 1)) / options.length;
    const paint = (chosen: number): void => buttons.forEach((b, i) => {
        b.face.style = i === chosen ? FrameStyle.GameGreen : FrameStyle.GameWhite;
        b.text.color = i === chosen ? Theme.ivory : Theme.ink;
    });
    const buttons = options.map((text, i) => gameButton(root, text, FrameStyle.GameWhite, () => {
        if (canPick && !canPick(i)) return;
        paint(i);
        onChange(i);
    }, size, false).place(i * (cell + gap), 0, cell, h));
    paint(selected);
    return root;
}

/** A gold bar that fills its track up to `amount` (0-1). */
export function progressBar(parent: El, x: number, y: number, w: number, h: number, stroke = 4): { track: Frame; set: (amount: number) => void } {
    const track = frame(parent, FrameStyle.GameTeal, h / 2, 'Progress', stroke).place(x, y, w, h);
    const inset = stroke / 2;
    const fill = frame(track, FrameStyle.GameGold, h / 2 - inset, 'Fill', 0).place(inset, inset, 0, h - inset * 2).fromLeft();
    fill.shadow = false;
    return {
        track,
        set: amount => {
            const full = Math.max(0, Math.min(1, amount)) * (w - inset * 2);
            fill.active = full >= 1;
            fill.setSize(full, h - inset * 2);
        },
    };
}
