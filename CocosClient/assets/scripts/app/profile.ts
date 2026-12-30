import { Signal } from '../core/signal';
import { BUNDLES, CatalogItem, Currency, FREE_ITEMS, ITEMS, ItemCategory, findItem } from './catalog';

/** One line of Match History. */
export interface MatchRecord { mode: string; result: string; opponents: string; coins: number }

export class ProfileData {
    deviceId = '';
    name = 'Player';
    avatar = 1;
    frame = 'frame_gold';
    coins = 5000;
    gems = 50;
    xp = 0;
    games = 0;
    wins = 0;
    winStreak = 0;
    bestStreak = 0;
    captures = 0;
    sixes = 0;
    onlineGames = 0;
    onlineWins = 0;
    owned: string[] = [];
    dice = 'dice_classic';
    pawn = 'pawn_classic';
    board = 'board_royal_palace';
    /** The scene behind the board. */
    theme = 'theme_day';
    music = true;
    sound = true;
    vibration = true;
    chat = true;
    language = 'English';
    dailyStreak = 0;
    lastDailyClaim = '';
    seenTutorial = false;
    history: MatchRecord[] = [];
    eventWeek = '';
    eventWins = 0;
    eventClaimed = false;
    /** The online match still running for this player, to rejoin after a restart. */
    activeMatch = '';
}

const KEY = 'royal_ludo.profile.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

export const XP_PER_LEVEL = 500;
export const EVENT_GOAL = 5;
export const DAILY_COINS = [500, 750, 1000, 1500, 2000, 3000, 5000];
export const DAILY_DAY7_GEMS = 10;

const dayText = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * The local player's profile and wallet, saved in the browser. Cosmetics,
 * stats and daily rewards live here. Online matches settle coins through the
 * server, which reports the new balance back.
 */
class ProfileStore {
    readonly changed = new Signal();
    private loaded: ProfileData | null = null;

    get data(): ProfileData {
        if (!this.loaded) this.load();
        return this.loaded!;
    }

    get level(): number { return 1 + Math.floor(this.data.xp / XP_PER_LEVEL); }
    get levelProgress(): number { return (this.data.xp % XP_PER_LEVEL) / XP_PER_LEVEL; }

    load(): void {
        const d = new ProfileData();
        d.name = 'Player' + (1000 + Math.floor(Math.random() * 8999));
        try {
            const saved = JSON.parse(window.localStorage.getItem(KEY) || 'null');
            if (saved) Object.assign(d, saved);
        } catch (e) { /* storage blocked or damaged: start fresh */ }
        if (!d.deviceId) d.deviceId = newId();
        for (const free of FREE_ITEMS) if (d.owned.indexOf(free) < 0) d.owned.push(free);
        this.loaded = d;
        this.unlockLevelItems();
        this.save();
    }

    save(): void {
        try {
            window.localStorage.setItem(KEY, JSON.stringify(this.data));
        } catch (e) { /* storage blocked: the profile lasts until the page closes */ }
        this.changed.emit();
    }

    /** Adds items whose level has been reached; returns the new ones. */
    unlockLevelItems(): CatalogItem[] {
        const d = this.data;
        const news = ITEMS.filter(i => i.unlockLevel > 0 && i.unlockLevel <= this.level && d.owned.indexOf(i.id) < 0);
        for (const item of news) d.owned.push(item.id);
        if (news.length > 0) this.save();
        return news;
    }

    owns(id: string): boolean { return this.data.owned.indexOf(id) >= 0; }

    setCoins(coins: number): void {
        this.data.coins = Math.max(0, coins);
        this.save();
    }

    addCoins(delta: number): void { this.setCoins(this.data.coins + delta); }

    setActiveMatch(matchId: string): void {
        if (this.data.activeMatch === matchId) return;
        this.data.activeMatch = matchId;
        this.save();
    }

