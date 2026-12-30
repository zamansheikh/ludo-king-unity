import { Sound } from '../app/audio';
import { BUNDLES, CatalogItem, Currency, ItemCategory, backgroundFor, currencyName, findItem, fullTitle, itemsIn, previewOf, priceText } from '../app/catalog';
import { Profile } from '../app/profile';
import { commas } from '../core/format';
import { Align, El, Img, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { Router, ToastKind, UiScreen } from '../ui/router';
import { Theme } from '../ui/theme';
import { pop } from '../ui/tween';
import { box, frame, gameButton, icon, image, label, node } from '../ui/ui';
import { openNewItem } from './result';
import { getGems, header, sheet } from './widgets';

const TABS: [string, ItemCategory][] = [['Dice', ItemCategory.Dice], ['Pawns', ItemCategory.Pawn], ['Boards', ItemCategory.Board], ['Themes', ItemCategory.Theme]];

/**
 * Shop (Figma 9.1-9.3b): category tabs down the left, a big preview of the
 * chosen item, and a grid of cards. A tap shows the item in the preview and
 * buys or equips it. Bundles open on their own page.
 */
export class ShopScreen extends UiScreen {
    private tab = 0;
    private selected: CatalogItem | undefined;
    private content!: El;
    private title!: Txt;

    build(): void {
        header(this.root, this.router, TABS[this.tab][0]);
        this.title = this.root.find('TitlePlate')!.find('Title') as Txt;
        this.content = node(this.root, 'Content').place(0, 0, 1080, 1440);
        this.refresh();
    }

    private readonly refresh = (): void => {
        const { content } = this;
        if (content.dead) return;
        const [name, category] = TABS[this.tab];
        content.clear();
        this.title.text = name;
        // Equipping a theme changes the scene right behind the shop.
        (this.root.find('Background') as Img).show(backgroundFor(Profile.data.theme, false));
        TABS.map(t => t[0]).concat('Bundles').forEach((text, i) => {
            gameButton(content, text, i === this.tab ? FrameStyle.GameGreen : FrameStyle.GameMenu, () => {
                if (i === TABS.length) {
                    this.router.show(() => new BundlesScreen(), true);
                    return;
                }
                this.tab = i;
                this.selected = undefined;
                this.refresh();
            }, 32, false).place(76, 462 + i * 172, 204, 146);
        });

        const items = itemsIn(category).slice(0, 6);
        if (!this.selected || items.indexOf(this.selected) < 0) this.selected = items.filter(i => Profile.isEquipped(i))[0] || items[0];
        const preview = frame(content, FrameStyle.GameTeal, 30, 'Preview').place(300, 452, 696, 286);
        previewArt(preview, this.selected);
        items.forEach((item, i) => this.card(item, 300 + (i % 3) * 236, 762 + Math.floor(i / 3) * 284));

        if (category === ItemCategory.Board || category === ItemCategory.Theme) {
            label(content, 'A board changes the board. A theme changes the scene behind it.', 33, Theme.goldLight, true, Align.Center, 'Note').place(296, 1086, 700, 140);
        }
    };

    private card(item: CatalogItem, x: number, y: number): void {
        const card = frame(this.content, item === this.selected ? FrameStyle.GameMenu : FrameStyle.GameTeal, 30, 'Card_' + item.id).place(x, y, 224, 268);
        const art = image(card, previewOf(item), 'Art');
        if (item.category === ItemCategory.Theme) art.place(61, 12, 102, 136);
        else art.place(48, 18, 128, 128);
        label(card, item.title, 34, Theme.ivory, false, Align.Center, 'Name').place(0, 152, 224, 54);

        const owned = Profile.owns(item.id);
        const equipped = Profile.isEquipped(item);
        const locked = !owned && item.unlockLevel > 0;
        const status = equipped ? 'EQUIPPED' : owned ? 'Owned' : locked ? 'Lv ' + item.unlockLevel : priceText(item);
        label(card, status, 28, Theme.goldLight, false, Align.Center, 'Status').place(0, 206, 224, 48);
        if (locked || (owned && !equipped)) icon(card, locked ? 'lock' : 'check', 'Mark').place(156, 8, 60, 60);

        card.tap(() => {
            this.selected = item;
            Sound.play('pop');
            if (owned && !equipped) Profile.equip(item);
            this.refresh();
            if (locked) this.router.toast(`Reach level ${item.unlockLevel} to unlock this.`, 2);
            else if (!owned) openPurchase(this.router, item, this.refresh);
        }, true);
    }
}

function previewArt(panel: El, item: CatalogItem): void {
    if (item.category === ItemCategory.Pawn) {
        ['red', 'green', 'yellow', 'blue'].forEach((c, i) => image(panel, `art/pawns/${item.id}_${c}`, 'Pawn_' + c).place(36 + i * 165, 50, 122, 153));
        return;
    }
    const size = item.category === ItemCategory.Board ? 260 : item.category === ItemCategory.Theme ? 248 : 224;
    pop(image(panel, previewOf(item), 'Item').place((696 - size) / 2, (286 - size) / 2, size, size), 0.3);
}

/** Bundles (Figma 9.4): three discounted sets of items. */
export class BundlesScreen extends UiScreen {
    build(): void {
        const { root, router } = this;
        header(root, router, 'Bundles');
        BUNDLES.forEach((bundle, i) => {
            const kinds = bundle.contents.map(id => ['dice', 'pawn', 'board', 'theme', 'frame'][findItem(id)!.category]).join(' + ');
            const row = shopRow(root, i, bundle, bundle.title, kinds.charAt(0).toUpperCase() + kinds.slice(1));
            const owned = Profile.bundleOwned(bundle);
            if (!owned) {
                const old = label(row, `${bundle.oldPrice} ${currencyName(bundle)}`, 30, Theme.ivory, false, Align.Center, 'OldPrice').place(646, 12, 218, 56);
                const w = old.textWidth;
                box(old, Theme.ivory, 0, 'Strike').middle(w, 3);
            }
            rowButton(row, owned ? 'Owned' : priceText(bundle), owned ? null : () => openPurchase(router, bundle, () => router.replace(() => new BundlesScreen())));
        });
    }
}

/** Coin packs, opened from the wallet's "+" and from "not enough coins". Laid out like Bundles. */
export class CoinsScreen extends UiScreen {
    build(): void {
        header(this.root, this.router, 'Get Coins');
        itemsIn(ItemCategory.CoinPack).forEach((pack, i) => {
            rowButton(shopRow(this.root, i, pack, pack.title, fullTitle(pack)), priceText(pack), () => openPurchase(this.router, pack));
        });
    }
}

/** A wide shop row: art, title, detail and a price button. */
function shopRow(root: El, index: number, item: CatalogItem, title: string, detail: string): El {
    const row = frame(root, FrameStyle.GameTeal, 30, 'Row_' + item.id).place(96, 460 + index * 288, 888, 234);
    image(row, previewOf(item), 'Icon').place(16, 12, 210, 210);
    label(row, title, 36, Theme.ivory, false, Align.Left, 'Title').place(250, 8, 390, 126);
    label(row, detail, 30, Theme.goldLight, false, Align.Left, 'Detail').place(250, 117, 396, 98);
    return row;
}

function rowButton(row: El, text: string, onTap: (() => void) | null): void {
    gameButton(row, text, onTap ? FrameStyle.GameGreen : FrameStyle.GameDisabled, onTap, 32, false).place(650, 69, 218, 96);
}

/**
 * Confirm Purchase (Figma 9.5) and Purchase Failed (9.5b), for anything the game
 * sells. `onChanged` runs after the item was bought (and equipped or put away).
 */
export function openPurchase(router: Router, item: CatalogItem, onChanged: () => void = () => { /* nothing to redraw */ }): void {
    const layer = purchaseSheet(router, 'Confirm Purchase', item, priceText(item));
    if (item.category === ItemCategory.Bundle) {
        const names = item.contents.map(id => fullTitle(findItem(id)!) + (Profile.owns(id) ? ' (owned)' : '')).join(' + ');
        label(layer, names, 32, Theme.ivory, false, Align.Center, 'Contents').place(90, 1064, 900, 100);
    }
    gameButton(layer, 'Buy', FrameStyle.GameGreen, () => {
        router.closePopup(layer);
        if (!Profile.trySpend(item.currency, item.price)) {
            purchaseFailed(router, item);
            return;
        }
        Sound.play('coins');
        if (item.category === ItemCategory.CoinPack) {
            Profile.addCoins(item.amount);
            router.toast(`+${commas(item.amount)} coins!`, 2, ToastKind.Success);
            onChanged();
            return;
        }
        for (const id of item.contents.length > 0 ? item.contents : [item.id]) Profile.grant(id);
        openNewItem(router, item, onChanged);
    }).place(100, 1194, 428, 120);
    gameButton(layer, 'Cancel', FrameStyle.GameWhite, () => router.closePopup(layer)).place(552, 1194, 428, 120);
}

function purchaseFailed(router: Router, item: CatalogItem): void {
    const layer = purchaseSheet(router, 'Purchase Failed', item, 'Not enough ' + currencyName(item));
    const gems = item.currency === Currency.Gems;
    gameButton(layer, gems ? 'Get Gems' : 'Get Coins', FrameStyle.GameGreen, () => {
        router.closePopup(layer);
        if (gems) getGems(router);
        else router.show(() => new CoinsScreen(), true);
    }).place(100, 1194, 428, 120);
    gameButton(layer, 'Cancel', FrameStyle.GameWhite, () => router.closePopup(layer)).place(552, 1194, 428, 120);
}

function purchaseSheet(router: Router, title: string, item: CatalogItem, line: string): El {
    const layer = router.openPopup(title);
    sheet(layer, title, () => router.closePopup(layer));
    image(layer, previewOf(item), 'Item').place(378, 512, 324, 324);
    label(layer, fullTitle(item), 44, Theme.ivory, true, Align.Center, 'Name').place(90, 876, 900, 72);
    label(layer, line, 46, Theme.goldLight, true, Align.Center, 'Line').place(90, 980, 900, 80);
    return layer;
}
