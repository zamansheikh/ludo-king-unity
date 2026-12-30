import type { Router } from '../ui/router';

const nowhere = (): void => { /* filled in at start-up */ };

/** Where buttons lead. Filled in at start-up, so screens don't need to know each other. */
export const nav: { [place in 'profile' | 'coins' | 'shop' | 'events' | 'leaderboard' | 'friends' | 'settings' | 'settingsPopup' | 'howToPlay' | 'howToPlayPopup' | 'dailyReward' | 'computer' | 'local' | 'online']: (router: Router) => void } & {
    joinRoom: (router: Router, code: string) => void;
} = {
    profile: nowhere, coins: nowhere, shop: nowhere, events: nowhere, leaderboard: nowhere, friends: nowhere, settings: nowhere, settingsPopup: nowhere,
    howToPlay: nowhere, howToPlayPopup: nowhere, dailyReward: nowhere, computer: nowhere, local: nowhere, online: nowhere, joinRoom: nowhere,
};
