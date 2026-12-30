import { Color } from 'cc';
import { PlayerColor } from '../core/ludo-types';

export const STAGE_W = 1080;
export const STAGE_H = 1440;

/** Colour from an RRGGBB string, with an optional 0-1 alpha. */
export function hex(rgb: string, alpha = 1): Color {
    const n = parseInt(rgb, 16);
    return new Color((n >> 16) & 255, (n >> 8) & 255, n & 255, Math.round(alpha * 255));
}

/** Colour from 0-1 channels. */
export function rgba(r: number, g: number, b: number, a: number): Color {
    return new Color(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), Math.round(a * 255));
}

export function withAlpha(c: Color, alpha: number): Color {
    return new Color(c.r, c.g, c.b, Math.round(Math.max(0, Math.min(1, alpha)) * 255));
}

/** Palette from the Figma style guide. */
export const Theme = {
    red: hex('E53935'),
    green: hex('43A047'),
    yellow: hex('FDD835'),
    blue: hex('1E88E5'),
    tealDeep: hex('072A2B'),
    goldLight: hex('F5C542'),
    ivory: hex('FFF6E0'),
    ink: hex('093639'),
    brown: hex('482611'),
    /** The dim behind in-game popups. */
    gameDim: rgba(0.016, 0.118, 0.133, 0.52),
};

export function playerTint(c: PlayerColor): Color {
    return [Theme.red, Theme.green, Theme.yellow, Theme.blue][c];
}

export function colorKey(c: PlayerColor): string {
    return ['red', 'green', 'yellow', 'blue'][c];
}
