import { Color } from 'cc';
import { FrameLook, GradientStop } from './frame-style';

/*
 * Builds the Royal 3D frame from the Figma style guide as a mesh, so it stays
 * crisp at any size: a rounded rectangle with a vertical gradient, an inside
 * gold stroke, a soft top highlight, an optional dark lip and a drop shadow.
 */

const CORNER_STEPS = 10;

type Rgba = [number, number, number, number];

interface Box { x0: number; y0: number; x1: number; y1: number }

/** Points around the edge, counter-clockwise: x, y pairs, with the outward normal's y of each. */
interface Ring { pts: number[]; ny: number[] }

const toRgba = (c: Color, alpha = 1): Rgba => [c.r / 255, c.g / 255, c.b / 255, (c.a / 255) * alpha];
const clear = (c: Rgba): Rgba => [c[0], c[1], c[2], 0];

export interface FrameShape {
    width: number;
    height: number;
    /** Centre offset, for frames whose anchor isn't their middle. */
    cx: number;
    cy: number;
    radius: number;
    stroke: number;
    strokeColor: Color;
    lip: boolean;
    alpha: number;
    look: FrameLook;
    withShadow: boolean;
    shadowY: number;
}

class Builder {
    verts: number[] = [];
    indices: number[] = [];

    private vert(x: number, y: number, c: Rgba): number {
        this.verts.push(x, y, 0.5, 0.5, c[0], c[1], c[2], c[3]);
        return this.verts.length / 8 - 1;
    }

    fan(ring: Ring, c: Rgba): void {
        const n = ring.pts.length / 2;
        const first = this.vert(ring.pts[0], ring.pts[1], c);
        for (let i = 1; i < n; i++) this.vert(ring.pts[i * 2], ring.pts[i * 2 + 1], c);
        for (let i = 1; i < n - 1; i++) this.indices.push(first, first + i, first + i + 1);
    }

    /** Quads between two outlines with the same number of points. */
    band(a: Ring, b: Ring, colorA: (i: number) => Rgba, colorB: (i: number) => Rgba): void {
        const n = a.pts.length / 2;
        const start = this.verts.length / 8;
        for (let i = 0; i < n; i++) {
            this.vert(a.pts[i * 2], a.pts[i * 2 + 1], colorA(i));
            this.vert(b.pts[i * 2], b.pts[i * 2 + 1], colorB(i));
        }
        for (let i = 0; i < n; i++) {
            const p = start + i * 2;
            const q = start + ((i + 1) % n) * 2;
            this.indices.push(p, p + 1, q + 1, p, q + 1, q);
        }
    }

    strip(cx: number, y0: number, h0: number, c0: Rgba, y1: number, h1: number, c1: Rgba): void {
        const s = this.vert(cx - h0, y0, c0);
        this.vert(cx + h0, y0, c0);
        this.vert(cx + h1, y1, c1);
        this.vert(cx - h1, y1, c1);
        this.indices.push(s, s + 1, s + 2, s, s + 2, s + 3);
    }
}

function outline(b: Box, radius: number, grow: number): Ring {
    const pts: number[] = [];
    const ny: number[] = [];
    const r = Math.max(0, radius + grow);
    const corners = [
        [b.x1 - radius, b.y0 + radius], [b.x1 - radius, b.y1 - radius],
        [b.x0 + radius, b.y1 - radius], [b.x0 + radius, b.y0 + radius],
    ];
    for (let c = 0; c < 4; c++) {
        for (let i = 0; i <= CORNER_STEPS; i++) {
            const a = (-90 + c * 90 + (90 * i) / CORNER_STEPS) * Math.PI / 180;
            pts.push(corners[c][0] + Math.cos(a) * r, corners[c][1] + Math.sin(a) * r);
            ny.push(Math.sin(a));
        }
    }
    return { pts, ny };
}

function gradientAt(stops: GradientStop[], t: number, alpha: number): Rgba {
    const last = stops.length - 1;
    if (t <= stops[0].at) return toRgba(stops[0].color, alpha);
    if (t >= stops[last].at) return toRgba(stops[last].color, alpha);
    let i = 0;
    while (t > stops[i + 1].at) i++;
    const span = Math.max(0.0001, stops[i + 1].at - stops[i].at);
    const k = (t - stops[i].at) / span;
    const a = toRgba(stops[i].color, alpha);
    const b = toRgba(stops[i + 1].color, alpha);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
}

