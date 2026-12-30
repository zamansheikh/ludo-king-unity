import { Sound } from '../app/audio';
import { backgroundFor } from '../app/catalog';
import { FriendBook } from '../app/friend-book';
import { MatchMode, MatchSetup, SeatKind, SeatSetup } from '../app/match-setup';
import { Profile } from '../app/profile';
import { chooseMove } from '../core/bot-brain';
import { commas } from '../core/format';
import { LudoGame } from '../core/ludo-game';
import { FINISH, LAST_TRACK_STEP, isSafeTrackIndex, partner, trackIndex } from '../core/ludo-rules';
import { BotLevel, GameVariant, MoveOutcome, PlayerColor, TurnPhase, pawnsToWin } from '../core/ludo-types';
import { BoardView, finishSpot, stepSpot } from '../game/board';
import { DiceView } from '../game/dice';
import { PlayerPlate } from '../game/plate';
import { ServerMessage, StateInfo } from '../net/net-messages';
import { OnlineClient } from '../net/online-client';
import { WebBridge } from '../net/web-bridge';
import { Align, El, Fit, Img, Txt } from '../ui/el';
import { FrameStyle } from '../ui/frame-style';
import { ToastKind, UiScreen } from '../ui/router';
import { emblemPath, iconPath } from '../ui/sprites';
import { Theme, colorKey, hex, rgba } from '../ui/theme';
import { Ease, Flow, FlowHandle, Tween, fadeTo, pop } from '../ui/tween';
import { box, frame, framedAvatar, gameButton, icon, image, label, node, seatAvatar } from '../ui/ui';
import { nav } from './nav';
import { ResultScreen } from './result';
import { progressBar } from './widgets';

const EMOTES = ['laugh', 'angry', 'cry', 'cool', 'love', 'wow', 'thumbs_up', 'clap', 'sleepy', 'fire', 'crown', 'gg'];
const PHRASES = ['Good luck!', 'Nice move!', 'Hurry up!', 'Oops!', 'Well played', 'Thanks!', 'Revenge time!', 'GG'];
const PHRASE_PREFIX = 'say:';

/** Bottom left, top left, top right, bottom right. */
const PLATE_SPOTS = [[48, 1236], [48, 152], [612, 152], [612, 1236]];

/** This many turns waiting to be shown means the page was asleep or the device is too slow. */
const TURNS_BEHIND = 4;

/** Dev switch: ?autoplay=1 lets local human seats play themselves (for soak tests). */
const autoplay = (): boolean => WebBridge.param('autoplay') === '1';

const playsItself = (seat: SeatSetup): boolean => seat.kind === SeatKind.Bot || (autoplay() && seat.kind === SeatKind.LocalHuman);

/**
 * The match. Local and vs-computer games are driven here with the rules
 * engine; online games replay the server's rolls and moves through the
 * same engine so both sides always agree.
 */
export class GameScreen extends UiScreen {
    private static musicWasOn = true;

    private readonly plates = new Map<PlayerColor, PlayerPlate>();
    private inbox: ServerMessage[] = [];
    private flow: FlowHandle | null = null;

    private game!: LudoGame;
    private board!: BoardView;
    private fx!: El;
    private overlay!: El;
    private mainDice!: DiceView;
    private pointer!: Img;
    private rollDim!: El;
    private teamProgress: { text: Txt; set: (amount: number) => void } | null = null;
    private readonly muted: PlayerColor[] = [];

    private alive = false;
    private awaitRoll = false;
    private awaitMove = false;
    private inputColor = PlayerColor.Red;
    private chosenPawn = -1;
    private moveSent = false;
    private lastHuman = -1;
    private leftCount = 0;
    private botHasMySeat = false;
    private seatTaken: El | null = null;
    private reconnecting: El | null = null;
    private turnEndsAt = -1;
    private timerColor = PlayerColor.Red;
    private lastTickSecond = -1;
    private captures = 0;
    private sixes = 0;

    constructor(private readonly setup: MatchSetup) { super(); }

    get isOnline(): boolean { return this.setup.isOnline; }

    private isLocalHuman(c: PlayerColor): boolean {
        const seat = this.setup.seat(c);
        return !!seat && seat.kind === SeatKind.LocalHuman;
    }

    private get localHumans(): number { return this.setup.seats.filter(s => s.kind === SeatKind.LocalHuman).length; }

    build(): void {
        const { root, setup } = this;
        image(root, backgroundFor(Profile.data.theme, false), 'Background').fill().stretch();
        box(root, Theme.ivory, 6, 'Handle').place(480, 24, 120, 12);

        this.game = new LudoGame({ variant: setup.variant, seats: setup.seats.map(s => s.color) });
        const state = setup.start && setup.start.state;
        if (state && state.steps && state.steps.length === 16) this.restoreFromServer(state);

        this.board = new BoardView(root, Profile.data.board, setup.viewColor);
        this.board.bind(this.game, Profile.data.pawn);
        this.board.onPawnTapped = this.onPawnTapped;
        this.rollDim = box(root, Theme.gameDim, 0, 'RollDim').place(0, 236, 1080, 990);
        this.rollDim.active = false;

        this.buildHud();
        for (const seat of setup.seats) this.buildPlate(seat);
        this.refreshPips();

        // The big die between the bottom plates is the one local players roll (Figma dice_5).
        this.mainDice = new DiceView(root, Profile.data.dice);
        this.mainDice.root.place(470, 1244, 140, 140);
        this.mainDice.onTapped = () => this.onDiceTapped();
        this.pointer = image(root, 'art/ui/tap_pointer', 'TapPointer').place(556, 1330, 62, 62);
        this.pointer.active = false;

        this.fx = node(root, 'Fx').stretch();
        this.overlay = node(root, 'Overlay').stretch();
    }

