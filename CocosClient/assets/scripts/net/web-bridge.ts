/*
 * Talks to the Flutter WebView host. Reads the launch params the host puts on
 * the page URL (token, api, ws) and posts { "type": ... } messages back
 * through the ZimoGameBridge channel.
 */
interface HostWindow extends Window {
    ZimoGameBridge?: { postMessage(json: string): void };
}

const DEV_HOST = '127.0.0.1:5002';

class Bridge {
    private extended = '';

    param(name: string): string {
        try {
            return new URLSearchParams(window.location.search).get(name) || '';
        } catch (e) {
            return '';
        }
    }

    /** The page's own origin; the game server on this computer when previewing from the editor. */
    private get origin(): string {
        const o = window.location.origin || '';
        const preview = window.location.port === '7456';
        return /^https?:/.test(o) && !preview ? o : 'http://' + DEV_HOST;
    }

    /** REST base, e.g. https://games.example.com/api/v1. */
    get apiBase(): string {
        const p = this.param('api');
        return p ? p.replace(/\/+$/, '') : this.origin + '/api/v1';
    }

    /** Realtime endpoint. Defaults to /ws on the page's own host. */
    get socketUrl(): string {
        return this.param('ws') || this.origin.replace(/^http/, 'ws') + '/ws';
    }

    get token(): string { return this.extended || this.param('token'); }
    setToken(token: string): void { this.extended = (token || '').trim(); }
    get hasSession(): boolean { return !!this.token; }

    /** True when running inside the Flutter host. */
    get isEmbedded(): boolean { return this.hasSession || !!this.param('host'); }

    post(message: object): void {
        try {
            const json = JSON.stringify(message);
            const w = window as HostWindow;
            if (w.ZimoGameBridge && w.ZimoGameBridge.postMessage) w.ZimoGameBridge.postMessage(json);
            else if (w.parent && w.parent !== w) w.parent.postMessage(json, '*');
        } catch (e) {
            // Not embedded: ignore.
        }
    }

    requestClose(): void { this.post({ type: 'close' }); }

    /** Ask the host to open its wallet / recharge screen. */
    requestRecharge(): void { this.post({ type: 'recharge' }); }

    /** Ask the host to share an invite; an empty code is a general invite. */
    shareRoom(code: string): void {
        const text = code ? 'Join my Royal Ludo table! Room code: ' + code : 'Come and play Royal Ludo with me!';
        this.post({ type: 'share', text, code });
    }

    copy(text: string): void {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(() => { /* not allowed */ });
        } catch (e) { /* not available */ }
    }

    vibrate(ms: number): void {
        try {
            if (navigator.vibrate) navigator.vibrate(ms);
        } catch (e) { /* not available */ }
    }
}

export const WebBridge = new Bridge();
