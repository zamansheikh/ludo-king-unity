import { Color } from 'cc';
import { hex } from './theme';

/** The colour presets of the Royal 3D style guide. */
export enum FrameStyle {
    Custom, Teal, TealDeep, Green, Ivory, Cream, Crimson, Danger, Purple, Blue, Disabled, Gold, Ribbon, Badge,
    // The gameplay and system-dialog look: four gradient stops.
    GameTeal, GameGreen, GameRed, GameWhite, GameBlue, GameMenu, GamePurple,
    /** The big content panel behind setup screens (stroke 7, radius 48). */
    GameSheet,
    GameGold, GameDisabled, SeatRed, SeatGreen, SeatYellow, SeatBlue, PodiumGold, PodiumSilver, PodiumBronze,
}

const S = FrameStyle;

const FOUR_STOPS: { [style: number]: string } = {
    [S.GameTeal]: '0C474B 093639 072A2C 051E1F',
    [S.GameGreen]: '45F854 34BC40 299332 1D6723',
    [S.GameRed]: 'FF153D C8102E 9C0C24 6E0919',
    [S.GameWhite]: 'FFFFFF FFF6E0 C7C0AF 8C877B',
    [S.GameBlue]: '30A4FF 247CEC 1C61B8 144482',
    [S.GameMenu]: '1D8185 166265 114C4F 0C3638',
    [S.GamePurple]: 'C15BFF 9245EF 7236BA 502683',
    [S.GameGold]: 'FFFF57 F5C542 BF9A33 876C24',
    [S.GameDisabled]: '9EBEC5 789095 5E7074 424F52',
    [S.SeatRed]: 'FF4B46 E53935 B32C29 7E1F1D',
    [S.SeatGreen]: '58D35E 43A047 347D37 255827',
    [S.SeatYellow]: 'FFFF46 FDD835 C5A829 8B771D',
    [S.SeatBlue]: '28B4FF 1E88E5 176AB3 114B7E',
    [S.PodiumGold]: 'FFC530 CF9524 A1741C 725214',
    [S.PodiumSilver]: 'ACBACE 828D9C 656E7A 484E56',
    [S.PodiumBronze]: 'D77D42 A35F32 7F4A27 5A341C',
    [S.GameSheet]: '157475 105859 0C4545 093031',
};

const TWO_STOPS: { [style: number]: string } = {
    [S.Teal]: '0E4D4F 063337',
    [S.TealDeep]: '063337 021F28',
    [S.Green]: '3CC23C 157515',
    [S.Ivory]: 'FFF6E0 EDCA90',
    [S.Cream]: 'FFF6E0 F1CA8C',
    [S.Crimson]: 'C8102E 8E0B21',
    [S.Danger]: 'E8413B A8201C',
    [S.Purple]: '9B4DFF 5E22C2',
    [S.Blue]: '2F8CFF 1752C9',
    [S.Disabled]: '9DA5AA 56636A',
    [S.Gold]: 'FFE08A E0A526',
    [S.Ribbon]: 'E5273D 890922',
    [S.Badge]: 'FF4C38 C8102E',
};

export interface GradientStop { at: number; color: Color }

/** Everything that decides how a frame is painted. */
export interface FrameLook {
    /** Top (0) to bottom (1). */
    stops: GradientStop[];
    /** Soft white glow inside the top edge. */
    highlight: boolean;
    shadow: Color;
    shadowY: number;
    shadowSoftness: number;
}

const colors = (list: string): Color[] => list.split(' ').map(c => hex(c));

export function twoStops(top: Color, bottom: Color, start = 0.34): FrameLook {
    // Figma lobby frames: white inner shadow on top, dark tight drop shadow.
    return {
        stops: [{ at: 0, color: top }, { at: start, color: top }, { at: 1, color: bottom }],
        highlight: true, shadow: new Color(0, 22, 21, 224), shadowY: -8, shadowSoftness: 4,
    };
}

export function lookOf(style: FrameStyle): FrameLook {
    const four = FOUR_STOPS[style];
    if (four) {
        // Figma game frames: no inner highlight, a light soft drop shadow.
        const at = [0, 0.12, 0.9, 1];
        return {
            stops: colors(four).map((color, i) => ({ at: at[i], color })),
            highlight: false, shadow: new Color(0, 0, 0, 87), shadowY: -6, shadowSoftness: 7,
        };
    }
    const [top, bottom] = colors(TWO_STOPS[style] || TWO_STOPS[S.Teal]);
    return twoStops(top, bottom);
}

export function flat(color: Color): FrameLook {
    return {
        stops: [{ at: 0, color }, { at: 1, color }],
        highlight: false, shadow: new Color(0, 0, 0, 0), shadowY: 0, shadowSoftness: 0,
    };
}