    /** Figma "Gameplay HUD": menu, prize (or team) plate, sound and chat. */
    private buildHud(): void {
        const { root, setup } = this;
        const menu = gameButton(root, '', FrameStyle.GameMenu, () => this.openMenu()).place(48, 72, 80, 80);
        for (let i = 0; i < 3; i++) box(menu, Theme.ivory, 4, 'Bar' + i).place(20, 23 + i * 14, 40, 8);
        if (setup.variant === GameVariant.Team) {
            const red = setup.viewColor === PlayerColor.Red || setup.viewColor === PlayerColor.Yellow;
            const plate = frame(root, FrameStyle.GameRed, 27, 'TeamPlate').place(152, 72, 500, 60);
            label(plate, red ? 'Team Red-Yellow' : 'Team Green-Blue', 32, Theme.ivory, true).stretch();
            const bar = progressBar(root, 266, 134, 268, 15, 2);
            const count = frame(root, FrameStyle.GameTeal, 13, 'TeamCount', 2).place(690, 95, 150, 47);
            this.teamProgress = { text: label(count, '', 20, Theme.ivory, true).stretch(), set: bar.set };
        } else {
            const plate = frame(root, FrameStyle.GameTeal, 30, 'Prize').place(293, 72, 494, 80);
            label(plate, this.headline(), 40, Theme.ivory, true).stretch(10).fit(Fit.Shrink);
        }
        const speaker = icon(root, Profile.data.sound ? 'sound_on' : 'sound_off', 'Sound').place(858, 72, 80, 80);
        speaker.tap(() => {
            // Silences everything; music only comes back if it was on before.
            const d = Profile.data;
            const on = !d.sound;
            if (!on) GameScreen.musicWasOn = d.music;
            d.sound = on;
            d.music = on && GameScreen.musicWasOn;
            Profile.save();
            speaker.show(iconPath(on ? 'sound_on' : 'sound_off'));
        });
        icon(root, 'chat', 'Chat').place(952, 72, 80, 80).tap(() => this.openQuickChat());
    }

    private headline(): string {
        const { setup } = this;
        if (setup.variant === GameVariant.Quick) return 'Quick Ludo \u00B7 First to 2';
        if (setup.prize > 0) return 'Prize: ' + commas(setup.prize);
        if (setup.mode === MatchMode.VsComputer) return 'Vs Computer \u00B7 ' + setup.seats.filter(s => s.kind === SeatKind.Bot)[0].botLevelName;
        return setup.mode === MatchMode.Local ? 'Local Game' : setup.mode === MatchMode.Friends ? 'Friends Room' : 'Classic Ludo';
    }

    /** 0 bottom left (the viewer), then clockwise. */
    private corner(c: PlayerColor): number { return (c - this.setup.viewColor + 4) % 4; }

    private buildPlate(seat: SeatSetup): void {
        const corner = this.corner(seat.color);
        const [x, y] = PLATE_SPOTS[corner];
        // Local humans roll the big die, so their plate shows none.
        const plate = new PlayerPlate(this.root, seat, 'dice_classic', corner === 1 || corner === 2, x, y,
            seat.level > 0 ? 'Lv ' + seat.level : '', seat.kind !== SeatKind.LocalHuman);
        plate.avatar.tap(() => this.openProfile(seat));
        plate.setStatus(this.statusFor(seat.color));
        this.plates.set(seat.color, plate);
    }

    private plate(c: PlayerColor): PlayerPlate { return this.plates.get(c)!; }

    /** The die a seat rolls with: the big one for anyone on this device, else their plate's. */
    private diceFor(c: PlayerColor): DiceView { return this.isLocalHuman(c) ? this.mainDice : this.plate(c).dice; }

    onShow(): void {
        this.alive = true;
        if (!this.isOnline) {
            this.flow = Tween.play(this.localLoop());
            return;
        }
        this.inbox = OnlineClient.backlog;
        OnlineClient.backlog = [];
        OnlineClient.inMatchScreen = true;
        OnlineClient.messageReceived.on(this.onServerMessage);
        OnlineClient.connectionChanged.on(this.onConnectionChanged);
        this.flow = Tween.play(this.onlineLoop());
    }

    onHide(): void {
        this.alive = false;
        if (this.flow) this.flow.stop();
        if (!this.isOnline) return;
        OnlineClient.inMatchScreen = false;
        OnlineClient.messageReceived.off(this.onServerMessage);
        OnlineClient.connectionChanged.off(this.onConnectionChanged);
    }

    onBack(): boolean {
        this.openMenu();
        return true;
    }

