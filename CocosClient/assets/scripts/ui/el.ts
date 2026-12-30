import { Color, EventTouch, Font, HorizontalTextAlignment, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec2, VerticalTextAlignment } from 'cc';
import { MeshShape } from './mesh-shape';
import { FrameLook, FrameStyle, lookOf } from './frame-style';
import { buildDisc, buildFrame, buildThreeSlice } from './frame-mesh';
import { Sprites } from './sprites';
import { Theme } from './theme';
import { Ease, Tween, scaleTo } from './tween';

export const UI_LAYER = 1 << 25;

/**
 * One UI object. Positions use design pixels on the 1080x1440 stage, measured
 * from the parent's top-left corner like the Figma frames; `x`/`y` are the
 * offset from the anchor with y pointing up.
 */
export class El {
    readonly node: Node;
    readonly parent: El | null;
    protected readonly box: UITransform;
    private readonly kids: El[] = [];
    private opacity: UIOpacity | null = null;

    // Anchor box in the parent (0-1, y up), then offset and extra size.
    private anchor = [0.5, 0.5, 0.5, 0.5];
    private px = 0;
    private py = 0;
    private sx = 100;
    private sy = 100;
    private pivotX = 0.5;
    w = 100;
    h = 100;

    constructor(parent: El | null, name: string, node?: Node) {
        this.parent = parent;
        this.node = node || new Node(name);
        this.node.layer = UI_LAYER;
        this.box = this.node.getComponent(UITransform) || this.node.addComponent(UITransform);
        if (parent) {
            parent.kids.push(this);
            parent.node.addChild(this.node);
        }
        this.layout();
    }

    get dead(): boolean { return !this.node.isValid; }

    // ── Layout ──────────────────────────────────────────────────────────
    /** By top-left corner and size, in the parent's design pixels. */
    place(x: number, y: number, w: number, h: number): this {
        return this.rect([0, 1, 0, 1], x + w * this.pivotX, -(y + h / 2), w, h);
    }

    /** By centre point. */
    center(cx: number, cy: number, w: number, h: number): this {
        return this.place(cx - w / 2, cy - h / 2, w, h);
    }

    /** In the middle of the parent, `x`/`y` away from it with y up. */
    middle(w: number, h: number, x = 0, y = 0): this {
        return this.rect([0.5, 0.5, 0.5, 0.5], x, y, w, h);
    }

    /** Fill the parent, `inset` pixels in from every edge. */
    stretch(inset = 0): this {
        return this.insets(inset, inset, inset, inset);
    }

    insets(left: number, top: number, right: number, bottom: number): this {
        return this.rect([0, 0, 1, 1], (left - right) / 2, (bottom - top) / 2, -left - right, -top - bottom);
    }

    rect(anchor: number[], x: number, y: number, w: number, h: number): this {
        this.anchor = anchor;
        this.px = x;
        this.py = y;
        this.sx = w;
        this.sy = h;
        this.layout();
        return this;
    }

    /** Grows from the left edge instead of the middle (progress bars). */
    fromLeft(): this {
        const left = this.px - this.sx * this.pivotX;
        this.pivotX = 0;
        this.box.anchorX = 0;
        this.px = left;
        this.layout();
        return this;
    }

    get x(): number { return this.px; }
    get y(): number { return this.py; }

    setPos(x: number, y: number): void {
        this.px = x;
        this.py = y;
        this.movePivot();
    }

    setSize(w: number, h: number): void {
        this.sx = w;
        this.sy = h;
        this.layout();
    }

    protected layout(): void {
        const p = this.parent;
        const [ax0, ay0, ax1, ay1] = this.anchor;
        const w = (p ? p.w * (ax1 - ax0) : 0) + this.sx;
        const h = (p ? p.h * (ay1 - ay0) : 0) + this.sy;
        const resized = w !== this.w || h !== this.h;
        this.w = w;
        this.h = h;
        this.movePivot();
        this.box.setContentSize(Math.max(0, w), Math.max(0, h));
        if (resized) this.onResize();
        for (const k of this.kids) if (!k.dead) k.layout();
    }

    private movePivot(): void {
        const p = this.parent;
        if (!p) return;
        const [ax0, ay0, ax1, ay1] = this.anchor;
        const refX = ax0 + (ax1 - ax0) * this.pivotX;
        const refY = (ay0 + ay1) / 2;
        this.node.setPosition((refX - p.pivotX) * p.w + this.px, (refY - 0.5) * p.h + this.py, 0);
    }

    /** The middle of this box in its own coordinates. */
    protected get midX(): number { return (0.5 - this.pivotX) * this.w; }

    protected onResize(): void { /* for subclasses */ }

