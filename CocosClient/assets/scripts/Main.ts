import { _decorator, Component, EventKeyboard, Font, Input, KeyCode, Node, input, resources, screen, view } from 'cc';
import { Sound } from './app/audio';
import { backgroundFor } from './app/catalog';
import { FriendBook } from './app/friend-book';
import { MatchMode, MatchSetup } from './app/match-setup';
import { Profile } from './app/profile';
import { keepSessionAlive } from './net/api-client';
import { ServerMessage } from './net/net-messages';
import { OnlineClient } from './net/online-client';
import { WebBridge } from './net/web-bridge';
import { BotSetupScreen, LocalSetupScreen } from './screens/device-setup';
import { EventsScreen, LeaderboardScreen, openDailyReward } from './screens/events';
import { FriendsScreen, JoinRoomScreen } from './screens/friends';
import { GameScreen } from './screens/game';
import { LobbyScreen } from './screens/lobby';
import { nav } from './screens/nav';
import { PlayOnlineScreen } from './screens/online-setup';
import { ProfileScreen } from './screens/profile';
import { HowToPlayScreen, SettingsScreen, openHowToPlay, openSettings } from './screens/settings';
import { CoinsScreen, ShopScreen } from './screens/shop';
import { VersusScreen } from './screens/versus';
import { El, Fonts } from './ui/el';
import { Router, UiScreen } from './ui/router';
import { Sprites, avatarPath, iconPath } from './ui/sprites';
import { STAGE_H, STAGE_W } from './ui/theme';
import { Tween } from './ui/tween';
const { ccclass } = _decorator;

/** The page's loading screen (build-templates/web-mobile/index.ejs). */
interface LoadingPage {
    progress(amount: number): void;
    done(): void;
}

const LOBBY_ICONS = ['globe', 'friends', 'robot', 'two_pawns', 'shop', 'events', 'rewards', 'trophy', 'profile', 'coin', 'gem', 'bell'];
const LOBBY_SKINS = ['lobby_bar', 'lobby_chip', 'lobby_nav', 'lobby_badge', 'mode_yellow', 'mode_green', 'mode_purple', 'mode_red'];

/**
 * Entry point, on the Canvas of the main scene. The game is a 1080x1440 stage
 * at the bottom of the canvas: the page sizes the canvas to that shape, so the
 * stage fills it exactly; anywhere else it letterboxes.
 */
@ccclass('Main')
export class Main extends Component {
    private stage!: El;
    private router!: Router;
    /** Dev switch: ?speed=4 runs the game faster for soak tests. */
    private speed = 1;

    start(): void {
        this.speed = Math.max(0.25, Math.min(8, parseFloat(WebBridge.param('speed')) || 1));
        Profile.load();
        const canvas = this.node;
        const root = new El(null, 'Stage', new Node('Stage'));
        canvas.addChild(root.node);
        root.middle(STAGE_W, STAGE_H);
        this.stage = root;
        this.fitStage();
        screen.on('window-resize', this.fitStage, this);
        view.on('canvas-resize', this.fitStage, this);

        this.loadLobby(() => this.begin());
    }

    /** Fonts and the lobby's pictures, reported to the loading page. */
    private loadLobby(done: () => void): void {
        const page = (window as any).royalLudoLoader as LoadingPage | undefined;
        const d = Profile.data;
        const art = [backgroundFor(d.theme, false), avatarPath(d.avatar)]
            .concat(LOBBY_ICONS.map(iconPath), LOBBY_SKINS.map(s => 'art/ui/skins/' + s));
        const total = art.length + 2;
        let loaded = 0;
        const step = (): void => {
            loaded++;
            if (page) page.progress(loaded / total);
            if (loaded === total) {
                done();
                // Once the lobby has drawn, the loading page can go.
                this.scheduleOnce(() => { if (page) page.done(); }, 0.25);
            }
        };
        const font = (name: string, set: (f: Font) => void): void => {
            resources.load('fonts/' + name, Font, (err, f) => {
                if (err) console.warn('Missing font: ' + name);
                else {
                    f.addRef();
                    set(f);
                }
                step();
            });
        };
        font('LilitaOne-Regular', f => { Fonts.title.font = f; });
        font('Fredoka-SemiBold', f => { Fonts.body.font = f; });
        for (const path of art) Sprites.load(path, step);
    }