    tick(dt: number): void {
        this.plates.forEach(p => p.tick(dt));
        this.mainDice.tick(dt);
        if (this.turnEndsAt <= 0) return;
        const left = this.turnEndsAt - Tween.time;
        this.plate(this.timerColor).setTimer(Math.max(0, Math.min(1, left / Math.max(1, this.setup.turnSeconds))));
        const sec = Math.ceil(left);
        if (this.timerColor === this.setup.viewColor && sec <= 5 && sec >= 1 && sec !== this.lastTickSecond) {
            this.lastTickSecond = sec;
            Sound.play('tick');
        }
    }

    // ── Input ──────────────────────────────────────────────────────────
    private onDiceTapped(): void {
        if (!this.awaitRoll) return;
        this.stopAskingForRoll();
        if (this.isOnline) OnlineClient.roll();
    }

    /** Lights up the big die: "Tap to roll". */
    private askForRoll(color: PlayerColor): void {
        this.announceTurn(color);
        this.inputColor = color;
        this.awaitRoll = true;
        this.mainDice.setReady(true);
        this.pointer.active = true;
        this.plate(color).setStatus('Tap to roll');
        if (autoplay()) Tween.delay(0.3, () => this.onDiceTapped());
    }

    private stopAskingForRoll(): void {
        if (this.awaitRoll) this.plate(this.inputColor).setStatus(this.statusFor(this.inputColor));
        this.awaitRoll = false;
        this.mainDice.setReady(false);
        this.pointer.active = false;
    }

    private readonly onPawnTapped = (color: PlayerColor, pawn: number): void => {
        if (!this.awaitMove || color !== this.inputColor || this.game.currentMovable().indexOf(pawn) < 0) return;
        this.awaitMove = false;
        this.chosenPawn = pawn;
        this.board.clearMovable();
        this.clearCallout('TapPawn');
        if (this.isOnline) {
            this.moveSent = true;
            OnlineClient.move(pawn);
        }
    };

    private askForMove(color: PlayerColor, movable: number[]): void {
        this.inputColor = color;
        this.chosenPawn = -1;
        this.awaitMove = true;
        this.board.setMovable(color, movable, true);
        this.board.showDestinations(color, movable, this.game.lastRoll);
        this.callout('Tap a pawn to move', FrameStyle.GameTeal, 240, 700, 600, 110, 46, 1.6, 'TapPawn');
        if (autoplay()) Tween.delay(0.3, () => this.onPawnTapped(color, chooseMove(this.game, BotLevel.Hard)));
    }

    /** The only sensible choice when every option ends up the same, else -1. */
    private autoPick(movable: number[]): number {
        const { game } = this;
        const first = game.getStep(game.current, movable[0]);
        return movable.every(p => game.getStep(game.current, p) === first) ? movable[0] : -1;
    }

    // ── Local / vs computer ────────────────────────────────────────────
    private *localLoop(): Flow {
        const { game, board } = this;
        yield 0.5;
        while (this.alive && !game.isOver) {
            const color = game.current;
            const seat = this.setup.seat(color);
            this.setActive(color);
            if (game.phase === TurnPhase.Roll) {
                if (playsItself(seat)) yield 0.55;
                else {
                    if (this.needsHandOver(color)) yield* this.passThePhone(seat);
                    this.askForRoll(color);
                    while (this.awaitRoll) yield;
                }
                yield* this.doRoll(1 + Math.floor(Math.random() * 6));
                continue;
            }
            const movable = game.currentMovable();
            let pawn = this.autoPick(movable);
            if (playsItself(seat)) {
                board.setMovable(color, movable, false);
                yield 0.4;
                pawn = chooseMove(game, seat.kind === SeatKind.Bot ? seat.botLevel : BotLevel.Hard);
            } else if (pawn >= 0) {
                board.setMovable(color, movable, false);
                yield 0.3;
            } else {
                this.askForMove(color, movable);
                while (this.awaitMove) yield;
                pawn = this.chosenPawn;
            }
            yield* this.doMove(pawn);
        }
        if (this.alive) yield* this.finishLocal();
    }

    private *doRoll(value: number): Flow {
        const { game } = this;
        const color = game.current;
        const mine = this.isLocalHuman(color);
        this.rollDim.active = mine;
        yield* this.diceFor(color).roll(value);
        this.rollDim.active = false;
        const outcome = game.roll(value);
        if (value === 6 && color === this.setup.viewColor) this.sixes++;
        if (outcome.turnLost) {
            Sound.play('turn_lost');
            this.callout('Turn lost', FrameStyle.GameRed, 316, 648, 459, 171, 58, 1.1);
            yield 1.1;
        } else if (outcome.noMoves) {
            this.plate(color).setStatus(value === 6 ? 'Roll again!' : 'No moves');
            yield 0.7;
            this.plate(color).setStatus(this.statusFor(color));
        } else if (value === 6) {
            Sound.play('six');
            if (mine) this.callout('Six! Roll again', FrameStyle.GamePurple, 280, 1066, 520, 110, 58, 1.1);
        }
    }

