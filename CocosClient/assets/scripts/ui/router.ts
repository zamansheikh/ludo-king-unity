import { El, Fit, Align } from './el';
import { FrameStyle } from './frame-style';
import { STAGE_H, STAGE_W, Theme, rgba } from './theme';
import { Ease, Tween, fadeTo, pop } from './tween';
import { box, frame, gameButton, icon, label, node } from './ui';

export enum ToastKind { Info, Success, Error }

/** Base for every full-stage screen. */
export abstract class UiScreen {
    root!: El;
    router!: Router;

    /** Create the screen's UI under `root`. */
    abstract build(): void;

    onShow(): void { /* optional */ }
    onHide(): void { /* optional */ }
    /** Android-style back. Return true when handled. */
    onBack(): boolean { return false; }
    tick(_dt: number): void { /* optional */ }
}

type Factory = () => UiScreen;

/** Owns the stage: one active screen, a popup layer above it, and toasts. Screens cross-fade. */
export class Router {
    current: UiScreen | null = null;
    /** Makes the lobby; set at start-up. */
    home!: Factory;

    private readonly screens: El;
    private readonly popupLayer: El;
    private readonly toasts: El;
    private popups: El[] = [];
    private history: Factory[] = [];
    private factory: Factory | null = null;

    constructor(stage: El) {
        this.screens = node(stage, 'Screens').stretch();
        this.popupLayer = node(stage, 'Popups').stretch();
        this.toasts = node(stage, 'Toasts').stretch();
    }

    /** Replace the current screen; `remember` keeps the old one for Back. */
    show(factory: Factory, remember = false): void {
        if (!remember) this.history = [];
        else if (this.factory) this.history.push(this.factory);
        this.replace(factory);
    }

    /** Rebuilds the current place with another screen, keeping what Back returns to. */
    replace(factory: Factory): void {
        this.factory = factory;
        this.swap(factory());
    }

    /** Back to the lobby, forgetting the history. */
    showHome(): void { this.show(this.home); }

    back(): void {
        const f = this.history.pop();
        if (f) this.replace(f);
    }

    private swap(next: UiScreen): void {
        this.closeAllPopups();
        const old = this.current;
        if (old) {
            old.onHide();
            const root = old.root;
            root.node.pauseSystemEvents(true);
            fadeTo(root, 0, 0.18, Ease.Linear, () => root.destroy());
        }
        next.router = this;
        next.root = node(this.screens, next.constructor.name).middle(STAGE_W, STAGE_H);
        next.build();
        this.current = next;
        next.root.alpha = 0;
        fadeTo(next.root, 1, 0.22);
        next.onShow();
    }

    tick(dt: number): void {
        if (this.current) this.current.tick(dt);
    }

    // ── Popups ──────────────────────────────────────────────────────────
    /** A modal layer with a dim behind it. Build the content into the returned element. */
    openPopup(name: string, closeOnDim = true, dim = rgba(0, 0.075, 0.114, 0.69)): El {
        const layer = node(this.popupLayer, name).middle(STAGE_W, STAGE_H);
        const scrim = node(layer, 'Scrim').stretch();
        box(scrim, dim, 0, 'Dim').stretch();
        if (closeOnDim) scrim.tap(() => this.closePopup(layer), true);
        else scrim.block();
        this.popups.push(layer);
        layer.alpha = 0;
        fadeTo(layer, 1, 0.18);
        return layer;
    }

    closePopup(layer: El): void {
        const i = this.popups.indexOf(layer);
        if (i < 0) return;
        this.popups.splice(i, 1);
        layer.node.pauseSystemEvents(true);
        fadeTo(layer, 0, 0.15, Ease.Linear, () => layer.destroy());
    }

    closeAllPopups(): void {
        for (const p of this.popups.slice()) this.closePopup(p);
    }

    isOpen(layer: El): boolean { return this.popups.indexOf(layer) >= 0; }

    handleBack(): void {
        if (this.popups.length > 0) {
            this.closePopup(this.popups[this.popups.length - 1]);
            return;
        }
        if (this.current && this.current.onBack()) return;
        this.back();
    }

    // ── Standard dialogs ────────────────────────────────────────────────
    /**
     * Two-button dialog. With `danger` the safe choice is green on the left and the
     * risky one red on the right; otherwise the main choice is green on the left.
     */
    confirm(title: string, body: string, yes: string, no: string, onYes: () => void, danger = false, art = ''): void {
        const layer = this.openPopup('Confirm', false, Theme.gameDim);
        const h = art ? 806 : 594;
        const p = frame(layer, FrameStyle.GameTeal, 30, 'Dialog').place(48, 720 - h / 2, 984, h).block();
        pop(p);
        if (art) icon(p, art).place(386, 62, 212, 212);
        const top = art ? 308 : 44;
        label(p, title, 62, Theme.goldLight, true, Align.Center, 'Title').place(42, top, 900, 86);
        label(p, body, 44, Theme.ivory, true, Align.Center, 'Body', true).place(42, top + 104, 900, 150);
        const accept = (): void => { this.closePopup(layer); onYes(); };
        const cancel = (): void => this.closePopup(layer);
        const by = h - 210;
        if (danger) {
            gameButton(p, no, FrameStyle.GameGreen, cancel).place(52, by, 428, 120);
            gameButton(p, yes, FrameStyle.GameRed, accept).place(504, by, 428, 120);
        } else {
            gameButton(p, yes, FrameStyle.GameGreen, accept).place(52, by, 428, 120);
            gameButton(p, no, FrameStyle.GameWhite, cancel).place(504, by, 428, 120);
        }
    }

    /** One-button dialog with an optional big icon. */
    info(title: string, body: string, ok = 'OK', onOk: (() => void) | null = null, art = ''): void {
        const layer = this.openPopup('Info', false, Theme.gameDim);
        const h = (art ? 728 : 470) + (body ? 110 : 0);
        const p = frame(layer, FrameStyle.GameTeal, 30, 'Dialog').place(48, 720 - h / 2, 984, h).block();
        pop(p);
        if (art) icon(p, art).place(370, 66, 244, 244);
        const top = art ? 336 : 60;
        label(p, title, 54, Theme.goldLight, true, Align.Center, 'Title').place(42, top, 900, 112);
        if (body) label(p, body, 40, Theme.ivory, true, Align.Center, 'Body', true).place(42, top + 120, 900, 110);
        gameButton(p, ok, FrameStyle.GameGreen, () => {
            this.closePopup(layer);
            if (onOk) onOk();
        }, 44).place(52, h - 172, 880, 116);
    }

    /** Banner at the top of the sheet that hides itself. */
    toast(text: string, seconds = 2.2, kind = ToastKind.Info): void {
        const style = [FrameStyle.GameBlue, FrameStyle.GameGreen, FrameStyle.GameRed][kind];
        const root = node(this.toasts, 'Toast').place(159, 186, 762, 110);
        frame(root, style, 30, 'Bg').stretch();
        label(root, text, 46, Theme.ivory, true, Align.Center, 'Text').stretch(16).fit(Fit.Shrink);
        pop(root);
        Tween.delay(seconds, () => { if (!root.dead) fadeTo(root, 0, 0.3, Ease.Linear, () => root.destroy()); });
    }
}