    private begin(): void {
        El.clickSound = () => Sound.play('click', 0.8);
        Sound.init();
        keepSessionAlive();
        this.connectScreens();

        const router = this.router = new Router(this.stage);
        router.home = () => new LobbyScreen();
        OnlineClient.messageReceived.on(this.onServerMessage);
        input.on(Input.EventType.KEY_DOWN, (e: EventKeyboard) => { if (e.keyCode === KeyCode.ESCAPE || e.keyCode === KeyCode.MOBILE_BACK) router.handleBack(); });
        router.showHome();
    }

    private connectScreens(): void {
        const open = (make: () => UiScreen) => (r: Router): void => r.show(make, true);
        nav.online = open(() => new PlayOnlineScreen());
        nav.friends = open(() => new FriendsScreen());
        nav.computer = open(() => new BotSetupScreen());
        nav.local = open(() => new LocalSetupScreen());
        nav.shop = open(() => new ShopScreen());
        nav.coins = open(() => new CoinsScreen());
        nav.events = open(() => new EventsScreen());
        nav.leaderboard = open(() => new LeaderboardScreen());
        nav.profile = open(() => new ProfileScreen());
        nav.settings = open(() => new SettingsScreen());
        nav.howToPlay = open(() => new HowToPlayScreen());
        nav.howToPlayPopup = openHowToPlay;
        nav.settingsPopup = openSettings;
        nav.dailyReward = openDailyReward;
        nav.joinRoom = (r, code) => {
            // Coming back to this page must not join the room a second time.
            let first = true;
            r.show(() => {
                const screen = new JoinRoomScreen(first ? code : '');
                first = false;
                return screen;
            }, true);
        };
    }

    /**
     * Enters online matches from whichever screen is open, so a player who
     * restarted the game lands back at the table they were playing at.
     */
    private readonly onServerMessage = (m: ServerMessage): void => {
        const { router } = this;
        const playing = router.current instanceof GameScreen && router.current.isOnline;
        FriendBook.handle(m, router);
        if (m.t === 'matchStart') {
            Profile.setActiveMatch(m.matchId);
            Profile.setCoins(m.coins);
            if (router.current instanceof GameScreen) return;
            const setup = MatchSetup.fromServer(m);
            if (m.resumed) {
                router.show(() => new GameScreen(setup));
                return;
            }
            if (setup.mode === MatchMode.Online) Sound.play('coins');
            router.show(() => new VersusScreen(setup));
        } else if (m.t === 'gameOver') Profile.setActiveMatch('');
        else if (m.t === 'error' && m.code === 'bad_token') {
            OnlineClient.disconnect();
            router.closeAllPopups();
            router.info('Session expired', 'Please reopen the game', 'OK', () => WebBridge.requestClose(), 'profile');
        } else if (m.t === 'welcome' && !m.inMatch && Profile.data.activeMatch) {
            Profile.setActiveMatch('');
            if (router.current instanceof LobbyScreen) router.closeAllPopups();
            if (playing || router.current instanceof VersusScreen) router.showHome();
            router.toast('Your match ended while you were away.');
        }
    };

    /** The whole stage always fits, sitting on the canvas's bottom edge. */
    private readonly fitStage = (): void => {
        const size = view.getVisibleSize();
        const scale = Math.min(size.width / STAGE_W, size.height / STAGE_H);
        this.stage.scale = scale;
        this.stage.node.setPosition(0, -size.height / 2 + (STAGE_H * scale) / 2, 0);
    };

    update(dt: number): void {
        const step = Math.min(dt, 0.25) * this.speed;
        Tween.tick(step);
        OnlineClient.tick();
        if (this.router) this.router.tick(step);
    }
}