    private *doMove(pawn: number): Flow {
        const { game, board } = this;
        const color = game.current;
        board.clearMovable();
        const o = game.move(pawn);
        yield* board.animateMove(color, pawn, o.fromStep, o.toStep);
        const to = o.toStep;
        if (this.isLocalHuman(color) && to > 0 && to <= LAST_TRACK_STEP && o.captures.length === 0 && isSafeTrackIndex(trackIndex(color, to))) {
            this.callout('Safe!', FrameStyle.GameBlue, 419, 692, 242, 110, 46, 1);
            board.burst(stepSpot(color, to), 'fx_shield', 110, 0.9);
        }
        yield* this.afterMove(o);
    }

    private *afterMove(o: MoveOutcome): Flow {
        const { board } = this;
        const color = o.player;
        const mine = this.isLocalHuman(color);
        for (const c of o.captures) {
            if (color === this.setup.viewColor) this.captures++;
            Sound.play('capture');
            Sound.vibrate(60);
            this.callout('POW!', FrameStyle.GameRed, 362, 622, 356, 110, 72, 1);
            if (mine) this.callout('+1 capture', FrameStyle.GameTeal, 380, 448, 320, 110, 40, 1.2, 'Capture');
            yield* board.animateCapture(c.color, c.pawn);
            this.botReact(color, c.color);
        }
        if (o.reachedHome) {
            Sound.play('home');
            board.burst(finishSpot(color, 1), 'fx_home_sparkle', 300, 0.9);
            if (mine) this.pawnHomeMoment();
        }
        board.relayout(true);
        this.refreshPips();
        if (o.playerFinished) {
            this.router.toast(`${this.setup.seat(color).name} brought every pawn home!`, 2.2, ToastKind.Success);
            this.plate(color).setStatus('Finished!');
        }
        if (o.extraTurn && !o.gameOver) {
            const captured = o.captures.length > 0;
            if (mine && (captured || o.reachedHome)) this.callout('Roll again', FrameStyle.GameGreen, 322, 1080, 436, 110, 46, 1.1);
            yield captured ? 0.35 : 0.2;
        } else yield 0.15;
    }

    private *finishLocal(): Flow {
        const { setup } = this;
        this.board.clearMovable();
        this.setActive(-1);
        yield 0.8;
        const ranking = this.game.ranking.slice();
        const versus = setup.mode === MatchMode.VsComputer;
        const won = versus && this.isLocalHuman(ranking[0]);
        const rewards: { [color: number]: number } = {};
        if (won) {
            const level = Math.max(...setup.seats.filter(s => s.kind === SeatKind.Bot).map(s => s.botLevel));
            rewards[ranking[0]] = [60, 120, 250][level];
            Profile.addCoins(rewards[ranking[0]]);
        }
        const xp = versus ? Profile.recordMatch(won, false, this.captures, this.sixes) : 0;
        this.recordHistory(ranking, rewards);
        this.router.show(() => new ResultScreen(setup, { ranking, rewards, xp, deserted: false }));
    }

    // ── Online ─────────────────────────────────────────────────────────
    private readonly onServerMessage = (m: ServerMessage): void => {
        if (['turn', 'rolled', 'moved', 'emote', 'missed', 'seat', 'left', 'gameOver', 'matchStart'].indexOf(m.t) >= 0) this.inbox.push(m);
        else if (m.t === 'error') this.router.toast(m.message, 2.2, ToastKind.Error);
    };

    private readonly onConnectionChanged = (connected: boolean): void => {
        if (connected) this.hideReconnecting();
        else this.showReconnecting();
    };

    private get turnsWaiting(): number { return this.inbox.filter(m => m.t === 'turn').length; }

    private isOurRestart(m: ServerMessage): boolean {
        return !!this.setup.start && m.matchId === this.setup.start.matchId && !!m.state;
    }

    private *onlineLoop(): Flow {
        yield 0.3;
        this.setActive(this.game.current);
        while (this.alive) {
            if (this.inbox.length === 0) {
                yield;
                continue;
            }
            if (this.turnsWaiting >= TURNS_BEHIND) this.catchUp();
            const m = this.inbox.shift()!;
            const color: PlayerColor = m.color;
            const { viewColor } = this.setup;
            switch (m.t) {
                case 'turn': this.handleTurn(m); break;
                case 'rolled': yield* this.onlineRolled(m); break;
                case 'moved': yield* this.onlineMoved(m); break;
                case 'emote': this.showEmote(color, m.id); break;
                case 'missed':
                    this.plate(color).setStatus(`Missed turn ${m.missed}/3`);
                    if (color === viewColor) this.callout('Time ran out - automatic move', FrameStyle.GameTeal, 114, 700, 852, 110, 42, 1.8);
                    break;
                case 'seat':
                    this.seatChanged(m);
                    if (color !== viewColor && m.bot) {
                        this.callout(`${this.setup.seat(color).name} disconnected - a bot is playing for them`, FrameStyle.GameTeal, 58, 686, 964, 110, 36, 2.2, 'BotTakeover', false);
                    }
                    break;
                case 'left':
                    this.playerLeft(m);
                    this.board.relayout(true);
                    this.router.toast(`${this.setup.seat(color).name} left the table`);
                    break;
                case 'matchStart': if (this.isOurRestart(m)) this.takeState(m.state!); break;
                case 'gameOver':
                    yield* this.finishOnline(m);
                    return;
            }
        }
    }

