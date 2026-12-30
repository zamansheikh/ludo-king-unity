import { commas } from '../core/format';

export enum Currency { Coins, Gems }
export enum ItemCategory { Dice, Pawn, Board, Theme, Frame, CoinPack, Bundle }

export interface CatalogItem {
    id: string;
    title: string;
    category: ItemCategory;
    currency: Currency;
    price: number;
    /** For coin packs: coins granted. */
    amount: number;
    /** Not sold: unlocks by itself at this level. 0 for items with a price. */
    unlockLevel: number;
    /** For bundles: the price before the discount. */
    oldPrice: number;
    /** For bundles: ids of the items inside. */
    contents: string[];
}

export const FREE_ITEMS = ['dice_classic', 'pawn_classic', 'board_royal_palace', 'theme_day', 'frame_gold'];

function make(id: string, title: string, category: ItemCategory, currency: Currency, price: number, more: Partial<CatalogItem> = {}): CatalogItem {
    return { id, title, category, currency, price, amount: 0, unlockLevel: 0, oldPrice: 0, contents: [], ...more };
}

const C = ItemCategory;
const coins = Currency.Coins;
const gems = Currency.Gems;

/** Everything the shop sells. */
export const ITEMS: CatalogItem[] = [
    make('dice_classic', 'Classic', C.Dice, coins, 0),
    make('dice_ruby', 'Ruby', C.Dice, gems, 90),
    make('dice_golden', 'Golden', C.Dice, coins, 4000),
    make('dice_galaxy', 'Galaxy', C.Dice, coins, 0, { unlockLevel: 10 }),
    make('dice_sapphire', 'Sapphire', C.Dice, coins, 500),
    make('dice_emerald', 'Emerald', C.Dice, gems, 120),

    make('pawn_classic', 'Classic', C.Pawn, coins, 0),
    make('pawn_crown', 'Crown', C.Pawn, gems, 90),
    make('pawn_gem', 'Gem', C.Pawn, coins, 2500),
    make('pawn_elephant', 'Elephant', C.Pawn, coins, 0, { unlockLevel: 10 }),
    make('pawn_royal', 'Royal', C.Pawn, coins, 500),
    make('pawn_jade', 'Jade', C.Pawn, gems, 120),

    make('board_royal_palace', 'Palace', C.Board, coins, 0),
    make('board_moonlit_garden', 'Garden', C.Board, gems, 90),
    make('board_desert_fort', 'Fort', C.Board, coins, 5000),

    make('theme_day', 'Day', C.Theme, coins, 0),
    make('theme_night', 'Night', C.Theme, gems, 90),
    make('theme_desert', 'Desert', C.Theme, coins, 5000),

    make('frame_gold', 'Gold', C.Frame, coins, 0),
    make('frame_ruby', 'Ruby', C.Frame, coins, 1000),
    make('frame_emerald', 'Emerald', C.Frame, coins, 1000),
    make('frame_sapphire', 'Sapphire', C.Frame, coins, 1000),
    make('frame_ivory', 'Ivory', C.Frame, coins, 1500),
    make('frame_amethyst', 'Amethyst', C.Frame, gems, 20),

    make('coins_small', 'Pouch', C.CoinPack, gems, 10, { amount: 2000 }),
    make('coins_medium', 'Chest', C.CoinPack, gems, 50, { amount: 12000 }),
    make('coins_large', 'Treasury', C.CoinPack, gems, 100, { amount: 30000 }),
];

/** Discounted sets of items. */
export const BUNDLES: CatalogItem[] = [
    make('bundle_starter', 'Starter', C.Bundle, gems, 90, { oldPrice: 130, contents: ['dice_ruby', 'pawn_crown'] }),
    make('bundle_palace', 'Palace', C.Bundle, gems, 150, { oldPrice: 200, contents: ['board_moonlit_garden', 'dice_emerald'] }),
    make('bundle_royal', 'Royal', C.Bundle, gems, 220, { oldPrice: 300, contents: ['board_desert_fort', 'pawn_jade', 'dice_golden'] }),
];

export const itemsIn = (category: ItemCategory): CatalogItem[] => ITEMS.filter(i => i.category === category);
export const findItem = (id: string): CatalogItem | undefined => ITEMS.filter(i => i.id === id)[0];
export const currencyName = (item: CatalogItem): string => (item.currency === Currency.Coins ? 'coins' : 'gems');
export const priceText = (item: CatalogItem): string => `${commas(item.price)} ${currencyName(item)}`;

/** Name used on its own, away from the item's shop tab. */
export function fullTitle(item: CatalogItem): string {
    if (item.category === C.CoinPack) return commas(item.amount) + ' coins';
    return item.title + ' ' + ['Dice', 'Pawns', 'Board', 'Theme', 'Frame', '', 'Bundle'][item.category];
}

/** Shop tier: Common, Rare, Epic or Legendary. */
export function rarity(item: CatalogItem): string {
    if (item.currency === Currency.Gems || item.price >= 4000) return 'Legendary';
    if (item.unlockLevel > 0 || item.price >= 2500) return 'Epic';
    return item.price > 0 ? 'Rare' : 'Common';
}

/** Path of the preview picture. */
export function previewOf(item: CatalogItem): string {
    switch (item.category) {
        case C.Dice: return `art/dice/${item.id}_6`;
        case C.Pawn: return `art/pawns/${item.id}_red`;
        case C.Board: return `art/board/${item.id}`;
        case C.Theme: return backgroundFor(item.id, false);
        case C.Frame: return `art/avatars/${item.id}`;
        case C.Bundle: return 'art/icons/icon_bundle';
        default: return 'art/icons/icon_' + (item.amount >= 30000 ? 'chest' : item.amount >= 12000 ? 'bundle' : 'coin');
    }
}

/** The scene a theme shows behind the lobby, menus and board. */
export function backgroundFor(themeId: string, blurred: boolean): string {
    const scene = themeId === 'theme_night' ? 'bg_palace_night' : themeId === 'theme_desert' ? 'bg_desert_fort' : 'bg_palace';
    return 'art/backgrounds/' + scene + (blurred ? '_blur' : '');
}
