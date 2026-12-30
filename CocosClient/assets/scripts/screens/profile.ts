import { Sound } from '../app/audio';
import { CatalogItem, ITEMS, ItemCategory, findItem, fullTitle, itemsIn, previewOf } from '../app/catalog';
import { Profile, XP_PER_LEVEL } from '../app/profile';
import { commas } from '../core/format';
import { Align, Fit } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { ToastKind, UiScreen } from '../ui/router';
import { avatarPath } from '../ui/sprites';
import { TextField } from '../ui/text-field';
import { Theme, withAlpha } from '../ui/theme';
import { avatarCircle, avatarFrame, frame, framedAvatar, gameButton, icon, image, label } from '../ui/ui';
import { FriendListScreen } from './friends';
import { nav } from './nav';
import { SettingsScreen } from './settings';
import { ShopScreen, openPurchase } from './shop';
import { emptyState, header, progressBar } from './widgets';

/** Profile (Figma 10.1): avatar, name, level, stats and links. */
export class ProfileScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        const d = Profile.data;
        const open = (make: () => UiScreen) => (): void => router.show(make, true);
        header(root, router, 'Profile');
        framedAvatar(root, avatarPath(d.avatar), d.frame, 186, 8).place(102, 450, 186, 186);
        icon(root, 'edit').place(238, 552, 96, 96).tap(open(() => new ChooseAvatarScreen()));

        // Name and level sit centred over the bar as one line.
        const name = new TextField(root, d.name, { size: 50, maxLength: 14 }, typed => {
            const text = typed.trim();
            if (text === d.name) name.set(d.name);
            else if (text.length < 2) {
                router.toast('Names need at least 2 letters.', 2, ToastKind.Error);
                name.set(d.name);
            } else {
                d.name = text;
                Profile.save();
                router.toast('Name saved', 1.6, ToastKind.Success);
                router.replace(() => new ProfileScreen());
            }
        }, 'Name');
        const level = label(root, '\u2022    Lv ' + Profile.level, 50, Theme.ivory, true, Align.Left, 'Level').fit(Fit.Over);
        const nameWidth = Math.min(name.textWidth + 40, 420);
        const left = 644 - (nameWidth + level.textWidth) / 2;
        name.place(left, 454, nameWidth, 74);
        level.place(left + nameWidth, 454, 260, 74);

        progressBar(root, 354, 542, 580, 26).set(Math.max(0.04, Profile.levelProgress));
        label(root, `${d.xp % XP_PER_LEVEL} / ${XP_PER_LEVEL} EXP`, 32, Theme.ivory, false, Align.Center, 'Exp').place(352, 574, 576, 62);

        const rate = d.games > 0 ? (100 * d.wins) / d.games : 0;
        [['Games', commas(d.games)], ['Wins', commas(d.wins)], ['Win Rate', Math.round(rate * 10) / 10 + '%'], ['Captures', commas(d.captures)]].forEach(([text, value], i) => {
            const stat = frame(root, FrameStyle.GameTeal, 30, 'Stat_' + text).place(92 + i * 226, 688, 214, 148);
            label(stat, text, 30, Theme.ivory, false, Align.Center, 'Label').place(0, 18, 214, 48);
            label(stat, value, 46, Theme.goldLight, true, Align.Center, 'Value').place(0, 64, 214, 68);
        });

        const links: [string, () => UiScreen][] = [
            ['Avatar', () => new ChooseAvatarScreen()], ['My Collection', () => new CollectionScreen()], ['Achievements', () => new AchievementsScreen()],
            ['Match History', () => new MatchHistoryScreen()], ['Friends', () => new FriendListScreen()], ['Settings', () => new SettingsScreen()],
        ];
        links.forEach(([text, make], i) => {
            gameButton(root, text, FrameStyle.GameMenu, open(make), 38, false).place(94 + (i % 2) * 454, 886 + Math.floor(i / 2) * 152, 436, 130);
        });
    }
}

const FRAME_ORDER = ['frame_gold', 'frame_ruby', 'frame_emerald', 'frame_sapphire', 'frame_amethyst', 'frame_ivory'];