    /** Starts again from the server's position (after reconnecting). */
    private takeState(state: StateInfo): void {
        this.restoreFromServer(state);
        this.setBotHasMySeat(false);
        this.hideReconnecting();
        this.showPositionNow();
    }

    /** Puts everything where the rules engine says it is, without animation. */
    private showPositionNow(): void {
        this.stopAskingForRoll();
        this.awaitMove = false;
        this.moveSent = false;
        this.board.clearMovable();
        this.board.relayout(false);
        this.refreshPips();
    }

    private seatChanged(m: ServerMessage): void {
        const plate = this.plate(m.color);
        plate.setStatus(m.bot || m.connected ? '' : 'Reconnecting...');
        plate.setTakenOver(m.bot);
        if (m.color === this.setup.viewColor) this.setBotHasMySeat(m.bot);
    }

    private playerLeft(m: ServerMessage): void {
        this.game.forfeit(m.color);
        this.board.setLeft(m.color);
        this.plate(m.color).setGone('Left');
        this.leftCount++;
    }

    /**
     * A page in the background gets every message but draws nothing. Coming back, this plays
     * the missed turns without animation, so the board joins the table at the latest turn.
     */
    private catchUp(): void {
        const { game } = this;
        for (let turns = this.turnsWaiting; turns > 0;) {
            if (this.inbox[0].t === 'turn' && --turns === 0) break; // the latest turn is shown as usual
            const m = this.inbox.shift()!;
            const color: PlayerColor = m.color;
            const mine = color === this.setup.viewColor;
            if (m.t === 'rolled') {
                if (game.current !== color || game.phase !== TurnPhase.Roll) {
                    this.outOfSync(m);
                    continue;
                }
                game.roll(m.value);
                this.diceFor(color).show(m.value);
                if (m.value === 6 && mine) this.sixes++;
            } else if (m.t === 'moved') {
                if (game.current !== color || game.phase !== TurnPhase.Move || !game.canMove(color, m.pawn, game.lastRoll)) {
                    this.outOfSync(m);
                    continue;
                }
                const captured = game.move(m.pawn).captures.length;
                if (mine) this.captures += captured;
                if (game.hasFinished(color)) this.plate(color).setStatus(this.statusFor(color));
            } else if (m.t === 'seat') this.seatChanged(m);
            else if (m.t === 'left') this.playerLeft(m);
            else if (m.t === 'matchStart' && this.isOurRestart(m)) this.takeState(m.state!);
        }
        this.showPositionNow();
    }

    private outOfSync(m: ServerMessage): void {
        console.warn(`[Game] Out of sync: engine ${this.game.current}/${this.game.phase}, server ${m.t} ${m.color} pawn ${m.pawn}`);
    }

    private restoreFromServer(s: StateInfo): void {
        this.game.restore(s.steps, s.current, s.phase, s.lastRoll, s.sixStreak, s.finished || [], s.left || []);
    }

    private handleTurn(m: ServerMessage): void {
        const color: PlayerColor = m.color;
        this.setActive(color);
        this.timerColor = color;
        this.lastTickSecond = -1;
        this.turnEndsAt = Tween.time + Math.max(1, m.remaining > 0 ? m.remaining : m.seconds);
        const mine = color === this.setup.viewColor;
        if (!mine) {
            if (m.phase === TurnPhase.Roll) this.callout(`${this.setup.seat(color).name}'s turn`, FrameStyle.GameTeal, 330, 1100, 420, 110, 46, 0.9, 'Turn');
            return;
        }
        if (this.botHasMySeat || m.phase !== this.game.phase) return;
        if (m.phase === TurnPhase.Roll) this.askForRoll(color);
        else if (m.phase === TurnPhase.Move) this.offerMove(color);
    }

    private offerMove(color: PlayerColor): void {
        const movable = this.game.currentMovable();
        if (movable.length === 0 || this.moveSent || this.botHasMySeat) return;
        const pawn = this.autoPick(movable);
        if (pawn < 0) {
            this.askForMove(color, movable);
            return;
        }
        this.awaitMove = false;
        this.board.setMovable(color, movable, false);
        this.moveSent = true;
        Tween.delay(0.3, () => { if (this.alive) OnlineClient.move(pawn); });
    }

    private *onlineRolled(m: ServerMessage): Flow {
        const { game } = this;
        const color: PlayerColor = m.color;
        this.stopAskingForRoll();
        if (game.current !== color || game.phase !== TurnPhase.Roll) {
            this.outOfSync(m);
            return;
        }
        this.setActive(color);
        yield* this.doRoll(m.value);
        if ((game.phase as TurnPhase) !== TurnPhase.Move) return;
        if (color === this.setup.viewColor && game.current === color) this.offerMove(color);
        else this.board.setMovable(color, game.currentMovable(), false);
    }

    private *onlineMoved(m: ServerMessage): Flow {
        const { game } = this;
        const color: PlayerColor = m.color;
        this.awaitMove = false;
        this.moveSent = false;
        this.turnEndsAt = -1;
        this.plate(color).setTimer(-1);
        if (game.current !== color || game.phase !== TurnPhase.Move || !game.canMove(color, m.pawn, game.lastRoll)) {
            this.outOfSync(m);
            return;
        }
        this.clearCallout('TapPawn');
        yield* this.doMove(m.pawn);
    }