    trySpend(currency: Currency, amount: number): boolean {
        const purse = currency === Currency.Coins ? 'coins' : 'gems';
        if (this.data[purse] < amount) return false;
        this.data[purse] -= amount;
        this.save();
        return true;
    }

    grant(id: string): void {
        if (!this.owns(id)) this.data.owned.push(id);
        this.save();
    }

    equip(item: CatalogItem): void {
        const d = this.data;
        switch (item.category) {
            case ItemCategory.Dice: d.dice = item.id; break;
            case ItemCategory.Pawn: d.pawn = item.id; break;
            case ItemCategory.Board: d.board = item.id; break;
            case ItemCategory.Theme: d.theme = item.id; break;
            case ItemCategory.Frame: d.frame = item.id; break;
            case ItemCategory.Bundle:
                for (const id of item.contents) this.equip(findItem(id)!);
                return;
        }
        this.save();
    }

    isEquipped(item: CatalogItem): boolean {
        const d = this.data;
        return [d.dice, d.pawn, d.board, d.theme, d.frame].indexOf(item.id) >= 0;
    }

    /** Records a finished match. Returns the xp gained. */
    recordMatch(won: boolean, online: boolean, captures: number, sixes: number, left = false): number {
        const d = this.data;
        d.games++;
        if (won) d.wins++;
        d.winStreak = won ? d.winStreak + 1 : 0;
        d.bestStreak = Math.max(d.bestStreak, d.winStreak);
        if (online) {
            d.onlineGames++;
            if (won) d.onlineWins++;
        }
        d.captures += captures;
        d.sixes += sixes;
        if (won && online) {
            this.rollEventWeek();
            d.eventWins++;
        }
        const xp = left ? 0 : 50 + (won ? 100 : 0) + captures * 10;
        d.xp += xp;
        this.save();
        return xp;
    }

    /** Adds a Match History line, keeping the last 20. */
    addHistory(record: MatchRecord): void {
        this.data.history.unshift(record);
        this.data.history.length = Math.min(20, this.data.history.length);
        this.save();
    }

    // ── Weekly special event ────────────────────────────────────────────
    /** Monday (UTC) of the current event week. */
    private get weekStart(): number {
        const now = new Date();
        const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        return today - ((now.getUTCDay() + 6) % 7) * DAY_MS;
    }

    get eventMsLeft(): number { return this.weekStart + 7 * DAY_MS - Date.now(); }

    /** Starts a fresh event when the week has turned over. */
    rollEventWeek(): void {
        const week = dayText(this.weekStart);
        if (this.data.eventWeek === week) return;
        this.data.eventWeek = week;
        this.data.eventWins = 0;
        this.data.eventClaimed = false;
    }

    // ── Daily reward ────────────────────────────────────────────────────
    get canClaimDaily(): boolean { return this.data.lastDailyClaim !== dayText(Date.now()); }

    /** Index (0-6) of the reward the next claim gives. */
    get nextDailyIndex(): number {
        const last = this.data.lastDailyClaim;
        const goesOn = last === dayText(Date.now() - DAY_MS) || last === dayText(Date.now());
        return goesOn ? this.data.dailyStreak % 7 : 0;
    }

    claimDaily(): number {
        if (!this.canClaimDaily) return 0;
        const index = this.nextDailyIndex;
        this.data.coins += DAILY_COINS[index];
        if (index === 6) this.data.gems += DAILY_DAY7_GEMS;
        this.data.dailyStreak = index + 1;
        this.data.lastDailyClaim = dayText(Date.now());
        this.save();
        return DAILY_COINS[index];
    }

    bundleOwned(bundle: CatalogItem): boolean {
        return BUNDLES.indexOf(bundle) >= 0 && bundle.contents.every(id => this.owns(id));
    }
}

/** 32 random hex digits. */
function newId(): string {
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => (b < 16 ? '0' : '') + b.toString(16)).join('');
}

export const Profile = new ProfileStore();