/** Choose Avatar (Figma 10.2): 24 portraits and the avatar frames. */
export class ChooseAvatarScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        const d = Profile.data;
        const again = (): void => router.replace(() => new ChooseAvatarScreen());
        header(root, router, 'Choose Avatar');
        for (let i = 0; i < 24; i++) {
            const id = i + 1;
            const x = 106 + (i % 6) * 146;
            const y = 456 + Math.floor(i / 6) * 152;
            if (id === d.avatar) frame(root, FrameStyle.GameGold, 999, 'Selected', 0).place(x - 7, y - 7, 146, 146);
            avatarCircle(root, id, 'Avatar_' + id).place(x, y, 132, 132).tap(() => {
                d.avatar = id;
                Profile.save();
                Sound.play('pop');
                again();
            }, true);
        }
        label(root, 'Frames', 44, Theme.ivory, true, Align.Center, 'FramesTitle').place(90, 1072, 900, 72);
        FRAME_ORDER.forEach((id, i) => {
            const item = findItem(id)!;
            const owned = Profile.owns(id);
            const slot = avatarFrame(root, id, 124, 9, 'Slot_' + id).place(106 + i * 146, 1164, 124, 124);
            if (!owned) icon(slot, 'lock').place(22, 22, 80, 80);
            else if (id === d.frame) icon(slot, 'check').place(32, 32, 60, 60);
            slot.tap(() => {
                if (!owned) {
                    openPurchase(router, item, again);
                    return;
                }
                Profile.equip(item);
                again();
            });
        });
    }
}

/** Match History (Figma 10.3), with the empty state when there are no games yet. */
export class MatchHistoryScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Match History');
        const list = Profile.data.history;
        if (list.length === 0) {
            emptyState(root, 'No matches yet', 'history', 'Play Online', () => nav.online(router));
            return;
        }
        list.slice(0, 5).forEach((m, i) => {
            const row = frame(root, FrameStyle.GameTeal, 30, 'Match_' + i).place(96, 462 + i * 174, 888, 146);
            icon(row, m.mode === 'Team' ? 'team' : m.mode === 'Quick' ? 'lightning' : 'dice').place(16, 12, 122, 122);
            label(row, `${m.mode}   \u2022   ${m.result}`, 36, Theme.ivory, false, Align.Left, 'Title').place(162, 8, 690, 79);
            const coins = m.coins === 0 ? '' : `    /    ${m.coins > 0 ? '+' : '\u2212'}${commas(Math.abs(m.coins))}`;
            label(row, m.opponents + coins, 30, Theme.goldLight, false, Align.Left, 'Detail').place(162, 73, 666, 61).fit(Fit.Shrink);
        });
    }
}

interface Badge { id: string; title: string; icon: string; goal: number; reward: number; progress: () => number }

const BADGES: Badge[] = [
    { id: 'ach_first_win', title: 'First win', icon: 'gold', goal: 1, reward: 500, progress: () => Profile.data.wins },
    { id: 'ach_collector', title: 'Collector', icon: 'silver', goal: 10, reward: 1000, progress: () => ITEMS.filter(i => Profile.owns(i.id)).length },
    { id: 'ach_champion', title: 'Champion', icon: 'bronze', goal: 10, reward: 2000, progress: () => Profile.data.onlineWins },
    { id: 'ach_streak', title: 'Streak', icon: 'trophy', goal: 5, reward: 1000, progress: () => Profile.data.bestStreak },
    { id: 'ach_royal', title: 'Royal', icon: 'crown', goal: 10, reward: 3000, progress: () => Profile.level },
    { id: 'ach_veteran', title: 'Veteran', icon: 'achievements', goal: 100, reward: 5000, progress: () => Profile.data.games },
];