    private *finishOnline(m: ServerMessage): Flow {
        const { setup } = this;
        this.board.clearMovable();
        this.setActive(-1);
        this.turnEndsAt = -1;
        yield 0.8;
        const ranking: PlayerColor[] = m.ranking;
        const rewards: { [color: number]: number } = {};
        for (const r of m.rewards) rewards[r.color] = r.coins;
        Profile.setCoins(m.coins);
        const team = setup.variant === GameVariant.Team;
        const won = ranking[0] === setup.viewColor || (team && ranking[1] === setup.viewColor);
        const xp = Profile.recordMatch(won, true, this.captures, this.sixes);
        this.recordHistory(ranking, rewards);
        const deserted = won && this.leftCount >= setup.seats.length - (team ? 2 : 1);
        this.router.show(() => new ResultScreen(setup, { ranking, rewards, xp, deserted }));
    }

    // ── Match History ──────────────────────────────────────────────────
    private addHistory(result: string, coins: number): void {
        const { seats, variant, viewColor } = this.setup;
        Profile.addHistory({ mode: GameVariant[variant], result, coins, opponents: seats.filter(s => s.color !== viewColor).map(s => s.name).join(', ') });
    }

    /** Walking out of an online match counts as a lost game, as it does on the server. */
    private recordLeaving(): void {
        // Someone who already finished keeps their place; the server pays and counts it.
        if (this.game.hasFinished(this.setup.viewColor)) return;
        Profile.recordMatch(false, true, this.captures, this.sixes, true);
        this.addHistory('Left', -this.setup.fee);
    }

    private recordHistory(ranking: PlayerColor[], rewards: { [color: number]: number }): void {
        const { mode, variant, viewColor, fee } = this.setup;
        if (mode === MatchMode.Local || ranking.length === 0) return;
        const place = ranking.indexOf(viewColor);
        const team = variant === GameVariant.Team;
        const won = place === 0 || (team && place === 1);
        const result = won ? 'Won' : ranking.length > 2 && place > 0 && !team ? ['', '2nd', '3rd', '4th'][place] : 'Lost';
        this.addHistory(result, (rewards[viewColor] || 0) - fee);
    }

    // ── Presentation helpers ───────────────────────────────────────────
    /** Lights up one plate; -1 for none. */
    private setActive(color: PlayerColor | -1): void { this.plates.forEach((p, c) => p.setActive(c === color)); }

    private statusFor(c: PlayerColor): string { return this.game.hasFinished(c) ? 'Finished!' : ''; }

    private refreshPips(): void {
        const { game, setup } = this;
        this.plates.forEach((p, c) => p.setPawnsHome(game.pawnsHome(c), pawnsToWin(setup.variant)));
        if (!this.teamProgress) return;
        const home = game.pawnsHome(setup.viewColor) + game.pawnsHome(partner(setup.viewColor));
        this.teamProgress.text.text = `${home} / 8 home`;
        this.teamProgress.set(home / 8);
    }

    // ── Callouts (Figma "auto-hides" banners) ──────────────────────────
    private callout(text: string, style: FrameStyle, x: number, y: number, w: number, h: number, size: number, seconds: number, name = 'Callout', title = true): void {
        this.clearCallout(name);
        const root = node(this.fx, name).place(x, y, w, h);
        frame(root, style, 30, 'Bg').stretch();
        label(root, text, size, Theme.ivory, title).stretch(12).fit(Fit.Shrink);
        pop(root, 0.3);
        this.vanish(root, seconds, 0.25);
    }

    private clearCallout(name: string): void {
        const old = this.fx.find(name);
        if (old) old.destroy();
    }

    private vanish(el: El, after: number, fade: number): void {
        Tween.delay(after, () => { if (!el.dead) fadeTo(el, 0, fade, Ease.Linear, () => el.destroy()); });
    }

    private announceTurn(color: PlayerColor): void {
        Sound.play('your_turn');
        const shared = this.setup.mode === MatchMode.Local && this.localHumans > 1;
        this.callout(shared ? `${this.setup.seat(color).name}'s turn` : 'Your turn!', FrameStyle.GameRed, 312, 720, 456, 110, 46, 1.1, 'Turn');
    }

    /** Figma 6.4: a crown and a row of stars over the board. */
    private pawnHomeMoment(): void {
        const root = node(this.fx, 'PawnHome').stretch();
        icon(root, 'crown').place(418, 536, 244, 244);
        for (let i = 0; i < 6; i++) image(root, 'art/ui/controls/star_gold', 'Star_' + i).place(364 + i * 62, i % 2 === 0 ? 550 : 490, 46, 46);
        pop(root, 0.4);
        this.vanish(root, 1.2, 0.3);
    }

    // ── Pass the phone (Figma 5.7) ─────────────────────────────────────
    private needsHandOver(color: PlayerColor): boolean {
        if (this.setup.mode !== MatchMode.Local || this.localHumans < 2) return false;
        const changed = this.lastHuman >= 0 && this.lastHuman !== color;
        this.lastHuman = color;
        return changed;
    }