    // ── State ───────────────────────────────────────────────────────────
    get scale(): number { return this.node.scale.x; }
    set scale(s: number) { this.node.setScale(s, s, 1); }

    get angle(): number { return this.node.angle; }
    set angle(a: number) { this.node.angle = a; }

    /** Fades this and everything inside it. */
    get alpha(): number { return this.opacity ? this.opacity.opacity / 255 : 1; }
    set alpha(a: number) {
        if (!this.opacity) this.opacity = this.node.addComponent(UIOpacity);
        this.opacity.opacity = Math.max(0, Math.min(1, a)) * 255;
    }

    get active(): boolean { return this.node.active; }
    set active(on: boolean) { this.node.active = on; }

    /** Draw in front of its siblings. */
    toFront(): void {
        if (this.node.parent) this.node.setSiblingIndex(this.node.parent.children.length - 1);
    }

    find(name: string): El | null {
        for (const k of this.kids) if (!k.dead && k.node.name === name) return k;
        return null;
    }

    clear(): void {
        // Each one takes itself off the list, so go through a copy.
        for (const k of this.kids.slice()) k.destroy();
        this.kids.length = 0;
    }

    /** Fades everything inside, but not this itself. */
    fadeInside(alpha: number): void {
        for (const k of this.kids) k.alpha = alpha;
    }

    destroy(): void {
        if (this.dead) return;
        this.node.removeFromParent();
        this.node.destroy();
        const list = this.parent && this.parent.kids;
        const i = list ? list.indexOf(this) : -1;
        if (list && i >= 0) list.splice(i, 1);
    }

    // ── Touch ───────────────────────────────────────────────────────────
    private onTap: (() => void) | null = null;
    private listening = false;
    private touchable = true;
    private silent = false;
    private held = false;

    /** Played on a tap; set once at start-up. */
    static clickSound: () => void = () => { /* no sound yet */ };

    /** Dips when pressed and runs `action` when tapped. Without an action it only blocks touches below. */
    tap(action: (() => void) | null, silent = false): this {
        this.onTap = action;
        this.silent = silent;
        this.listen();
        return this;
    }

    /** Stops touches from reaching what's underneath. */
    block(): this {
        this.listen();
        return this;
    }

    /** Lets touches through while off. */
    setTouchable(on: boolean): void {
        if (this.touchable === on) return;
        this.touchable = on;
        if (!this.listening) return;
        if (on) this.addListeners();
        else this.removeListeners();
    }

    private listen(): void {
        if (this.listening) return;
        this.listening = true;
        if (this.touchable) this.addListeners();
    }

    private addListeners(): void {
        this.node.on(Node.EventType.TOUCH_START, this.pressed, this);
        this.node.on(Node.EventType.TOUCH_END, this.released, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.cancelled, this);
    }

    private removeListeners(): void {
        this.node.off(Node.EventType.TOUCH_START, this.pressed, this);
        this.node.off(Node.EventType.TOUCH_END, this.released, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this.cancelled, this);
    }

    private pressed(e: EventTouch): void {
        e.propagationStopped = true;
        if (!this.onTap) return;
        this.held = true;
        this.onHold(true);
        const from = this.scale;
        Tween.run(this, 'scale', 0.08, Ease.OutQuad, t => { this.scale = from + (0.95 - from) * t; });
    }

    private released(e: EventTouch): void {
        e.propagationStopped = true;
        if (!this.held) return;
        this.letGo();
        if (!this.silent) El.clickSound();
        if (this.onTap) this.onTap();
    }

    private cancelled(e: EventTouch): void {
        e.propagationStopped = true;
        if (this.held) this.letGo();
    }

    private letGo(): void {
        this.held = false;
        this.onHold(false);
        scaleTo(this, this.scale, 1, 0.22);
    }

    protected onHold(_down: boolean): void { /* for subclasses */ }
}

/** A picture. Keeps its proportions inside the box unless told to stretch. */
export class Img extends El {
    readonly sprite: Sprite;
    private path = '';
    private keepShape = true;

    constructor(parent: El, path: string | null, name = 'Image') {
        super(parent, name);
        this.sprite = this.node.addComponent(Sprite);
        this.sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.sprite.trim = false;
        this.show(path);
    }

    /** Shows the picture at `path`, as soon as it has loaded. */
    show(path: string | null): this {
        this.path = path || '';
        if (!path) {
            this.frame = null;
            return this;
        }
        const ready = Sprites.peek(path);
        if (ready) this.frame = ready;
        else Sprites.load(path, f => { if (!this.dead && this.path === path) this.frame = f; });
        return this;
    }

    set frame(f: SpriteFrame | null) {
        if (this.sprite.spriteFrame === f) return;
        this.sprite.spriteFrame = f;
        this.fit();
    }

