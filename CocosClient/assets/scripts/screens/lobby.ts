import { Color } from 'cc';
import { Profile } from '../app/profile';
import { OnlineClient } from '../net/online-client';
import { WebBridge } from '../net/web-bridge';
import { Align, El } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { ToastKind, UiScreen } from '../ui/router';
import { Theme } from '../ui/theme';
import { Ease, Tween, pop } from '../ui/tween';
import { badge, frame, icon, image, label, line, node, skin } from '../ui/ui';
import { openWelcome } from './lobby-popups';
import { nav } from './nav';
import { backdrop, topBar, whileAlive } from './widgets';

const REJOIN_SECONDS = 12;

/** Lobby (Figma 1.2): player bar, four mode cards and the bottom navigation. */
export class LobbyScreen extends UiScreen {
    private static offeredDaily = false;

    build(): void {
        const { root, router } = this;
        backdrop(root);
        topBar(root, router);
        this.modeCard('mode_yellow', 'globe', 'Play Online', Theme.brown, 48, 420, () => nav.online(router));
        this.modeCard('mode_green', 'friends', 'Play with Friends', Theme.ivory, 552, 420, () => nav.friends(router));
        this.modeCard('mode_purple', 'robot', 'Vs Computer', Theme.ivory, 48, 806, () => nav.computer(router));
        this.modeCard('mode_red', 'two_pawns', 'Local Multiplayer', Theme.ivory, 552, 806, () => nav.local(router));

        const bar = node(root, 'Navigation').place(48, 1202, 984, 180).block();
        skin(bar, 'lobby_nav');
        this.navButton(bar, 0, 'shop', 'Shop', () => nav.shop(router));
        this.navButton(bar, 1, 'events', 'Events', () => nav.events(router));
        const rewards = this.navButton(bar, 2, 'rewards', 'Rewards', () => nav.dailyReward(router));
        this.navButton(bar, 3, 'trophy', 'Leaderboard', () => nav.leaderboard(router));
        this.navButton(bar, 4, 'profile', 'Profile', () => nav.profile(router));

        const dot = badge(rewards, '1').root.place(152, -8, 48, 48);
        const refresh = (): void => { dot.active = Profile.canClaimDaily; };
        refresh();
        whileAlive(dot, Profile.changed, refresh);
    }

    onShow(): void {
        const d = Profile.data;
        if (d.activeMatch) {
            // The game was closed mid-match: the server puts us back at the table.
            this.showRejoining();
            OnlineClient.ensureConnected();
            return;
        }
        // Stay connected here, so friends see us online and their invites arrive.
        if (OnlineClient.room) OnlineClient.leaveRoom();
        OnlineClient.ensureConnected(() => OnlineClient.requestFriends());
        if (!d.seenTutorial) {
            d.seenTutorial = true;
            Profile.save();
            Tween.delay(0.6, () => { if (this.router.current === this) openWelcome(this.router); });
        } else if (!LobbyScreen.offeredDaily && Profile.canClaimDaily) {
            LobbyScreen.offeredDaily = true;
            Tween.delay(0.6, () => { if (this.router.current === this) nav.dailyReward(this.router); });
        }
    }

    /** Figma 13.4: a spinner while the server looks for our table. */
    private showRejoining(): void {
        const layer = this.router.openPopup('Rejoining', false);
        const ring = image(layer, 'art/ui/avatar_timer_ring', 'Spinner').place(436, 496, 208, 208);
        ring.tint = Theme.goldLight;
        ring.ring(0.78);
        Tween.run(ring, 'spin', REJOIN_SECONDS, Ease.Linear, t => { ring.angle = -t * REJOIN_SECONDS * 300; }, () => {
            if (!this.router.isOpen(layer)) return;
            this.router.closePopup(layer);
            this.router.toast("Can't reach the game server. Still trying...", 3, ToastKind.Error);
        });
        const plate = frame(layer, FrameStyle.GameTeal, 30, 'Plate').place(160, 752, 760, 110);
        label(plate, 'Rejoining your game...', 44, Theme.ivory, true).stretch();
    }

    onBack(): boolean {
        this.router.confirm('Leave Royal Ludo?', 'Come back soon, the palace awaits.', 'Exit', 'Stay', () => WebBridge.requestClose());
        return true;
    }

    private modeCard(art: string, iconName: string, text: string, ink: Color, x: number, y: number, onTap: () => void): void {
        const card = node(this.root, 'Mode_' + text).place(x, y, 480, 360).tap(onTap);
        skin(card, art, 'Face');
        icon(card, iconName).place(126, 18, 228, 228);
        line(card, text, 40, ink).place(0, 252, 480, 86).dropShadow(3, 3, 0.25);
        pop(card, 0.45);
    }

    private navButton(bar: El, index: number, iconName: string, text: string, onTap: () => void): El {
        const cell = node(bar, 'Nav_' + text).place(7 + index * 194, 21, 194, 138).tap(onTap);
        icon(cell, iconName).place(49, 4, 96, 96);
        line(cell, text, 26, Theme.ivory, Align.Center).place(0, 104, 194, 31);
        return cell;
    }
}