    private *passThePhone(seat: SeatSetup): Flow {
        const layer = node(this.overlay, 'PassThePhone').stretch();
        box(layer, rgba(0.008, 0.086, 0.098, 0.62), 0, 'Dim').place(0, 72, 1080, 1368).block();
        const p = frame(layer, { stops: [{ at: 0, color: Theme.ink }, { at: 1, color: Theme.ink }], highlight: true, shadow: rgba(0, 0.086, 0.082, 0.88), shadowY: -8, shadowSoftness: 4 }, 54, 'Panel').place(72, 356, 936, 740);
        seatAvatar(p, seat.color, seat.picture).place(344, 44, 248, 248);
        image(p, emblemPath(colorKey(seat.color)), 'Emblem').place(505, 186, 122, 122);
        label(p, `${seat.name}'s turn`, 62, Theme.goldLight, true, Align.Center, 'Title').place(20, 312, 896, 96);
        label(p, `Pass the phone to ${seat.name}`, 42, Theme.ivory, true, Align.Center, 'Body').place(26, 420, 884, 86);
        let ready = false;
        const green = hex('239F39');
        const button = node(p, 'Ready').place(126, 568, 684, 120).tap(() => { ready = true; });
        frame(button, { stops: [{ at: 0, color: green }, { at: 1, color: green }], highlight: true, shadow: rgba(0, 0.086, 0.082, 0.88), shadowY: -8, shadowSoftness: 4 }, 38, 'Face').stretch();
        label(button, 'Ready', 52, Theme.ivory, true).stretch();
        pop(p, 0.35);
        while (!ready) yield;
        layer.destroy();
    }

    private botReact(attacker: PlayerColor, victim: PlayerColor): void {
        if (this.setup.mode !== MatchMode.VsComputer || Math.random() > 0.45) return;
        const coin = Math.random() < 0.5;
        if (this.setup.seat(attacker).kind === SeatKind.Bot) this.showEmote(attacker, coin ? 'laugh' : 'cool');
        else if (this.setup.seat(victim).kind === SeatKind.Bot) this.showEmote(victim, coin ? 'angry' : 'cry');
    }

    // ── Quick chat (Figma 7.1) and stickers (7.2) ───────────────────────
    private openQuickChat(): void {
        const { router, setup } = this;
        const layer = router.openPopup('QuickChat', true, Theme.gameDim);
        const p = frame(layer, FrameStyle.GameTeal, 30, 'Panel').place(48, 416, 984, 968).block();
        pop(p);
        const send = (id: string): void => {
            router.closePopup(layer);
            // With one phone, whoever's turn it is does the talking.
            const { current } = this.game;
            this.showEmote(setup.mode === MatchMode.Local && this.isLocalHuman(current) ? current : setup.viewColor, id);
            if (this.isOnline) OnlineClient.emote(id);
        };
        EMOTES.forEach((id, i) => {
            image(p, 'art/emotes/emote_' + id, 'Emote_' + id).place(60 + (i % 4) * 228, 22 + Math.floor(i / 4) * 166, 160, 160).tap(() => send(id));
        });
        PHRASES.forEach((text, i) => {
            gameButton(p, text, FrameStyle.GameWhite, () => send(PHRASE_PREFIX + text), 35, false).place(52 + (i % 2) * 446, 528 + Math.floor(i / 2) * 106, 434, 96);
        });
    }

    private showEmote(color: PlayerColor, id: string): void {
        if (!this.plates.has(color) || this.muted.indexOf(color) >= 0 || !id) return;
        if (!Profile.data.chat && color !== this.setup.viewColor) return;
        const phrase = id.indexOf(PHRASE_PREFIX) === 0 ? id.slice(PHRASE_PREFIX.length) : '';
        if ((phrase ? PHRASES.indexOf(phrase) : EMOTES.indexOf(id)) < 0) return;
        const corner = this.corner(color);
        const w = phrase ? 380 : 222;
        const bubble = node(this.fx, 'Sticker').place(corner >= 2 ? 1008 - w : 72, corner === 1 || corner === 2 ? 250 : 1000, w, phrase ? 110 : 216);
        frame(bubble, FrameStyle.GameWhite, 30, 'Bg').stretch();
        if (phrase) label(bubble, phrase, 40, Theme.ink, true).stretch(10);
        else image(bubble, 'art/emotes/emote_' + id, 'Emote').place(31, 26, 160, 160);
        Sound.play('pop');
        pop(bubble, 0.4);
        this.vanish(bubble, 2, 0.3);
    }