    fill(): this {
        this.keepShape = false;
        this.fit();
        return this;
    }

    get tint(): Color { return this.sprite.color; }
    set tint(c: Color) { this.sprite.color = c; }

    /** Draws only part of a ring, `amount` 0-1 counter-clockwise from the top. */
    ring(amount: number): void {
        this.sprite.type = Sprite.Type.FILLED;
        this.sprite.fillType = Sprite.FillType.RADIAL;
        this.sprite.fillCenter = new Vec2(0.5, 0.5);
        this.sprite.fillStart = 0.25;
        this.sprite.fillRange = Math.max(0, Math.min(1, amount));
    }

    protected onResize(): void { this.fit(); }

    private fit(): void {
        const f = this.sprite && this.sprite.spriteFrame;
        if (!f) return;
        const size = f.originalSize;
        if (!this.keepShape || !size.width || !size.height) {
            this.box.setContentSize(Math.max(0, this.w), Math.max(0, this.h));
            return;
        }
        const k = Math.min(this.w / size.width, this.h / size.height);
        this.box.setContentSize(size.width * k, size.height * k);
    }

    protected layout(): void {
        super.layout();
        this.fit();
    }
}

/** A Royal 3D frame: gradient, gold stroke, highlight, drop shadow. */
export class Frame extends El {
    private readonly shape: MeshShape;
    private look: FrameLook;
    private current: FrameStyle;
    private r: number;
    private strokeW: number;
    private strokeC = Theme.goldLight;
    private lipOn = false;
    private shadowOn = true;
    private pressedDown = false;
    private strength = 1;
    private light = 1;

    constructor(parent: El, style: FrameStyle | FrameLook, radius = 40, stroke = 4, name = 'Frame') {
        super(parent, name);
        this.shape = this.node.addComponent(MeshShape);
        this.current = typeof style === 'number' ? style : FrameStyle.Custom;
        this.look = typeof style === 'number' ? lookOf(style) : style;
        this.r = radius;
        this.strokeW = stroke;
        this.redraw();
    }

    get style(): FrameStyle { return this.current; }
    set style(s: FrameStyle) {
        if (this.current === s) return;
        this.current = s;
        this.look = lookOf(s);
        this.redraw();
    }

    set stroke(w: number) { this.strokeW = w; this.redraw(); }
    set strokeColor(c: Color) { this.strokeC = c; this.redraw(); }
    set lip(on: boolean) { this.lipOn = on; this.redraw(); }
    set shadow(on: boolean) { this.shadowOn = on; this.redraw(); }

    set highlight(on: boolean) {
        if (this.look.highlight === on) return;
        this.look = { ...this.look, highlight: on };
        this.redraw();
    }

    /** How solid the frame is, without fading what's inside it. */
    set solid(a: number) { this.strength = a; this.redraw(); }

    /** Darkens the frame: 1 is its own colours, 0 is black. */
    set shade(k: number) { this.light = k; this.redraw(); }

    protected onResize(): void { this.redraw(); }

    protected onHold(down: boolean): void {
        this.pressedDown = down;
        this.redraw();
    }

    private redraw(): void {
        if (!this.shape) return;
        const mesh = buildFrame({
            width: this.w, height: this.h, cx: this.midX, cy: 0, radius: this.r,
            stroke: this.strokeW, strokeColor: this.strokeC, lip: this.lipOn && !this.pressedDown,
            alpha: this.strength, look: this.look, withShadow: this.shadowOn, shadowY: this.pressedDown ? 0 : this.look.shadowY,
        });
        if (this.light !== 1) {
            // Eight numbers a corner; the colour is the fifth to the seventh.
            for (let i = 4; i < mesh.verts.length; i += 8) for (let c = 0; c < 3; c++) mesh.verts[i + c] *= this.light;
        }
        this.shape.setMesh(mesh.verts, mesh.indices);
    }
}

/** A round picture (avatars). */
export class Disc extends El {
    private readonly shape: MeshShape;
    private path = '';

    constructor(parent: El, path: string, name = 'Picture') {
        super(parent, name);
        this.shape = this.node.addComponent(MeshShape);
        this.show(path);
    }

    show(path: string): this {
        if (this.path === path) return this;
        this.path = path;
        Sprites.load(path, () => { if (!this.dead && this.path === path) this.redraw(); });
        return this;
    }

    protected onResize(): void { this.redraw(); }

    private redraw(): void {
        const f = this.shape && Sprites.peek(this.path);
        if (!f) return;
        const mesh = buildDisc(this.midX, 0, Math.min(this.w, this.h) / 2, f.uv);
        this.shape.setMesh(mesh.verts, mesh.indices, f.texture);
    }
}

