import { Color } from 'cc';
import { commas } from '../core/format';
import { PlayerColor } from '../core/ludo-types';
import { Align, Disc, El, Fit, Frame, Img, SkinArt, Txt } from './el';
import { FrameLook, FrameStyle, flat, twoStops } from './frame-style';
import { avatarPath, iconPath } from './sprites';
import { Theme, hex } from './theme';

export const node = (parent: El, name: string): El => new El(parent, name);
export const image = (parent: El, path: string | null, name?: string): Img => new Img(parent, path, name);
export const icon = (parent: El, name: string, node = 'Icon'): Img => new Img(parent, iconPath(name), node);

/** Lilita One with its soft shadow when `title`, else Fredoka. */
export function label(parent: El, text: string, size: number, color: Color = Theme.ivory, title = false, align = Align.Center, name = 'Label', fromTop = false): Txt {
    return new Txt(parent, text, size, color, title, align, name, fromTop);
}

/** Single-line Fredoka text as the lobby uses it. */
export function line(parent: El, text: string, size: number, color: Color, align = Align.Center, name = 'Label'): Txt {
    return new Txt(parent, text, size, color, false, align, name).fit(Fit.Over);
}

export function frame(parent: El, style: FrameStyle | FrameLook, radius = 40, name = 'Frame', stroke = 4): Frame {
    return new Frame(parent, style, radius, stroke, name);
}

/** Frame with a custom vertical gradient. */
export function gradient(parent: El, top: Color, bottom: Color, radius: number, name = 'Frame', stroke = 4): Frame {
    return new Frame(parent, twoStops(top, bottom), radius, stroke, name);
}

/** One flat colour with rounded corners; radius 0 is a plain rectangle. */
export function box(parent: El, color: Color, radius = 0, name = 'Box'): Frame {
    return new Frame(parent, flat(color), radius, 0, name);
}

export const skin = (parent: El, art: string, name = 'Bg'): SkinArt => new SkinArt(parent, art, name);

/** An invisible touch area. */
export const hit = (parent: El, name = 'Hit'): El => new El(parent, name).stretch();

export class Button extends El {
    face: Frame;
    text: Txt;
}

/** Gameplay and system-dialog button: four-stop gradient, radius 30, Lilita One label. */
export function gameButton(parent: El, text: string, style: FrameStyle, onTap: (() => void) | null, size = 40, title = true): Button {
    const root = new Button(parent, 'Button_' + text);
    root.face = frame(root, style, 30, 'Face').stretch();
    root.text = label(root, text, size, style === FrameStyle.GameWhite ? Theme.ink : Theme.ivory, title, Align.Center, 'Text').stretch().fit(Fit.Over);
    root.tap(onTap);
    return root;
}

/** Royal 3D pill button: gradient, gold stroke, dark lip. */
export function pillButton(parent: El, text: string, style: FrameStyle, onTap: (() => void) | null, size = 40): Button {
    const root = new Button(parent, 'Button_' + text);
    root.face = frame(root, style, 68, 'Face').stretch();
    root.face.lip = true;
    const ink = style === FrameStyle.Ivory || style === FrameStyle.Gold ? Theme.brown : Theme.ivory;
    root.text = label(root, text, size, ink, true, Align.Center, 'Text').insets(0, 0, 0, 6).fit(Fit.Over);
    root.tap(onTap);
    return root;
}

/** Round cream button with a text glyph (back and close). */
export function glyphButton(parent: El, glyph: string, onTap: () => void, name = 'GlyphButton'): Button {
    const root = new Button(parent, name);
    root.face = frame(root, FrameStyle.Cream, 40, 'Disc').stretch();
    root.text = label(root, glyph, 56, Theme.brown, true, Align.Center, 'Glyph').insets(0, 0, 0, 4).fit(Fit.Over);
    root.tap(onTap);
    return root;
}

/** Royal 3D panel: teal gradient, gold stroke, radius 46. */
export function panel(parent: El, style = FrameStyle.Teal, name = 'Panel'): Frame {
    return frame(parent, style, 46, name).block();
}