    // ── Player profile (Figma 7.3) ─────────────────────────────────────
    private openProfile(seat: SeatSetup): void {
        const { router, setup } = this;
        const layer = router.openPopup('PlayerProfile', true, Theme.gameDim);
        const p = frame(layer, FrameStyle.GameTeal, 30, 'Panel').place(48, 458, 984, 796).block();
        pop(p);
        const you = seat.kind === SeatKind.LocalHuman && seat.color === setup.viewColor;
        const avatar = seat.isBot || setup.mode === MatchMode.Local
            ? seatAvatar(p, seat.color, seat.picture)
            : framedAvatar(p, seat.picture, you ? Profile.data.frame : seat.frame, 228, 9);
        avatar.place(378, 48, 228, 228);
        const human = !you && this.isOnline && !seat.isServerBot;
        const extra = seat.level > 0 ? 'Lv ' + seat.level : seat.kind === SeatKind.Bot ? seat.botLevelName + ' bot' : seat.isServerBot ? 'Bot' : '';
        label(p, extra ? `${seat.name}   \u2022   ${extra}` : seat.name, 44, Theme.ivory, true, Align.Center, 'Name').place(42, 304, 900, 72);
        const { games, wins } = Profile.data;
        const rate = !you ? seat.winRate : games > 0 ? Math.round(100 * wins / games) : 0;
        if (you || human) label(p, `Win rate   ${rate}%`, 36, Theme.goldLight, false, Align.Center, 'WinRate').place(42, 392, 900, 60);
        if (human) {
            const status = FriendBook.statusOf(seat.id);
            const known = FriendBook.isFriend(seat.id) || status === 'sent';
            const text = status === 'sent' ? 'Request sent' : known ? 'Friends' : status === 'request' ? 'Accept friend' : 'Add friend';
            gameButton(p, text, known ? FrameStyle.GameDisabled : FrameStyle.GameGreen, () => {
                if (known) return;
                router.closePopup(layer);
                OnlineClient.addFriend(seat.id);
            }, 44).place(52, 494, 880, 116);
            gameButton(p, 'Report', FrameStyle.GameRed, () => {
                router.closePopup(layer);
                OnlineClient.report(seat.id);
            }).place(504, 644, 428, 104);
        }
        if (you) return;
        const at = this.muted.indexOf(seat.color);
        gameButton(p, at >= 0 ? 'Unmute' : 'Mute', FrameStyle.GameWhite, () => {
            if (at >= 0) this.muted.splice(at, 1);
            else this.muted.push(seat.color);
            router.closePopup(layer);
        }).place(52, 644, 428, 104);
    }

    // ── Connection and seat ────────────────────────────────────────────
    /** Figma 7.5: dim the table and show a red banner until we're back. */
    private showReconnecting(): void {
        if (this.reconnecting) return;
        this.reconnecting = node(this.overlay, 'Reconnecting').stretch();
        box(this.reconnecting, Theme.gameDim, 0, 'Dim').place(0, 60, 1080, 1380).block();
        const banner = frame(this.reconnecting, FrameStyle.GameRed, 30, 'Banner').place(200, 76, 680, 110);
        label(banner, 'Reconnecting...', 46, Theme.ivory, true).stretch();
        pop(banner);
    }

    private hideReconnecting(): void {
        if (this.reconnecting) this.reconnecting.destroy();
        this.reconnecting = null;
    }

    /** After three missed turns a bot plays for us; offer the seat back. */
    private setBotHasMySeat(taken: boolean): void {
        if (this.botHasMySeat === taken) return;
        this.botHasMySeat = taken;
        const { viewColor } = this.setup;
        if (!taken) {
            if (this.seatTaken) this.seatTaken.destroy();
            this.seatTaken = null;
            this.plate(viewColor).setStatus(this.statusFor(viewColor));
            return;
        }
        this.stopAskingForRoll();
        this.awaitMove = false;
        this.board.clearMovable();
        this.seatTaken = frame(this.overlay, FrameStyle.GameTeal, 30, 'SeatTaken').place(108, 560, 864, 320).block();
        label(this.seatTaken, 'A bot is playing for you', 50, Theme.goldLight, true).place(32, 36, 800, 90);
        gameButton(this.seatTaken, "I'm back", FrameStyle.GameGreen, () => OnlineClient.takeSeatBack(), 48).place(152, 158, 560, 120);
        pop(this.seatTaken);
    }

    // ── Pause menu (Figma 13.2) ────────────────────────────────────────
    private openMenu(): void {
        const { router } = this;
        const layer = router.openPopup('Menu', true, Theme.gameDim);
        const p = frame(layer, FrameStyle.GameTeal, 30, 'Panel').place(48, 406, 984, 806).block();
        pop(p);
        label(p, 'Paused', 58, Theme.goldLight, true, Align.Center, 'Title').place(42, 44, 900, 100);
        const button = (text: string, style: FrameStyle, y: number, onTap: () => void): void => { gameButton(p, text, style, onTap, 44).place(52, y, 880, 116); };
        button('Resume', FrameStyle.GameGreen, 176, () => router.closePopup(layer));
        button('How to Play', FrameStyle.GameWhite, 324, () => nav.howToPlayPopup(router));
        button('Settings', FrameStyle.GameWhite, 472, () => nav.settingsPopup(router));
        button('Quit', FrameStyle.GameRed, 620, () => {
            router.closePopup(layer);
            this.confirmLeave();
        });
    }

    private confirmLeave(): void {
        const body = !this.isOnline ? 'Your progress in this game will be lost.'
            : this.setup.fee > 0 ? 'You will lose your entry fee.' : 'Leaving ends the game for you.';
        this.router.confirm('Leave game?', body, 'Leave', 'Stay', () => {
            if (this.isOnline) {
                OnlineClient.leaveMatch();
                this.recordLeaving();
            }
            this.router.showHome();
        }, true, 'wifi_off');
    }
}
