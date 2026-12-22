using System.Collections;
using System.Collections.Generic;
using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Core;
using RoyalLudo.Game;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>
    /// The match. Local and vs-computer games are driven here with the rules
    /// engine; online games replay the server's rolls and moves through the
    /// same engine so both sides always agree.
    /// </summary>
    public sealed class GameScreen : UiScreen
    {
        private static readonly string[] EmoteIds =
            { "laugh", "angry", "cry", "cool", "love", "wow", "thumbs_up", "clap", "sleepy", "fire", "crown", "gg" };
        private static readonly string[] Phrases =
            { "Good luck!", "Nice move!", "Hurry up!", "Oops!", "Well played", "Thanks!", "Revenge time!", "GG" };
        private const string PhrasePrefix = "say:";

        private readonly MatchSetup _setup;
        private readonly System.Random _rng = new System.Random();
        private readonly Dictionary<PlayerColor, PlayerPlate> _plates = new Dictionary<PlayerColor, PlayerPlate>();
        private readonly Queue<ServerMessage> _inbox = new Queue<ServerMessage>();
        private readonly List<Coroutine> _routines = new List<Coroutine>();

        private LudoGame _game;
        private BoardView _board;
        private RectTransform _fxLayer;
        private RectTransform _overlay;
        private DiceView _mainDice;
        private RectTransform _pointer;
        private int _leftCount;
        private Image _rollDim;
        private Image _soundIcon;
        private static bool _musicWasOn = true;
        private Text _teamProgress;
        private RectTransform _teamFill;
        private PlayerColor? _lastHuman;
        private readonly HashSet<PlayerColor> _muted = new HashSet<PlayerColor>();

        private bool _alive;
        private bool _awaitRoll;
        private bool _awaitMove;
        private PlayerColor _inputColor;
        private int _chosenPawn = -1;
        private bool _moveSent;
        private bool _botHasMySeat;
        private RectTransform _seatTaken;
        private float _turnEndsAt = -1f;
        private PlayerColor _timerColor;
        private int _lastTickSecond = -1;
        private int _captures;
        private int _sixes;

        public GameScreen(MatchSetup setup) => _setup = setup;

        public bool IsOnline => _setup.IsOnline;

        private bool IsLocalHuman(PlayerColor c) => _setup.Seat(c)?.Kind == SeatKind.LocalHuman;

        public override void Build()
        {
            var bg = Ui.Art(Root, Catalog.BackgroundFor(Profile.Data.theme, false), "Background").Stretch();
            bg.preserveAspect = false;
            Ui.Rounded(Root, Theme.Ivory, true, "Handle").Place(480, 24, 120, 12);

            _game = new LudoGame(_setup.ToConfig());
            if (_setup.Start?.state?.steps != null && _setup.Start.state.steps.Length == 16) RestoreFromServer(_setup.Start.state);

            _board = new BoardView(Root, Profile.Data.board, _setup.ViewColor);
            _board.Bind(_game, Profile.Data.pawn);
            _board.PawnTapped += OnPawnTapped;
            _rollDim = Ui.Rect(Root, new Color(0.016f, 0.118f, 0.133f, 0.52f), "RollDim").Place(0, 236, 1080, 990);
            _rollDim.raycastTarget = false;
            _rollDim.gameObject.SetActive(false);

            BuildHud();
            foreach (var seat in _setup.Seats) BuildPlate(seat);
            RefreshPips();

            // The big die between the bottom plates is the one local players roll (Figma dice_5).
            _mainDice = new DiceView(Root, Profile.Data.dice);
            _mainDice.Root.Place(470, 1244, 140, 140);
            _mainDice.Root.gameObject.name = "MainDice";
            _mainDice.Tapped += () => OnDiceTapped(_inputColor);
            _pointer = Ui.Image(Root, Sprites.Get("Art/UI/tap_pointer"), null, "TapPointer").Place(556, 1330, 62, 62).rectTransform;
            _pointer.gameObject.SetActive(false);

            _fxLayer = Ui.Node(Root, "Fx").Stretch();
            _overlay = Ui.Node(Root, "Overlay").Stretch();
        }

        /// <summary>Figma "Gameplay HUD": menu, prize (or team) plate, sound and chat.</summary>
        private void BuildHud()
        {
            var menu = Ui.GameButton(Root, "", FrameStyle.GameMenu, OpenMenu, 46);
            menu.Place(48, 72, 80, 80);
            menu.gameObject.name = "Menu";
            for (var i = 0; i < 3; i++)
            {
                var bar = Ui.Rounded(menu.transform, Theme.Ivory, true, "Bar" + i).Place(20, 23 + i * 14, 40, 8);
                bar.raycastTarget = false;
            }
            if (_setup.Variant == GameVariant.Team)
            {
                var team = _setup.ViewColor == PlayerColor.Red || _setup.ViewColor == PlayerColor.Yellow ? "Team Red-Yellow" : "Team Green-Blue";
                var plate = Ui.Frame(Root, FrameStyle.GameRed, 27f, "TeamPlate").Place(152, 72, 500, 60);
                Ui.Label(plate.transform, team, 32, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
                var bar = Ui.Frame(Root, FrameStyle.GameTeal, 8f, "TeamBar", 2f).Place(266, 134, 268, 15);
                _teamFill = Ui.Frame(bar.transform, FrameStyle.GameGold, 7f, "Fill", 0f).Place(1, 1, 166, 13).rectTransform;
                var count = Ui.Frame(Root, FrameStyle.GameTeal, 13f, "TeamCount", 2f).Place(690, 95, 150, 47);
                _teamProgress = Ui.Label(count.transform, "0 / 8 home", 20, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            }
            else
            {
                var text = _setup.Variant == GameVariant.Quick ? "Quick Ludo · First to 2" : _setup.Prize > 0 ? "Prize: " + _setup.Prize.ToString("N0") : _setup.Mode switch
                {
                    MatchMode.VsComputer => "Vs Computer · " + _setup.Seats.First(s => s.Kind == SeatKind.Bot).BotLevel,
                    MatchMode.Local => "Local Game",
                    MatchMode.Friends => "Friends Room",
                    _ => "Classic Ludo",
                };
                var plate = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Prize").Place(293, 72, 494, 80);
                Ui.Label(plate.transform, text, 40, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch(10f).Shrink(28);
            }
            _soundIcon = Ui.Image(Root, Sprites.Icon(Profile.Data.sound ? "sound_on" : "sound_off"), null, "Sound").Place(858, 72, 80, 80);
            _soundIcon.Tappable(() =>
            {
                // Silences everything; music only comes back if it was on before.
                var on = !Profile.Data.sound;
                if (!on) _musicWasOn = Profile.Data.music;
                Profile.Data.sound = on;
                Profile.Data.music = on && _musicWasOn;
                Profile.Save();
                _soundIcon.sprite = Sprites.Icon(Profile.Data.sound ? "sound_on" : "sound_off");
            });
            var chat = Ui.Image(Root, Sprites.Icon("chat"), null, "Chat").Place(952, 72, 80, 80);
            chat.Tappable(OpenQuickChat);
        }

        private static readonly Vector2[] PlateSpots = { new Vector2(48, 1236), new Vector2(48, 152), new Vector2(612, 152), new Vector2(612, 1236) };

        private void BuildPlate(SeatSetup seat)
        {
            var corner = ((int)seat.Color - (int)_setup.ViewColor + 4) % 4; // 0 BL, 1 TL, 2 TR, 3 BR
            var top = corner == 1 || corner == 2;
            var level = seat.Level > 0 ? "Lv " + seat.Level : "";
            var spot = PlateSpots[corner];
            // Local humans roll the big die, so their plate shows none.
            var plate = new PlayerPlate(Root, seat, "dice_classic", top, spot.x, spot.y, level, seat.Kind != SeatKind.LocalHuman);
            plate.Dice.Tapped += () => OnDiceTapped(seat.Color);
            var ring = plate.AvatarRoot.Find("Ring").GetComponent<RoyalFrame>();
            ring.raycastTarget = true;
            ring.Tappable(() => OpenProfile(seat));
            plate.SetStatus(StatusFor(seat.Color));
            _plates[seat.Color] = plate;
        }

        /// <summary>The die a seat rolls with: the big one for anyone on this device, else their plate's.</summary>
        private DiceView DiceFor(PlayerColor color) => IsLocalHuman(color) ? _mainDice : _plates[color].Dice;

        public override void OnShow()
        {
            _alive = true;
            if (_setup.IsOnline)
            {
                var client = OnlineClient.Instance;
                while (client.Backlog.Count > 0) _inbox.Enqueue(client.Backlog.Dequeue());
                client.InMatchScreen = true;
                client.MessageReceived += OnServerMessage;
                client.ConnectionChanged += OnConnectionChanged;
                _routines.Add(Tween.Play(OnlineLoop()));
            }
            else
            {
                _routines.Add(Tween.Play(LocalLoop()));
            }
        }

        public override void OnHide()
        {
            _alive = false;
            foreach (var r in _routines) Tween.Stop(r);
            _routines.Clear();
            if (OnlineClient.Instance != null)
            {
                OnlineClient.Instance.InMatchScreen = false;
                OnlineClient.Instance.MessageReceived -= OnServerMessage;
                OnlineClient.Instance.ConnectionChanged -= OnConnectionChanged;
            }
        }

        public override bool OnBack()
        {
            OpenMenu();
            return true;
        }

        public override void Tick(float dt)
        {
            foreach (var p in _plates.Values) p.Tick(dt);
            if (_turnEndsAt > 0f && _plates.TryGetValue(_timerColor, out var plate))
            {
                var total = Mathf.Max(1, _setup.TurnSeconds);
                var left = _turnEndsAt - Time.time;
                plate.SetTimer(Mathf.Clamp01(left / total));
                var sec = Mathf.CeilToInt(left);
                if (_timerColor == _setup.ViewColor && sec <= 5 && sec >= 1 && sec != _lastTickSecond)
                {
                    _lastTickSecond = sec;
                    AudioManager.Play(Sfx.Tick);
                }
            }
        }

        // ── Input ──────────────────────────────────────────────────────────
        private void OnDiceTapped(PlayerColor color)
        {
            if (!_awaitRoll || color != _inputColor) return;
            StopAskingForRoll();
            if (_setup.IsOnline) OnlineClient.Instance.Roll();
        }

        /// <summary>Lights up the big die for <paramref name="color"/>: "Tap to roll".</summary>
        private void AskForRoll(PlayerColor color)
        {
            AnnounceTurn(color);
            _inputColor = color;
            _awaitRoll = true;
            _mainDice.SetReady(true);
            _pointer.gameObject.SetActive(true);
            _plates[color].SetStatus("Tap to roll");
        }

        private void StopAskingForRoll()
        {
            if (_awaitRoll) _plates[_inputColor].SetStatus(StatusFor(_inputColor));
            _awaitRoll = false;
            _mainDice.SetReady(false);
            _pointer.gameObject.SetActive(false);
        }

        private void OnPawnTapped(PlayerColor color, int pawn)
        {
            if (!_awaitMove || color != _inputColor) return;
            if (!_game.CurrentMovable().Contains(pawn)) return;
            _awaitMove = false;
            _chosenPawn = pawn;
            _board.ClearMovable();
            ClearCallout("TapPawn");
            if (_setup.IsOnline)
            {
                _moveSent = true;
                OnlineClient.Instance.Move(pawn);
            }
        }

        // ── Local / vs computer ────────────────────────────────────────────
        /// <summary>Dev switch: ?autoplay=1 lets local human seats play themselves (for soak tests).</summary>
        private static readonly bool DevAutoplay = WebBridge.GetParam("autoplay") == "1";

        private static bool PlaysItself(SeatSetup seat) =>
            seat.Kind == SeatKind.Bot || (DevAutoplay && seat.Kind == SeatKind.LocalHuman);

        private IEnumerator LocalLoop()
        {
            yield return new WaitForSeconds(0.5f);
            while (_alive && !_game.IsOver)
            {
                var color = _game.Current;
                var seat = _setup.Seat(color);
                SetActive(color);

                if (_game.Phase == TurnPhase.Roll)
                {
                    if (PlaysItself(seat))
                    {
                        yield return new WaitForSeconds(0.55f);
                    }
                    else
                    {
                        if (NeedsHandOver(color)) yield return PassThePhone(seat);
                        AskForRoll(color);
                        while (_awaitRoll && _alive) yield return null;
                    }
                    yield return DoRoll(_rng.Next(1, 7));
                }
                else if (_game.Phase == TurnPhase.Move)
                {
                    int pawn;
                    var movable = _game.CurrentMovable();
                    if (PlaysItself(seat))
                    {
                        _board.SetMovable(color, movable, false);
                        yield return new WaitForSeconds(0.4f);
                        pawn = BotBrain.ChooseMove(_game, seat.Kind == SeatKind.Bot ? seat.BotLevel : BotLevel.Hard, _rng);
                    }
                    else if (TryAutoPick(movable, out pawn))
                    {
                        _board.SetMovable(color, movable, false);
                        yield return new WaitForSeconds(0.3f);
                    }
                    else
                    {
                        _inputColor = color;
                        _chosenPawn = -1;
                        _awaitMove = true;
                        _board.SetMovable(color, movable, true);
                        _board.ShowDestinations(color, movable, _game.LastRoll);
                        Callout("Tap a pawn to move", FrameStyle.GameTeal, 240, 700, 600, 110, 46, 1.6f, "TapPawn");
                        while (_awaitMove && _alive) yield return null;
                        pawn = _chosenPawn;
                    }
                    if (!_alive) yield break;
                    yield return DoMove(pawn);
                }
            }
            if (_alive) yield return FinishLocal();
        }

        /// <summary>Skip the choice when every option ends up the same.</summary>
        private bool TryAutoPick(List<int> movable, out int pawn)
        {
            pawn = movable.Count > 0 ? movable[0] : -1;
            if (movable.Count == 1) return true;
            var first = _game.GetStep(_game.Current, movable[0]);
            return movable.All(p => _game.GetStep(_game.Current, p) == first);
        }

        private IEnumerator DoRoll(int value)
        {
            var color = _game.Current;
            var dice = DiceFor(color);
            var mine = IsLocalHuman(color);
            if (mine) _rollDim.gameObject.SetActive(true);
            yield return dice.Roll(value);
            _rollDim.gameObject.SetActive(false);
            var outcome = _game.Roll(value);
            if (value == 6 && color == _setup.ViewColor) _sixes++;

            if (outcome.TurnLost)
            {
                AudioManager.Play(Sfx.TurnLost);
                Callout("Turn lost", FrameStyle.GameRed, 316, 648, 459, 171, 58, 1.1f);
                yield return new WaitForSeconds(1.1f);
            }
            else if (outcome.NoMoves)
            {
                _plates[color].SetStatus(value == 6 ? "Roll again!" : "No moves");
                yield return new WaitForSeconds(0.7f);
                _plates[color].SetStatus(StatusFor(color));
            }
            else if (value == 6)
            {
                AudioManager.Play(Sfx.Six);
                if (mine) Callout("Six! Roll again", FrameStyle.GamePurple, 280, 1066, 520, 110, 58, 1.1f);
            }
        }

        private IEnumerator DoMove(int pawn)
        {
            var color = _game.Current;
            _board.ClearMovable();
            var outcome = _game.Move(pawn);
            yield return _board.AnimateMove(color, pawn, outcome.FromStep, outcome.ToStep);
            if (IsLocalHuman(color) && outcome.ToStep > 0 && outcome.ToStep < LudoRules.FinishStep && !outcome.Captures.Any()
                && outcome.ToStep <= LudoRules.LastTrackStep && LudoRules.IsSafeTrackIndex(LudoRules.TrackIndex(color, outcome.ToStep)))
            {
                Callout("Safe!", FrameStyle.GameBlue, 419, 692, 242, 110, 46, 1f);
                _board.Burst(_board.PosFor(color, pawn, outcome.ToStep), "Art/Effects/fx_shield", 110f, 0.9f);
            }
            yield return AfterMove(outcome.Player, outcome.Captures, outcome.ReachedHome, outcome.PlayerFinished, outcome.ExtraTurn && !outcome.GameOver, _game.LastRoll);
        }

        private IEnumerator AfterMove(PlayerColor color, IEnumerable<Capture> captures, bool reachedHome, bool finished, bool extraTurn, int roll)
        {
            var any = false;
            foreach (var c in captures)
            {
                any = true;
                if (color == _setup.ViewColor) _captures++;
                AudioManager.Play(Sfx.Capture);
                AudioManager.Vibrate(60);
                Callout("POW!", FrameStyle.GameRed, 362, 622, 356, 110, 72, 1f);
                if (IsLocalHuman(color)) Callout("+1 capture", FrameStyle.GameTeal, 380, 448, 320, 110, 40, 1.2f, "Capture");
                yield return _board.AnimateCapture(c.Color, c.Pawn);
                BotReact(color, c.Color);
            }
            if (reachedHome)
            {
                AudioManager.Play(Sfx.Home);
                _board.Burst(BoardView.FinishPos(color, 1), "Art/Effects/fx_home_sparkle", 300f, 0.9f);
                if (IsLocalHuman(color)) PawnHomeMoment();
            }
            _board.Relayout(true);
            RefreshPips();
            if (finished)
            {
                Router.Toast($"{_setup.Seat(color).Name} brought every pawn home!", 2.2f, ScreenRouter.ToastKind.Success);
                _plates[color].SetStatus("Finished!");
            }
            if (extraTurn)
            {
                if (IsLocalHuman(color) && (any || reachedHome))
                    Callout("Roll again", FrameStyle.GameGreen, 322, 1080, 436, 110, 46, 1.1f);
                yield return new WaitForSeconds(any ? 0.35f : 0.2f);
            }
            else
            {
                yield return new WaitForSeconds(0.15f);
            }
        }

        private IEnumerator FinishLocal()
        {
            _board.ClearMovable();
            SetActive(null);
            yield return new WaitForSeconds(0.8f);
            var ranking = _game.Ranking.ToList();
            var winner = _setup.Seat(ranking[0]);
            var won = _setup.Mode == MatchMode.VsComputer && winner.Kind == SeatKind.LocalHuman;
            var rewards = new Dictionary<PlayerColor, int>();
            if (_setup.Mode == MatchMode.VsComputer && won)
            {
                var level = _setup.Seats.Where(s => s.Kind == SeatKind.Bot).Select(s => s.BotLevel).DefaultIfEmpty(BotLevel.Medium).Max();
                var coins = level == BotLevel.Hard ? 250 : level == BotLevel.Medium ? 120 : 60;
                rewards[winner.Color] = coins;
                Profile.AddCoins(coins);
            }
            var xp = _setup.Mode == MatchMode.Local ? 0 : Profile.RecordMatch(won, false, _captures, _sixes);
            RecordHistory(ranking, rewards);
            Router.Show(() => new ResultScreen(_setup, ranking, rewards, xp));
        }

        // ── Online ─────────────────────────────────────────────────────────
        private void OnServerMessage(ServerMessage m)
        {
            switch (m.t)
            {
                case "turn": case "rolled": case "moved": case "emote": case "missed": case "seat": case "left": case "gameOver": case "matchStart":
                    _inbox.Enqueue(m);
                    break;
                case "error":
                    Router.Toast(m.message, 2.2f, ScreenRouter.ToastKind.Error);
                    break;
            }
        }

        private void OnConnectionChanged(bool connected)
        {
            if (connected) HideReconnecting();
            else ShowReconnecting();
        }

        private IEnumerator OnlineLoop()
        {
            yield return new WaitForSeconds(0.3f);
            SetActive(_game.Current);
            while (_alive)
            {
                if (_inbox.Count == 0)
                {
                    yield return null;
                    continue;
                }
                if (_inbox.Count(q => q.t == "turn") >= TurnsBehind) CatchUp();
                var m = _inbox.Dequeue();
                switch (m.t)
                {
                    case "turn":
                        HandleTurn(m);
                        break;
                    case "rolled":
                        yield return OnlineRolled(m);
                        break;
                    case "moved":
                        yield return OnlineMoved(m);
                        break;
                    case "emote":
                        ShowEmote((PlayerColor)m.color, m.id);
                        break;
                    case "missed":
                        _plates[(PlayerColor)m.color].SetStatus($"Missed turn {m.missed}/3");
                        if (m.color == (int)_setup.ViewColor)
                            Callout("Time ran out - automatic move", FrameStyle.GameTeal, 114, 700, 852, 110, 42, 1.8f);
                        break;
                    case "seat":
                        var seatColor = (PlayerColor)m.color;
                        SeatChanged(m);
                        if (seatColor != _setup.ViewColor && m.bot)
                            Callout($"{_setup.Seat(seatColor).Name} disconnected - a bot is playing for them", FrameStyle.GameTeal, 58, 686, 964, 110, 36, 2.2f, "BotTakeover", false);
                        break;
                    case "left":
                        PlayerLeft(m);
                        _board.Relayout(true);
                        Router.Toast($"{_setup.Seat((PlayerColor)m.color).Name} left the table", 2.2f, ScreenRouter.ToastKind.Info);
                        break;
                    case "matchStart":
                        if (m.matchId == _setup.Start?.matchId && m.state != null)
                        {
                            RestoreFromServer(m.state);
                            StopAskingForRoll();
                            _awaitMove = _moveSent = false;
                            SetBotHasMySeat(false);
                            _board.ClearMovable();
                            _board.Relayout(false);
                            RefreshPips();
                            HideReconnecting();
                        }
                        break;
                    case "gameOver":
                        yield return FinishOnline(m);
                        yield break;
                }
            }
        }

        private void SeatChanged(ServerMessage m)
        {
            var color = (PlayerColor)m.color;
            _plates[color].SetStatus(m.bot || m.connected ? "" : "Reconnecting...");
            _plates[color].SetTakenOver(m.bot);
            if (color == _setup.ViewColor) SetBotHasMySeat(m.bot);
        }

        private void PlayerLeft(ServerMessage m)
        {
            _game.Forfeit((PlayerColor)m.color);
            _board.SetLeft((PlayerColor)m.color);
            _plates[(PlayerColor)m.color].SetGone("Left");
            _leftCount++;
        }

        /// <summary>This many turns waiting to be shown means the page was asleep or the device is too slow.</summary>
        private const int TurnsBehind = 4;

        /// <summary>
        /// A page in the background gets every message but draws nothing. Coming back, this plays
        /// the missed turns without animation, so the board joins the table at the latest turn.
        /// </summary>
        private void CatchUp()
        {
            for (var turns = _inbox.Count(q => q.t == "turn"); turns > 0;)
            {
                if (_inbox.Peek().t == "turn" && --turns == 0) break; // the latest turn is shown as usual
                var m = _inbox.Dequeue();
                var color = (PlayerColor)m.color;
                switch (m.t)
                {
                    case "rolled" when _game.Current == color && _game.Phase == TurnPhase.Roll:
                        _game.Roll(m.value);
                        DiceFor(color).Show(m.value);
                        if (m.value == 6 && color == _setup.ViewColor) _sixes++;
                        break;
                    case "moved" when _game.Current == color && _game.Phase == TurnPhase.Move && _game.CanMove(color, m.pawn, _game.LastRoll):
                        var captures = _game.Move(m.pawn).Captures.Count;
                        if (color == _setup.ViewColor) _captures += captures;
                        if (_game.HasFinished(color)) _plates[color].SetStatus(StatusFor(color));
                        break;
                    case "rolled": case "moved":
                        Debug.LogWarning($"[Game] Out of sync while catching up: engine {_game.Current}/{_game.Phase}, server {m.t} {color}");
                        break;
                    case "seat":
                        SeatChanged(m);
                        break;
                    case "left":
                        PlayerLeft(m);
                        break;
                    case "matchStart" when m.matchId == _setup.Start?.matchId && m.state != null:
                        RestoreFromServer(m.state);
                        SetBotHasMySeat(false);
                        HideReconnecting();
                        break;
                }
            }
            StopAskingForRoll();
            _awaitMove = _moveSent = false;
            _board.ClearMovable();
            _board.Relayout(false);
            RefreshPips();
        }

        private void RestoreFromServer(StateInfo s)
        {
            _game.Restore(s.steps, (PlayerColor)s.current, (TurnPhase)s.phase, s.lastRoll, s.sixStreak,
                (s.finished ?? new int[0]).Select(f => (PlayerColor)f), (s.left ?? new int[0]).Select(l => (PlayerColor)l));
        }

        private void HandleTurn(ServerMessage m)
        {
            var color = (PlayerColor)m.color;
            SetActive(color);
            _timerColor = color;
            _lastTickSecond = -1;
            _turnEndsAt = Time.time + Mathf.Max(1, m.remaining > 0 ? m.remaining : m.seconds);
            if (color != _setup.ViewColor || _botHasMySeat)
            {
                if (color != _setup.ViewColor && m.phase == (int)TurnPhase.Roll) AnnounceOther(color);
                return;
            }

            if (m.phase == (int)TurnPhase.Roll && _game.Phase == TurnPhase.Roll)
            {
                AskForRoll(color);
            }
            else if (m.phase == (int)TurnPhase.Move && _game.Phase == TurnPhase.Move)
            {
                OfferMove(color);
            }
        }

        private void OfferMove(PlayerColor color)
        {
            var movable = _game.CurrentMovable();
            if (movable.Count == 0 || _moveSent || _botHasMySeat) return;
            _inputColor = color;
            if (TryAutoPick(movable, out var pawn))
            {
                _awaitMove = false;
                _board.SetMovable(color, movable, false);
                _moveSent = true;
                Tween.Delay(0.3f, () => { if (_alive) OnlineClient.Instance.Move(pawn); });
                return;
            }
            _awaitMove = true;
            _board.SetMovable(color, movable, true);
            _board.ShowDestinations(color, movable, _game.LastRoll);
            Callout("Tap a pawn to move", FrameStyle.GameTeal, 240, 700, 600, 110, 46, 1.6f, "TapPawn");
        }

        private IEnumerator OnlineRolled(ServerMessage m)
        {
            var color = (PlayerColor)m.color;
            StopAskingForRoll();
            if (_game.Current != color || _game.Phase != TurnPhase.Roll)
            {
                Debug.LogWarning($"[Game] Out of sync on roll: engine {_game.Current}/{_game.Phase}, server {color}");
                yield break;
            }
            SetActive(color);
            yield return DoRoll(m.value);
            if (color == _setup.ViewColor && _game.Phase == TurnPhase.Move && _game.Current == color) OfferMove(color);
            else if (_game.Phase == TurnPhase.Move) _board.SetMovable(color, _game.CurrentMovable(), false);
        }

        private IEnumerator OnlineMoved(ServerMessage m)
        {
            var color = (PlayerColor)m.color;
            _awaitMove = false;
            _moveSent = false;
            _turnEndsAt = -1f;
            _plates[color].SetTimer(-1f);
            if (_game.Current != color || _game.Phase != TurnPhase.Move || !_game.CanMove(color, m.pawn, _game.LastRoll))
            {
                Debug.LogWarning($"[Game] Out of sync on move: engine {_game.Current}/{_game.Phase}, server {color} pawn {m.pawn}");
                yield break;
            }
            yield return DoMove(m.pawn);
            if (_game.GetStep(color, m.pawn) != m.to)
                Debug.LogWarning($"[Game] Engine disagrees with server: {_game.GetStep(color, m.pawn)} vs {m.to}");
        }

        private IEnumerator FinishOnline(ServerMessage m)
        {
            _board.ClearMovable();
            SetActive(null);
            _turnEndsAt = -1f;
            yield return new WaitForSeconds(0.8f);
            var ranking = (m.ranking ?? new int[0]).Select(c => (PlayerColor)c).ToList();
            var rewards = new Dictionary<PlayerColor, int>();
            if (m.rewards != null) foreach (var r in m.rewards) rewards[(PlayerColor)r.color] = r.coins;
            Profile.SetCoins(m.coins);
            var won = ranking.Count > 0 && (ranking[0] == _setup.ViewColor ||
                      (_setup.Variant == GameVariant.Team && ranking.Count > 1 && ranking[1] == _setup.ViewColor));
            var xp = Profile.RecordMatch(won, true, _captures, _sixes);
            RecordHistory(ranking, rewards);
            var deserted = won && _leftCount >= _setup.Seats.Count - (_setup.Variant == GameVariant.Team ? 2 : 1);
            Router.Show(() => new ResultScreen(_setup, ranking, rewards, xp, deserted));
        }

        /// <summary>Walking out of an online match counts as a lost game, as it does on the server.</summary>
        private void RecordLeaving()
        {
            // Someone who already finished keeps their place; the server pays and counts it.
            if (_game.HasFinished(_setup.ViewColor)) return;
            Profile.RecordMatch(false, true, _captures, _sixes, true);
            Profile.AddHistory(new MatchRecord
            {
                mode = _setup.Variant.ToString(),
                result = "Left",
                opponents = Opponents,
                coins = -_setup.Fee,
            });
        }

        private string Opponents => string.Join(", ", _setup.Seats.Where(s => s.Color != _setup.ViewColor).Select(s => s.Name));

        private void RecordHistory(List<PlayerColor> ranking, Dictionary<PlayerColor, int> rewards)
        {
            if (_setup.Mode == MatchMode.Local || ranking.Count == 0) return;
            var place = ranking.IndexOf(_setup.ViewColor);
            var teamWin = _setup.Variant == GameVariant.Team && place == 1;
            var result = place == 0 || teamWin ? "Won" : ranking.Count > 2 && place > 0 && _setup.Variant != GameVariant.Team
                ? (place == 1 ? "2nd" : place == 2 ? "3rd" : "4th")
                : "Lost";
            rewards.TryGetValue(_setup.ViewColor, out var coins);
            Profile.AddHistory(new MatchRecord
            {
                mode = _setup.Variant.ToString(),
                result = result,
                opponents = Opponents,
                coins = coins - _setup.Fee,
            });
        }

        // ── Presentation helpers ───────────────────────────────────────────
        private void SetActive(PlayerColor? color)
        {
            foreach (var kv in _plates) kv.Value.SetActive(color.HasValue && kv.Key == color.Value);
        }

        private string StatusFor(PlayerColor c)
        {
            return _game.HasFinished(c) ? "Finished!" : "";
        }

        private void RefreshPips()
        {
            var needed = _setup.ToConfig().PawnsToWin;
            foreach (var kv in _plates) kv.Value.SetPawnsHome(_game.PawnsHome(kv.Key), needed);
            if (_teamProgress != null)
            {
                var home = _game.PawnsHome(_setup.ViewColor) + _game.PawnsHome(LudoRules.Partner(_setup.ViewColor));
                _teamProgress.text = $"{home} / 8 home";
                _teamFill.sizeDelta = new Vector2(266f * home / 8f, _teamFill.sizeDelta.y);
            }
        }

        // ── Callouts (Figma "• auto-hides" banners) ────────────────────────
        private void Callout(string text, FrameStyle style, float x, float y, float w, float h, int size, float seconds, string name = "Callout", bool title = true)
        {
            ClearCallout(name);
            var root = Ui.Node(_fxLayer, name).Place(x, y, w, h);
            Ui.Frame(root, style, 30f, "Bg").Stretch();
            var label = Ui.Label(root, text, size, Theme.Ivory, title, TextAnchor.MiddleCenter, "Text").Stretch(12f);
            label.resizeTextForBestFit = true;
            label.resizeTextMinSize = 20;
            label.resizeTextMaxSize = size;
            var group = root.gameObject.GetOrAdd<CanvasGroup>();
            group.blocksRaycasts = false;
            Tween.Pop(root, 0.3f);
            Tween.Delay(seconds, () =>
            {
                if (root == null) return;
                Tween.Fade(group, 0f, 0.25f, Ease.Linear, () => { if (root != null) Object.Destroy(root.gameObject); });
            });
        }

        private void ClearCallout(string name)
        {
            var old = _fxLayer != null ? _fxLayer.Find(name) : null;
            if (old != null) Object.Destroy(old.gameObject);
        }

        private void AnnounceTurn(PlayerColor color)
        {
            AudioManager.Play(Sfx.YourTurn);
            var text = _setup.Mode == MatchMode.Local && _setup.Seats.Count(s => s.Kind == SeatKind.LocalHuman) > 1
                ? $"{_setup.Seat(color).Name}'s turn"
                : "Your turn!";
            Callout(text, FrameStyle.GameRed, 312, 720, 456, 110, 46, 1.1f, "Turn");
        }

        private void AnnounceOther(PlayerColor color) =>
            Callout($"{_setup.Seat(color).Name}'s turn", FrameStyle.GameTeal, 330, 1100, 420, 110, 46, 0.9f, "Turn");

        /// <summary>Figma 6.4: a crown and a row of stars over the board.</summary>
        private void PawnHomeMoment()
        {
            var root = Ui.Node(_fxLayer, "PawnHome").Stretch();
            Ui.Image(root, Sprites.Icon("crown"), null, "Crown").Place(418, 536, 244, 244);
            for (var i = 0; i < 6; i++)
                Ui.Image(root, Sprites.Get("Art/UI/Controls/star_gold"), null, "Star_" + i).Place(364 + i * 62, i % 2 == 0 ? 550 : 490, 46, 46);
            var group = root.gameObject.GetOrAdd<CanvasGroup>();
            group.blocksRaycasts = false;
            Tween.Pop(root, 0.4f);
            Tween.Delay(1.2f, () =>
            {
                if (root == null) return;
                Tween.Fade(group, 0f, 0.3f, Ease.Linear, () => { if (root != null) Object.Destroy(root.gameObject); });
            });
        }

        // ── Pass the phone (Figma 5.7) ─────────────────────────────────────
        private bool NeedsHandOver(PlayerColor color)
        {
            if (_setup.Mode != MatchMode.Local) return false;
            if (_setup.Seats.Count(s => s.Kind == SeatKind.LocalHuman) < 2) return false;
            var changed = _lastHuman.HasValue && _lastHuman.Value != color;
            _lastHuman = color;
            return changed;
        }

        private IEnumerator PassThePhone(SeatSetup seat)
        {
            var layer = Ui.Node(_overlay, "PassThePhone").Stretch();
            var dim = Ui.Rect(layer, new Color(0.008f, 0.086f, 0.098f, 0.62f), "Dim").Place(0, 72, 1080, 1368);
            dim.raycastTarget = true;
            var panel = Ui.Frame(layer, Theme.Hex("093639"), Theme.Hex("093639"), 54f, "Panel").Place(72, 356, 936, 740);
            panel.raycastTarget = true;
            var p = panel.transform;
            Ui.SeatAvatar(p, seat.Color, Sprites.Avatar(seat.Avatar), "Avatar").Place(344, 44, 248, 248);
            Ui.Image(p, Sprites.Get("Art/UI/Controls/seat_" + seat.Color.ToString().ToLowerInvariant()), null, "Emblem").Place(505, 186, 122, 122);
            Ui.Label(p, $"{seat.Name}'s turn", 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(20, 312, 896, 96);
            Ui.Label(p, $"Pass the phone to {seat.Name}", 42, Theme.Ivory, true, TextAnchor.MiddleCenter, "Body").Place(26, 420, 884, 86);
            var ready = false;
            var btn = Ui.Frame(p, Theme.Hex("239F39"), Theme.Hex("239F39"), 38f, "Ready").Place(126, 568, 684, 120);
            Ui.Label(btn.transform, "Ready", 52, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            btn.Tappable(() => ready = true);
            Tween.Pop(panel.transform, 0.35f);
            while (!ready && _alive) yield return null;
            if (layer != null) Object.Destroy(layer.gameObject);
        }

        private void BotReact(PlayerColor attacker, PlayerColor victim)
        {
            if (_setup.Mode != MatchMode.VsComputer || _rng.NextDouble() > 0.45) return;
            if (_setup.Seat(attacker).Kind == SeatKind.Bot) ShowEmote(attacker, _rng.NextDouble() < 0.5 ? "laugh" : "cool");
            else if (_setup.Seat(victim).Kind == SeatKind.Bot) ShowEmote(victim, _rng.NextDouble() < 0.5 ? "angry" : "cry");
        }

        // ── Quick chat (Figma 7.1) and stickers (7.2) ───────────────────────
        private void OpenQuickChat()
        {
            var layer = Router.OpenPopup("QuickChat");
            layer.Find("Scrim").GetComponent<Image>().SetColor(new Color(0.016f, 0.118f, 0.133f, 0.52f));
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Panel").Place(48, 416, 984, 968);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            for (var i = 0; i < EmoteIds.Length; i++)
            {
                var id = EmoteIds[i];
                var cell = Ui.Art(p, "Art/Emotes/emote_" + id, "Emote_" + id).Place(60 + (i % 4) * 228, 22 + (i / 4) * 166, 160, 160);
                cell.Tappable(() =>
                {
                    Router.ClosePopup(layer);
                    Send(id);
                });
            }
            for (var i = 0; i < Phrases.Length; i++)
            {
                var text = Phrases[i];
                Ui.GameButton(p, text, FrameStyle.GameWhite, () =>
                {
                    Router.ClosePopup(layer);
                    Send(PhrasePrefix + text);
                }, 35, false).Place(52 + (i % 2) * 446, 528 + (i / 2) * 106, 434, 96);
            }

            void Send(string id)
            {
                // With one phone, whoever's turn it is does the talking.
                ShowEmote(_setup.Mode == MatchMode.Local && IsLocalHuman(_game.Current) ? _game.Current : _setup.ViewColor, id);
                if (_setup.IsOnline) OnlineClient.Instance.Emote(id);
            }
        }

        private void ShowEmote(PlayerColor color, string id)
        {
            if (!_plates.ContainsKey(color) || _muted.Contains(color) || string.IsNullOrEmpty(id)) return;
            if (!Profile.Data.chat && color != _setup.ViewColor) return;
            var phrase = id.StartsWith(PhrasePrefix) ? id.Substring(PhrasePrefix.Length) : null;
            if (phrase != null && !Phrases.Contains(phrase)) return;
            if (phrase == null && !EmoteIds.Contains(id)) return;
            var corner = ((int)color - (int)_setup.ViewColor + 4) % 4;
            var top = corner == 1 || corner == 2;
            var right = corner == 2 || corner == 3;
            var w = phrase != null ? 380f : 222f;
            var x = right ? 1032f - w - 24f : 72f;
            var y = top ? 250f : 1000f;
            var bubble = Ui.Node(_fxLayer, "Sticker").Place(x, y, w, phrase != null ? 110f : 216f);
            Ui.Frame(bubble, FrameStyle.GameWhite, 30f, "Bg").Stretch();
            if (phrase != null)
                Ui.Label(bubble, phrase, 40, Theme.Hex("093639"), true, TextAnchor.MiddleCenter, "Text").Stretch(10f);
            else
                Ui.Art(bubble, "Art/Emotes/emote_" + id, "Emote").Place(31, 26, 160, 160);
            AudioManager.Play(Sfx.Pop);
            Tween.Pop(bubble, 0.4f);
            var group = bubble.gameObject.GetOrAdd<CanvasGroup>();
            group.blocksRaycasts = false;
            Tween.Delay(2f, () =>
            {
                if (bubble == null) return;
                Tween.Fade(group, 0f, 0.3f, Ease.Linear, () => { if (bubble != null) Object.Destroy(bubble.gameObject); });
            });
        }

        // ── Player profile (Figma 7.3) ─────────────────────────────────────
        private void OpenProfile(SeatSetup seat)
        {
            var layer = Router.OpenPopup("PlayerProfile");
            layer.Find("Scrim").GetComponent<Image>().SetColor(new Color(0.016f, 0.118f, 0.133f, 0.52f));
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Panel").Place(48, 458, 984, 796);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            var you = seat.Kind == SeatKind.LocalHuman && seat.Color == _setup.ViewColor;
            var sprite = seat.Kind == SeatKind.Bot ? Sprites.Get("Art/Avatars/bot_" + seat.BotLevel.ToString().ToLowerInvariant()) : Sprites.Avatar(seat.Avatar);
            var avatar = seat.Kind == SeatKind.Bot || seat.IsServerBot || _setup.Mode == MatchMode.Local
                ? Ui.SeatAvatar(p, seat.Color, sprite)
                : Ui.FramedAvatar(p, sprite, you ? Profile.Data.frame : seat.Frame, 228, 9);
            avatar.Place(378, 48, 228, 228);
            var human = !you && _setup.IsOnline && !seat.IsServerBot;
            var title = seat.Level > 0 ? $"{seat.Name}   •   Lv {seat.Level}" : seat.Kind == SeatKind.Bot ? $"{seat.Name}   •   {seat.BotLevel} bot" : seat.IsServerBot ? $"{seat.Name}   •   Bot" : seat.Name;
            Ui.Label(p, title, 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Name").Place(42, 304, 900, 72);
            var rate = !you ? seat.WinRate : Profile.Data.games > 0 ? Mathf.RoundToInt(100f * Profile.Data.wins / Profile.Data.games) : 0;
            var line = Ui.Label(p, $"Win rate   {rate}%", 36, Theme.GoldLight, false, TextAnchor.MiddleCenter, "WinRate").Place(42, 392, 900, 60);
            line.gameObject.SetActive(you || human);
            var status = FriendBook.StatusOf(seat.Id);
            var known = FriendBook.IsFriend(seat.Id) || status == "sent";
            var addFriend = Ui.GameButton(p, status == "sent" ? "Request sent" : known ? "Friends" : status == "request" ? "Accept friend" : "Add friend",
                known ? FrameStyle.GameDisabled : FrameStyle.GameGreen, () =>
                {
                    if (known) return;
                    Router.ClosePopup(layer);
                    OnlineClient.Instance.AddFriend(seat.Id);
                }, 44);
            addFriend.Place(52, 494, 880, 116);
            addFriend.gameObject.SetActive(human);
            var muted = _muted.Contains(seat.Color);
            var mute = Ui.GameButton(p, muted ? "Unmute" : "Mute", FrameStyle.GameWhite, () =>
            {
                if (!_muted.Remove(seat.Color)) _muted.Add(seat.Color);
                Router.ClosePopup(layer);
            }, 40);
            mute.Place(52, 644, 428, 104);
            var report = Ui.GameButton(p, "Report", FrameStyle.GameRed, () =>
            {
                Router.ClosePopup(layer);
                OnlineClient.Instance.Report(seat.Id);
            }, 40);
            report.Place(504, 644, 428, 104);
            mute.gameObject.SetActive(!you);
            report.gameObject.SetActive(human);
        }

        private RectTransform _reconnecting;

        /// <summary>Figma 7.5: dim the table and show a red banner until we're back.</summary>
        private void ShowReconnecting()
        {
            if (_reconnecting != null) return;
            _reconnecting = Ui.Node(_overlay, "Reconnecting").Stretch();
            var dim = Ui.Rect(_reconnecting, new Color(0.016f, 0.118f, 0.133f, 0.52f), "Dim").Place(0, 60, 1080, 1380);
            dim.raycastTarget = true;
            var banner = Ui.Frame(_reconnecting, FrameStyle.GameRed, 30f, "Banner").Place(200, 76, 680, 110);
            Ui.Label(banner.transform, "Reconnecting...", 46, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            Tween.Pop(banner.transform);
        }

        /// <summary>After three missed turns a bot plays for us; offer the seat back.</summary>
        private void SetBotHasMySeat(bool taken)
        {
            if (_botHasMySeat == taken) return;
            _botHasMySeat = taken;
            if (!taken)
            {
                if (_seatTaken != null) Object.Destroy(_seatTaken.gameObject);
                _seatTaken = null;
                _plates[_setup.ViewColor].SetStatus(StatusFor(_setup.ViewColor));
                return;
            }
            StopAskingForRoll();
            _awaitMove = false;
            _board.ClearMovable();
            _seatTaken = Ui.Node(_overlay, "SeatTaken").Place(108, 560, 864, 320);
            var panel = Ui.Frame(_seatTaken, FrameStyle.GameTeal, 30f, "Panel").Stretch();
            panel.raycastTarget = true;
            Ui.Label(panel.transform, "A bot is playing for you", 50, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Text").Place(32, 36, 800, 90);
            Ui.GameButton(panel.transform, "I'm back", FrameStyle.GameGreen, () => OnlineClient.Instance.TakeSeatBack(), 48).Place(152, 158, 560, 120);
            Tween.Pop(_seatTaken);
        }

        private void HideReconnecting()
        {
            if (_reconnecting == null) return;
            Object.Destroy(_reconnecting.gameObject);
            _reconnecting = null;
        }

        /// <summary>Pause menu (Figma 13.2).</summary>
        private void OpenMenu()
        {
            var layer = Router.OpenPopup("Menu");
            layer.Find("Scrim").GetComponent<Image>().SetColor(new Color(0.016f, 0.118f, 0.133f, 0.52f));
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Panel").Place(48, 406, 984, 806);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            Ui.Label(p, "Paused", 58, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(42, 44, 900, 100);
            Ui.GameButton(p, "Resume", FrameStyle.GameGreen, () => Router.ClosePopup(layer), 44).Place(52, 176, 880, 116);
            Ui.GameButton(p, "How to Play", FrameStyle.GameWhite, () => HowToPlayScreen.OpenPopup(Router), 44).Place(52, 324, 880, 116);
            Ui.GameButton(p, "Settings", FrameStyle.GameWhite, () => SettingsScreen.OpenPopup(Router), 44).Place(52, 472, 880, 116);
            Ui.GameButton(p, "Quit", FrameStyle.GameRed, () =>
            {
                Router.ClosePopup(layer);
                ConfirmLeave();
            }, 44).Place(52, 620, 880, 116);
        }

        private void ConfirmLeave()
        {
            var body = _setup.IsOnline
                ? (_setup.Fee > 0 ? "You will lose your entry fee." : "Leaving ends the game for you.")
                : "Your progress in this game will be lost.";
            Router.Confirm("Leave game?", body, "Leave", "Stay", () =>
            {
                if (_setup.IsOnline)
                {
                    OnlineClient.Instance.LeaveMatch();
                    RecordLeaving();
                }
                Router.ShowHome();
            }, null, true, "wifi_off");
        }
    }
}