export function buildFrame(f: FrameShape): { verts: number[]; indices: number[] } {
    const out = new Builder();
    if (f.width <= 0 || f.height <= 0) return out;
    const box: Box = { x0: f.cx - f.width / 2, y0: f.cy - f.height / 2, x1: f.cx + f.width / 2, y1: f.cy + f.height / 2 };
    const half = Math.min(f.width, f.height) / 2;
    const r = Math.max(0, Math.min(f.radius, half));

    if (f.withShadow && f.look.shadow.a > 0) {
        const s: Box = { x0: box.x0, y0: box.y0 + f.shadowY, x1: box.x1, y1: box.y1 + f.shadowY };
        const feather = Math.max(1, f.look.shadowSoftness);
        const c = toRgba(f.look.shadow, f.alpha);
        const inner = outline(s, r, -feather / 2);
        out.fan(inner, c);
        out.band(inner, outline(s, r, feather / 2), () => c, () => clear(c));
    }

    const sw = Math.max(0, Math.min(f.stroke, r > 0 ? r : half));
    if (sw > 0 && f.strokeColor.a > 0) {
        const c = toRgba(f.strokeColor, f.alpha);
        const edge = outline(box, r, 0);
        out.fan(edge, c);
        out.band(edge, outline(box, r, 1), () => c, () => clear(c));
    }

    const inset: Box = { x0: box.x0 + sw, y0: box.y0 + sw, x1: box.x1 - sw, y1: box.y1 - sw };
    if (inset.x1 <= inset.x0 || inset.y1 <= inset.y0) return out;
    const ir = Math.max(0, r - sw);
    const colorAtY = (y: number): Rgba => gradientAt(f.look.stops, (box.y1 - y) / f.height, f.alpha);
    fillGradient(out, f, box, inset, ir, colorAtY);

    // Soft edge between fill and stroke, or the outside when there is no stroke.
    const fillEdge = outline(inset, ir, 0);
    const edgeColors = fillEdge.ny.map((_, i) => colorAtY(fillEdge.pts[i * 2 + 1]));
    out.band(fillEdge, outline(inset, ir, 1), i => edgeColors[i], i => clear(edgeColors[i]));

    if (f.lip) {
        // Hard dark band along the bottom inside edge.
        const lip = (i: number): Rgba => [0.1, 0.02, 0.01, 0.35 * Math.max(0, -fillEdge.ny[i]) * f.alpha];
        out.band(fillEdge, outline(inset, ir, -8), lip, lip);
    }
    if (f.look.highlight) {
        // Figma inner shadow (white 43%, y 5, blur 6): a thin glow over the stroke, gone about 9 px in.
        const edge = outline(box, r, 0);
        out.band(edge, outline(box, r, -9), i => [1, 1, 1, 0.36 * Math.max(0, edge.ny[i]) * f.alpha], () => [1, 1, 1, 0]);
    }
    return out;
}

/** Fills the rounded rect in horizontal strips so the gradient is exact. */
function fillGradient(out: Builder, f: FrameShape, box: Box, b: Box, r: number, colorAtY: (y: number) => Rgba): void {
    const ys: number[] = [];
    for (let i = 0; i <= CORNER_STEPS; i++) {
        const s = Math.sin((Math.PI / 2) * (i / CORNER_STEPS)) * r;
        ys.push(b.y0 + r - s, b.y1 - r + s);
    }
    for (const stop of f.look.stops) ys.push(box.y1 - stop.at * f.height);
    ys.sort((p, q) => p - q);

    const halfWidth = (y: number): number => {
        let dy = 0;
        if (y < b.y0 + r) dy = b.y0 + r - y;
        else if (y > b.y1 - r) dy = y - (b.y1 - r);
        return (b.x1 - b.x0) / 2 - (r - Math.sqrt(Math.max(0, r * r - dy * dy)));
    };
    let prev: number | null = null;
    for (const raw of ys) {
        const y = Math.max(b.y0, Math.min(b.y1, raw));
        if (prev !== null) {
            if (Math.abs(y - prev) < 0.01) continue;
            out.strip(f.cx, prev, halfWidth(prev), colorAtY(prev), y, halfWidth(y), colorAtY(y));
        }
        prev = y;
    }
}

/** A disc showing a picture, with a soft edge. `uv` is left, bottom, right, bottom, left, top, right, top. */
export function buildDisc(cx: number, cy: number, radius: number, uv: number[]): { verts: number[]; indices: number[] } {
    const verts: number[] = [];
    const indices: number[] = [];
    const steps = 48;
    const at = (x: number, y: number, a: number): void => {
        const u = Math.max(0, Math.min(1, x / (radius * 2) + 0.5));
        const v = Math.max(0, Math.min(1, y / (radius * 2) + 0.5));
        const mix = (i: number): number =>
            (uv[i] * (1 - u) + uv[i + 2] * u) * (1 - v) + (uv[i + 4] * (1 - u) + uv[i + 6] * u) * v;
        verts.push(cx + x, cy + y, mix(0), mix(1), 1, 1, 1, a);
    };
    at(0, 0, 1);
    for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        at(Math.cos(a) * (radius - 0.5), Math.sin(a) * (radius - 0.5), 1);
        at(Math.cos(a) * (radius + 0.7), Math.sin(a) * (radius + 0.7), 0);
    }
    for (let i = 0; i < steps; i++) {
        const p = 1 + i * 2;
        const q = 1 + ((i + 1) % steps) * 2;
        indices.push(0, p, q, p, p + 1, q + 1, p, q + 1, q);
    }
    return { verts, indices };
}

/** A picture whose left and right `border` keep their shape while the middle stretches. */
export function buildThreeSlice(x0: number, y0: number, w: number, h: number, border: number, borderU: number, uv: number[]): { verts: number[]; indices: number[] } {
    const verts: number[] = [];
    const indices: number[] = [];
    const xs = [x0, x0 + border, x0 + w - border, x0 + w];
    const us = [0, borderU, 1 - borderU, 1];
    for (let i = 0; i < 4; i++) {
        for (const top of [0, 1]) {
            const a = top * 4;
            verts.push(xs[i], y0 + top * h, uv[a] + (uv[a + 2] - uv[a]) * us[i], uv[a + 1] + (uv[a + 3] - uv[a + 1]) * us[i], 1, 1, 1, 1);
        }
    }
    for (let i = 0; i < 3; i++) indices.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    return { verts, indices };
}
