import { Profile } from '../app/profile';
import { WebBridge } from './web-bridge';

export interface LeaderboardEntry { rank: number; name: string; avatar: number; wins: number; coins: number; you: boolean }

export interface LeaderboardResponse {
    entries: LeaderboardEntry[];
    /** The player's own place; rank 0 when they have no win in the period. */
    me: LeaderboardEntry;
}

const EXTEND_EVERY_MS = 10 * 60 * 1000;

function headers(): { [name: string]: string } {
    return WebBridge.hasSession ? { Authorization: 'Bearer ' + WebBridge.token } : { 'X-Device-Id': Profile.data.deviceId };
}

/** Keeps the launch session alive by swapping the token for a fresh one before it expires. */
export function keepSessionAlive(): void {
    if (!WebBridge.hasSession) return;
    setInterval(() => {
        fetch(WebBridge.apiBase + '/games/session/extend', { method: 'POST', headers: headers() })
            .then(r => (r.ok ? r.json() : null))
            .then(res => {
                const fresh = res && ((res.data && res.data.token) || res.token);
                if (fresh) WebBridge.setToken(fresh);
            })
            .catch(() => { /* keep the current token */ });
    }, EXTEND_EVERY_MS);
}

/** Period: daily, weekly or all. Scope: friends, country or global. Hands back null when the server can't be reached. */
export function getLeaderboard(period: string, scope: string, done: (res: LeaderboardResponse | null) => void): void {
    let answered = false;
    const answer = (res: LeaderboardResponse | null): void => {
        if (answered) return;
        answered = true;
        done(res);
    };
    setTimeout(() => answer(null), 6000);
    fetch(`${WebBridge.apiBase}/ludo/leaderboard?period=${period}&scope=${scope}`, { headers: headers() })
        .then(r => (r.ok ? r.json() : null)).then(answer, () => answer(null));
}