/** Achievements (Figma 10.4): six badges that pay coins once. */
export class AchievementsScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Achievements');
        const ready: Badge[] = [];
        BADGES.forEach((b, i) => {
            const progress = Math.min(b.goal, b.progress());
            const claimed = Profile.owns(b.id);
            const done = progress >= b.goal;
            const locked = progress === 0;
            if (done && !claimed) ready.push(b);
            const card = frame(root, FrameStyle.GameTeal, 30, 'Badge_' + b.id).place(100 + (i % 3) * 296, 466 + Math.floor(i / 3) * 330, 284, 318);
            const art = icon(card, locked ? 'lock' : b.icon).place(29, 6, 226, 226);
            label(card, b.title, 30, Theme.ivory, false, Align.Center, 'Title').place(2, 232, 280, 40);
            const status = claimed ? 'Done' : done ? 'Claim' : locked ? 'Locked' : `${progress} / ${b.goal}`;
            label(card, status, 26, Theme.goldLight, false, Align.Center, 'Status').place(2, 272, 280, 42);
            if (done || locked) return;
            art.tint = withAlpha(art.tint, 0.55);
            progressBar(card, 40, 194, 204, 26, 3).set(Math.max(0.11, progress / b.goal));
        });
        const reward = ready.reduce((sum, b) => sum + b.reward, 0);
        gameButton(root, reward > 0 ? `Claim  +${commas(reward)}` : 'Claim', reward > 0 ? FrameStyle.GameGreen : FrameStyle.GameDisabled, reward === 0 ? null : () => {
            for (const b of ready) Profile.grant(b.id);
            Profile.addCoins(reward);
            Sound.play('coins');
            router.toast(`+${commas(reward)} coins!`, 2, ToastKind.Success);
            router.replace(() => new AchievementsScreen());
        }, 44).place(100, 1178, 880, 116);
    }
}

const PER_PAGE = 5;

/** My Collection (Figma 10.5): what's equipped, what else you own. */
export class CollectionScreen extends UiScreen {
    private picked: CatalogItem | null = null;
    private page = 0;

    build(): void {
        const { root, router } = this;
        header(root, router, 'My Collection');
        label(root, 'Equipped', 44, Theme.ivory, true, Align.Center, 'EquippedTitle').place(90, 448, 900, 72);
        [ItemCategory.Dice, ItemCategory.Pawn, ItemCategory.Board].forEach((category, i) => {
            const item = itemsIn(category).filter(x => Profile.isEquipped(x))[0];
            if (!item) return;
            const card = frame(root, FrameStyle.GameTeal, 30, 'Equipped_' + item.id).place(100 + i * 296, 544, 284, 308);
            image(card, previewOf(item), 'Art').place(34, 6, 216, 216);
            label(card, item.title, 30, Theme.ivory, false, Align.Center, 'Title').place(2, 222, 280, 40);
            label(card, 'Equipped', 26, Theme.goldLight, false, Align.Center, 'Status').place(2, 262, 280, 42);
        });

        label(root, 'Owned', 44, Theme.ivory, true, Align.Center, 'OwnedTitle').place(90, 876, 900, 72);
        const owned = ITEMS.filter(i => i.category !== ItemCategory.CoinPack && Profile.owns(i.id) && !Profile.isEquipped(i));
        if (this.picked && owned.indexOf(this.picked) < 0) this.picked = null;
        const pages = Math.max(1, Math.ceil(owned.length / PER_PAGE));
        this.page = Math.min(this.page, pages - 1);
        if (pages > 1) {
            const turn = (by: number) => (): void => {
                this.page = (this.page + by + pages) % pages;
                this.picked = null;
                this.rebuild();
            };
            gameButton(root, '\u2039', FrameStyle.GameMenu, turn(-1), 50).place(100, 872, 88, 80);
            gameButton(root, '\u203A', FrameStyle.GameMenu, turn(1), 50).place(892, 872, 88, 80);
        }
        owned.slice(this.page * PER_PAGE, (this.page + 1) * PER_PAGE).forEach((item, i) => {
            const x = 112 + i * 176;
            if (item === this.picked) frame(root, FrameStyle.GameGold, 30, 'Picked', 0).place(x - 8, 968, 166, 166);
            image(root, previewOf(item), 'Owned_' + item.id).place(x, 976, 150, 150).tap(() => {
                this.picked = item;
                this.rebuild();
            });
        });
        const none = owned.length === 0;
        if (none) label(root, 'Win coins and visit the shop for more', 32, Theme.goldLight, false, Align.Center, 'None').place(90, 1010, 900, 80);

        const { picked } = this;
        const text = none ? 'Visit Shop' : picked ? 'Equip ' + fullTitle(picked) : 'Pick an item';
        gameButton(root, text, none || picked ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () => {
            if (none) router.show(() => new ShopScreen(), true);
            else if (picked) {
                Profile.equip(picked);
                Sound.play('pop');
                this.picked = null;
                this.rebuild();
            }
        }, 44).place(100, 1184, 880, 116);
    }

    private rebuild(): void {
        this.root.clear();
        this.build();
    }
}