/** Lobby-style dialog: teal panel with a crimson title ribbon over its top edge. */
export function ribbonDialog(layer: El, title: string, x: number, y: number, w: number, h: number): Frame {
    const p = panel(layer, FrameStyle.Teal, 'Dialog').place(x, y, w, h);
    const ribbon = frame(layer, FrameStyle.Ribbon, 50, 'Ribbon').place(x + 47, y - 62, w - 94, 138);
    label(ribbon, title, 56, Theme.ivory, true, Align.Center, 'Title').insets(0, 0, 0, 4).fit(Fit.Over);
    return p;
}

/** Red count badge with a gold ring. */
export function badge(parent: El, text: string, name = 'Badge'): { root: El; count: Txt } {
    const root = node(parent, name);
    skin(root, 'lobby_badge');
    return { root, count: line(root, text, 26, Theme.ivory, Align.Center, 'Count').stretch() };
}

/** Round picture with no ring. */
export const avatarCircle = (parent: El, avatar: number, name = 'Avatar'): Disc => new Disc(parent, avatarPath(avatar), name);

const AVATAR_FRAMES: { [id: string]: [string, boolean] } = {
    frame_gold: ['F5C542', false],
    frame_ruby: ['C8102E', true],
    frame_emerald: ['35B44A', false],
    frame_sapphire: ['2C7BE8', true],
    frame_amethyst: ['8A48E8', false],
    frame_ivory: ['FFF6DF', true],
};

/** One of the six avatar frames: a coloured ring or rounded square. */
export function avatarFrame(parent: El, frameId: string, size: number, stroke: number, name = 'Ring'): Frame {
    const [color, square] = AVATAR_FRAMES[frameId] || AVATAR_FRAMES.frame_gold;
    const f = frame(parent, FrameStyle.GameTeal, square ? size * 0.25 : 999, name, stroke);
    f.strokeColor = hex(color);
    return f;
}

/** A round avatar inside the frame its player chose. */
export function framedAvatar(parent: El, path: string, frameId: string, size: number, stroke: number, name = 'Avatar'): El {
    const root = node(parent, name);
    avatarFrame(root, frameId, size, stroke).stretch();
    new Disc(root, path).stretch(stroke);
    return root;
}

export function seatStyle(c: PlayerColor): FrameStyle {
    return [FrameStyle.SeatRed, FrameStyle.SeatGreen, FrameStyle.SeatYellow, FrameStyle.SeatBlue][c];
}

export class SeatAvatar extends El {
    ring: Frame;
    picture: Disc;
}

/** Avatar in a ring of its seat colour. */
export function seatAvatar(parent: El, color: PlayerColor, path: string, name = 'Avatar'): SeatAvatar {
    const root = new SeatAvatar(parent, name);
    root.ring = frame(root, seatStyle(color), 999, 'Ring').stretch();
    root.picture = new Disc(root, path).stretch(6);
    return root;
}

/** The arrow that says a button opens a list, just after its label. */
export function dropArrow(button: Button): void {
    const old = button.find('Arrow');
    if (old) old.destroy();
    const arrow = label(button, '\u2039', 46, button.text.color, true, Align.Center, 'Arrow').fit(Fit.Over);
    arrow.middle(50, 50, Math.min(button.text.textWidth / 2 + 46, button.w / 2 - 40), 0);
    arrow.angle = 90;
}

/** Marks a card as not available yet: a darker frame with faint contents. */
export function fadeContents(card: Frame, alpha: number): void {
    card.shade = 0.75;
    card.fadeInside(alpha);
}

export function formatCoins(value: number): string {
    if (value >= 1000000) return (value % 1000000 === 0 ? (value / 1000000).toFixed(0) : (value / 1000000).toFixed(1)) + 'M';
    if (value >= 100000) return Math.floor(value / 1000) + 'K';
    return commas(value);
}