/**
 * Exported Figma component art (100 design px wide, twice the size) whose middle
 * stretches. The baked shadow hangs 4 px past the sides and 12 px below.
 */
export class SkinArt extends El {
    private readonly shape: MeshShape;
    private readonly path: string;

    constructor(parent: El, skin: string, name = 'Skin') {
        super(parent, name);
        this.shape = this.node.addComponent(MeshShape);
        this.path = 'art/ui/skins/' + skin;
        this.stretch();
        Sprites.load(this.path, () => { if (!this.dead) this.redraw(); });
    }

    protected onResize(): void { this.redraw(); }

    private redraw(): void {
        const f = this.shape && Sprites.peek(this.path);
        if (!f) return;
        const mesh = buildThreeSlice(this.midX - this.w / 2 - 4, -this.h / 2 - 12, this.w + 8, this.h + 12, 52, 104 / f.rect.width, f.uv);
        this.shape.setMesh(mesh.verts, mesh.indices, f.texture);
    }
}

export enum Align { Left, Center, Right }

/** How text behaves when it is wider than its box. */
export enum Fit {
    /** Breaks into more lines. */
    Wrap,
    /** Runs past the edges on one line. */
    Over,
    /** Gets smaller. */
    Shrink,
}

export interface FontLook { font: Font | null; line: number }

/** Set by the loader before any text is drawn. */
export const Fonts: { title: FontLook; body: FontLook } = {
    title: { font: null, line: 1.143 },
    body: { font: null, line: 1.21 },
};

/** Text in a box. */
export class Txt extends El {
    private readonly label: Label;
    private readonly inner: UITransform;
    private readonly align: Align;
    private readonly fromTop: boolean;
    private mode = Fit.Wrap;

    constructor(parent: El, text: string, size: number, color: Color, title: boolean, align = Align.Center, name = 'Label', fromTop = false) {
        super(parent, name);
        this.align = align;
        this.fromTop = fromTop;
        const n = new Node('Text');
        n.layer = UI_LAYER;
        this.inner = n.addComponent(UITransform);
        this.node.addChild(n);
        const l = this.label = n.addComponent(Label);
        const look = title ? Fonts.title : Fonts.body;
        l.useSystemFont = !look.font;
        l.font = look.font;
        l.fontSize = size;
        l.lineHeight = Math.ceil(size * look.line);
        l.color = color;
        l.horizontalAlign = [HorizontalTextAlignment.LEFT, HorizontalTextAlignment.CENTER, HorizontalTextAlignment.RIGHT][align];
        l.verticalAlign = fromTop ? VerticalTextAlignment.TOP : VerticalTextAlignment.CENTER;
        l.string = text;
        if (title) this.dropShadow(3 * Math.max(0.45, size / 48), 0, 0.34);
        this.arrange();
    }

    dropShadow(y: number, blur: number, alpha: number): this {
        this.label.enableShadow = true;
        this.label.shadowColor = new Color(0, 0, 0, Math.round(alpha * 255));
        this.label.shadowOffset = new Vec2(0, -y);
        this.label.shadowBlur = blur;
        return this;
    }

    get text(): string { return this.label.string; }
    set text(s: string) { if (this.label.string !== s) this.label.string = s; }

    get color(): Color { return this.label.color; }
    set color(c: Color) { this.label.color = c; }

    fit(mode: Fit): this {
        this.mode = mode;
        this.arrange();
        return this;
    }

    /** Width of the text itself, for placing things after it. */
    get textWidth(): number {
        const l = this.label;
        const { overflow } = l;
        // Every other mode reports the box, not the words.
        if (overflow !== Label.Overflow.NONE) l.overflow = Label.Overflow.NONE;
        l.updateRenderData(true);
        const { width } = this.inner;
        if (overflow !== Label.Overflow.NONE) {
            l.overflow = overflow;
            this.arrange();
        }
        return width;
    }

    protected onResize(): void { this.arrange(); }

    private arrange(): void {
        if (!this.label) return;
        const l = this.label;
        const ax = [0, 0.5, 1][this.align];
        const ay = this.fromTop ? 1 : 0.5;
        l.enableWrapText = this.mode === Fit.Wrap;
        l.overflow = this.mode === Fit.Wrap ? Label.Overflow.RESIZE_HEIGHT : this.mode === Fit.Over ? Label.Overflow.NONE : Label.Overflow.SHRINK;
        this.inner.setAnchorPoint(ax, ay);
        if (this.mode === Fit.Shrink) this.inner.setContentSize(this.w, Math.max(this.h, l.lineHeight));
        else if (this.mode === Fit.Wrap) this.inner.setContentSize(this.w, this.inner.height);
        this.inner.node.setPosition(this.midX + (ax - 0.5) * this.w, (ay - 0.5) * this.h, 0);
    }
}
