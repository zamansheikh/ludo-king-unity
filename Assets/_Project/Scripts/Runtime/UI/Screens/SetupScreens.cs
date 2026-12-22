using System.Collections.Generic;
using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Core;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    internal static class BotRoster
    {
        public static readonly string[] Names = { "Rani", "Arjun", "Meera", "Kabir", "Zara", "Ishaan", "Leela", "Rohan", "Anaya", "Vikram" };
    }

    /// <summary>Play Online (Figma 2.1): pick Classic, Quick or Team.</summary>
    public sealed class PlayOnlineScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Play Online");
            Mode(GameVariant.Classic, FrameStyle.GameBlue, "dice", "Classic Ludo", "2-4 Players", 468);
            Mode(GameVariant.Quick, FrameStyle.GameGreen, "lightning", "Quick Ludo", "Faster Game", 764);
            Mode(GameVariant.Team, FrameStyle.GamePurple, "team", "Team Ludo", "2 vs 2", 1060);
        }

        private void Mode(GameVariant variant, FrameStyle style, string icon, string title, string sub, float y)
        {
            var card = Ui.Node(Root, "Mode_" + variant).Place(96, y, 888, 252);
            var face = Ui.Frame(card, style, 40f, "Face").Stretch();
            face.Tappable(() => Router.Show(() => new OnlineSetupScreen(variant), true));
            Ui.Image(card, Sprites.Icon(icon), null, "Icon").Place(24, 20, 212, 212);
            Ui.Label(card, title, 64, Theme.Ivory, true, TextAnchor.MiddleLeft, "Title").Place(266, 46, 500, 86);
            Ui.Label(card, sub, 38, Theme.Ivory, false, TextAnchor.MiddleLeft, "Subtitle").Place(268, 136, 500, 60);
            Ui.Label(card, "\u203A", 92, Theme.Ivory, true, TextAnchor.MiddleCenter, "Chevron").Place(764, 44, 100, 150);
        }
    }

    /// <summary>Online Setup (Figma 2.2): seats, entry fee and the prize.</summary>
    public sealed class OnlineSetupScreen : UiScreen
    {
        internal static readonly int[] Fees = { 0, 100, 500, 2000, 10000 };

        private readonly GameVariant _variant;
        // Remembered while the game runs, so coming back shows the last choice.
        private static int _players = 4;
        private static int _fee = 2000;
        private Text _prize;

        public OnlineSetupScreen() : this(GameVariant.Classic) { }

        public OnlineSetupScreen(GameVariant variant) => _variant = variant;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Online Setup");
            Widgets.Section(Root, "Players", 100, 454);
            if (_variant == GameVariant.Team)
            {
                Ui.GameButton(Root, "2 vs 2", FrameStyle.GameGreen, null, 36, false).Place(100, 536, 880, 118);
            }
            else
            {
                Widgets.Choice(Root, "Players", new[] { "2 Players", "3 Players", "4 Players" }, _players - 2, i =>
                {
                    _players = i + 2;
                    RefreshPrize();
                }, 100, 536, 880, 118);
            }
            Widgets.Section(Root, "Entry fee", 100, 704);
            var labels = new string[Fees.Length];
            for (var i = 0; i < Fees.Length; i++) labels[i] = Fees[i] == 0 ? "Free" : Fees[i].ToString("N0");
            Widgets.Choice(Root, "Fee", labels, System.Array.IndexOf(Fees, _fee), i =>
            {
                _fee = Fees[i];
                RefreshPrize();
            }, 100, 788, 880, 118, 16f, 32);

            var prize = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Prize").Place(100, 968, 880, 154);
            Ui.Image(prize.transform, Sprites.Icon("coin"), null, "Icon").Place(184, 15, 124, 124);
            _prize = Ui.Label(prize.transform, "", 64, Theme.GoldLight, true, TextAnchor.MiddleLeft, "Amount").Place(326, 0, 450, 154);
            _prize.horizontalOverflow = HorizontalWrapMode.Overflow;
            RefreshPrize();

            Ui.GameButton(Root, "Find Match", FrameStyle.GameGreen, Play, 56).Place(100, 1180, 880, 142);
        }

        internal static float FirstPrize(GameVariant variant, int players) =>
            variant == GameVariant.Team ? 1.8f : players == 2 ? 1.8f : players == 3 ? 2.0f : 2.6f;

        private void RefreshPrize()
        {
            _prize.text = _fee == 0 ? "Just for fun" : "Win: " + Mathf.RoundToInt(_fee * FirstPrize(_variant, _players)).ToString("N0");
        }

        private void Play()
        {
            if (Profile.Data.coins < _fee)
            {
                NotEnoughCoins(Router, _fee);
                return;
            }
            var variant = _variant;
            var players = _variant == GameVariant.Team ? 4 : _players;
            var fee = _fee;
            Router.Show(() => new MatchmakingScreen(variant, players, fee), true);
        }

        /// <summary>Figma 13.3: coin icon, the amount needed, Get Coins / Cancel.</summary>
        internal static void NotEnoughCoins(ScreenRouter router, int fee) =>
            router.Confirm("Not enough coins", $"You need {fee:N0} coins", "Get Coins", "Cancel",
                () => router.Show(() => new CoinsScreen(), true), null, false, "coin");
    }

    /// <summary>Finding Players (Figma 3.4). Bots fill empty seats after a short wait.</summary>
    public sealed class MatchmakingScreen : UiScreen
    {
        private readonly GameVariant _variant;
        private readonly int _players;
        private readonly int _fee;
        private Text _status;
        private Text _elapsed;
        private RectTransform _spinner;
        private float _t;
        private bool _found;
        private bool _searching;
        private int _waiting = 1;
        private readonly List<CanvasGroup> _seats = new List<CanvasGroup>();
        private readonly List<Image> _faces = new List<Image>();

        public MatchmakingScreen(GameVariant variant, int players, int fee)
        {
            _variant = variant;
            _players = variant == GameVariant.Team ? 4 : players;
            _fee = fee;
        }

        public override void Build()
        {
            Widgets.Header(Root, Router, "Finding Players", Cancel);
            Ui.Frame(Root, FrameStyle.GameTeal, 160f, "Orbit").Place(380, 458, 320, 320);
            _spinner = Ui.Image(Root, Sprites.Icon("dice"), null, "Dice").Place(418, 496, 244, 244).rectTransform;
            _status = Ui.Label(Root, "Connecting...", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Status").Place(90, 800, 900, 72);

            var colors = GameConfig.ForPlayers(_players, _variant).Seats;
            var left = 540f - (colors.Length * 212f - 52f) / 2f;
            for (var i = 0; i < colors.Length; i++)
            {
                var sprite = i == 0 ? Sprites.Avatar(Profile.Data.avatar) : Sprites.Avatar(1 + i * 7 % 24);
                var ring = Ui.SeatAvatar(Root, colors[i], sprite, "Seat_" + i).Place(left + i * 212f, 898, 160, 160);
                var group = ring.gameObject.GetOrAdd<CanvasGroup>();
                group.alpha = i == 0 ? 1f : 0.25f;
                _seats.Add(group);
                _faces.Add(ring.Find("Picture/Mask/Picture").GetComponent<Image>());
            }
            _elapsed = Ui.Label(Root, "0:00", 54, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Timer").Place(90, 1078, 900, 84);
            Ui.GameButton(Root, "Cancel", FrameStyle.GameRed, Cancel, 44).Place(100, 1204, 880, 116);
            UpdateStatus();
        }

        private void UpdateStatus()
        {
            _status.text = $"Searching for players... ({_waiting}/{_players})";
            for (var i = 0; i < _seats.Count; i++) _seats[i].alpha = i < _waiting ? 1f : 0.25f;
        }

        public override void OnShow()
        {
            var client = OnlineClient.Instance;
            client.MessageReceived += OnMessage;
            client.ConnectionChanged += OnConnection;
            client.EnsureConnected(Search);
        }

        public override void OnHide()
        {
            var client = OnlineClient.Instance;
            client.MessageReceived -= OnMessage;
            client.ConnectionChanged -= OnConnection;
            // Leaving this page always ends the search, so no match starts behind another page.
            if (_found) return;
            client.ClearPending();
            if (client.IsReady) client.CancelQueue();
        }

        private void Search()
        {
            if (Router.Current != this) return;
            _searching = true;
            UpdateStatus();
            OnlineClient.Instance.Queue(_variant, _players, _fee);
        }

        /// <summary>The server forgets our search when the connection drops: ask again.</summary>
        private void OnConnection(bool connected)
        {
            if (connected && _searching) Search();
        }

        public override bool OnBack()
        {
            Cancel();
            return true;
        }

        private void Cancel()
        {
            if (_found) return;
            Router.Back();
        }

        private void OnMessage(ServerMessage m)
        {
            switch (m.t)
            {
                case "queued":
                    _waiting = Mathf.Clamp(m.waiting, 1, _players);
                    UpdateStatus();
                    break;
                case "matchStart":
                    _found = true;
                    break;
                case "error" when m.code != "bad_token":
                    if (m.code == "no_coins") OnlineSetupScreen.NotEnoughCoins(Router, _fee);
                    else Router.Info("Match cancelled", m.message, "Back to Lobby", () => Router.ShowHome(), "coin");
                    break;
            }
        }

        public override void Tick(float dt)
        {
            _t += dt;
            _spinner.localEulerAngles = new Vector3(0, 0, -_t * 160f);
            _elapsed.text = $"{(int)_t / 60}:{(int)_t % 60:00}";
            // Empty seats flick through faces while we wait.
            for (var i = _waiting; i < _faces.Count; i++)
                if (!_found && _faces[i] != null) _faces[i].sprite = Sprites.Avatar(1 + ((int)(_t * 6f) + i * 7) % 24);
            if (!_found && _t > 12f && !OnlineClient.Instance.IsReady)
            {
                _found = true;
                OnlineClient.Instance.ClearPending();
                Router.Info("Connection lost", null, "Retry", () =>
                {
                    _found = false;
                    _t = 0f;
                    OnlineClient.Instance.EnsureConnected(Search);
                }, "wifi_off");
            }
        }
    }

    /// <summary>Versus (Figma 3.6): everyone at the table, then a 3-2-1 into the game.</summary>
    public sealed class VsScreen : UiScreen
    {
        private readonly MatchSetup _setup;
        private float _t;
        private Text _count;

        public VsScreen(MatchSetup setup) => _setup = setup;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Versus", () => { });
            Root.Find("Back").gameObject.SetActive(false);
            var n = _setup.Seats.Count;
            Vector2[] spots = n switch
            {
                2 => new[] { new Vector2(135, 600), new Vector2(581, 600) },
                3 => new[] { new Vector2(135, 434), new Vector2(581, 434), new Vector2(358, 834) },
                _ => new[] { new Vector2(135, 434), new Vector2(581, 434), new Vector2(135, 834), new Vector2(581, 834) },
            };
            for (var i = 0; i < n; i++)
            {
                var seat = _setup.Seats[i];
                var card = Ui.Frame(Root, Ui.SeatStyle(seat.Color), 26f, "Seat_" + i, 3.5f).Place(spots[i].x, spots[i].y, 364, 247);
                var t = card.transform;
                var bot = seat.Kind == SeatKind.Bot || seat.IsServerBot;
                var sprite = seat.Kind == SeatKind.Bot
                    ? Sprites.Get("Art/Avatars/bot_" + seat.BotLevel.ToString().ToLowerInvariant())
                    : Sprites.Avatar(seat.Avatar);
                Ui.SeatAvatar(t, seat.Color, sprite).Place(111, 16, 141, 141);
                Ui.Image(t, Sprites.Icon(bot ? "robot" : "dice"), null, "Badge").Place(275, 14, 73, 73);
                if (i == 0) Ui.Image(t, Sprites.Icon("crown"), null, "Crown").Place(16, 14, 78, 78);
                var label = seat.Level > 0 ? $"{seat.Name}  \u2022  Lv {seat.Level}" : bot ? $"{seat.Name}  \u2022  Bot" : seat.Name;
                var ink = seat.Color == PlayerColor.Yellow ? Theme.Hex("093639") : Theme.Ivory;
                var name = Ui.Label(t, label, 32, ink, false, TextAnchor.MiddleCenter, "Name").Place(0, 165, 364, 66);
                name.resizeTextForBestFit = true;
                name.resizeTextMaxSize = 32;
                var from = (spots[i] + new Vector2(182, 123) - new Vector2(540, 720)) * 0.8f;
                var rt = card.rectTransform;
                rt.anchoredPosition += from;
                Tween.Move(rt, rt.anchoredPosition - from, 0.5f, Ease.OutBack);
            }
            var vs = Ui.Frame(Root, FrameStyle.GameRed, 23f, "VS", 3f).Place(455, 691, 170, 133);
            Ui.Label(vs.transform, "VS", 70, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Text").Stretch();
            Tween.Scale(vs.transform, Vector3.one * 3f, Vector3.one, 0.45f, Ease.OutBounce);
            var prize = Ui.Label(Root, "Prize: " + _setup.Prize.ToString("N0"), 54, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Prize").Place(90, 1088, 900, 90);
            prize.gameObject.SetActive(_setup.Prize > 0);
            _count = Ui.Label(Root, "3", 80, Theme.Ivory, true, TextAnchor.MiddleCenter, "Countdown").Place(90, 1186, 900, 128);
        }

        public override void OnShow() => AudioManager.Play(Sfx.YourTurn);

        public override bool OnBack() => true;

        public override void Tick(float dt)
        {
            var before = Mathf.CeilToInt(2.4f - _t * 1.25f);
            _t += dt;
            var left = Mathf.CeilToInt(2.4f - _t * 1.25f);
            if (left != before && left >= 1)
            {
                _count.text = left.ToString();
                Tween.Pop(_count.transform, 0.25f);
            }
            if (_t >= 2.2f && Router.Current == this)
            {
                var setup = _setup;
                Router.Show(() => new GameScreen(setup));
            }
        }
    }

    /// <summary>The four seat colours shown as round emblems (Sun, Leaf, Star, Moon).</summary>
    internal static class SeatArt
    {
        public static readonly PlayerColor[] Order = { PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow, PlayerColor.Blue };

        public static Image Emblem(Transform parent, PlayerColor color, float x, float y, float size, string name = "Emblem")
        {
            // The exported art carries its drop shadow, so it is a little larger than the circle.
            var pad = size * 7f / 148f;
            var img = Ui.Image(parent, Sprites.Get("Art/UI/Controls/seat_" + color.ToString().ToLowerInvariant()), null, name);
            img.Place(x - pad, y - pad * 0.4f, size + pad * 2f, size + pad * 2f);
            return img;
        }

        /// <summary>Seats for a game of <paramref name="count"/> players with <paramref name="mine"/> among them.</summary>
        public static PlayerColor[] Seats(int count, PlayerColor mine)
        {
            var baseSeats = GameConfig.ForPlayers(count).Seats;
            if (System.Array.IndexOf(baseSeats, mine) >= 0) return baseSeats;
            // Rotate the whole table so the chosen colour takes Red's place.
            var shift = ((int)mine - (int)PlayerColor.Red + 4) % 4;
            var rotated = new PlayerColor[baseSeats.Length];
            for (var i = 0; i < baseSeats.Length; i++) rotated[i] = (PlayerColor)(((int)baseSeats[i] + shift) % 4);
            return rotated;
        }
    }

    /// <summary>Vs Computer (Figma 2.3): bots, difficulty and your colour.</summary>
    public sealed class BotSetupScreen : UiScreen
    {
        // Remembered while the game runs, so coming back shows the last choice.
        private static int _bots = 2;
        private static BotLevel _level = BotLevel.Medium;
        private static PlayerColor _color = PlayerColor.Red;
        private RectTransform _check;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Vs Computer");
            Widgets.Section(Root, "Number of bots", 100, 434);
            Widgets.Choice(Root, "Bots", new[] { "1", "2", "3" }, _bots - 1, i => _bots = i + 1, 100, 504, 880, 118);
            Widgets.Section(Root, "Difficulty", 100, 644);
            Widgets.Choice(Root, "Difficulty", new[] { "Easy", "Medium", "Hard" }, (int)_level, i => _level = (BotLevel)i, 100, 724, 880, 118);
            // Stars under each difficulty: 1, 2 and 3.
            for (var d = 0; d < 3; d++)
            {
                var cx = 100 + d * 298.5f + 141.5f;
                var count = d + 1;
                for (var k = 0; k < count; k++)
                    Ui.Image(Root, Sprites.Get("Art/UI/Controls/star_gold"), null, $"Star_{d}_{k}")
                        .Place(cx - count * 18f + k * 36f, 826, 36, 36);
            }

            Widgets.Section(Root, "Choose your colour", 100, 894);
            for (var c = 0; c < 4; c++)
            {
                var color = SeatArt.Order[c];
                var x = 128 + c * 224f;
                var em = SeatArt.Emblem(Root, color, x, 980, 148, "Colour_" + color);
                em.Tappable(() =>
                {
                    _color = color;
                    PlaceCheck();
                });
            }
            _check = Ui.Image(Root, Sprites.Icon("check"), null, "Chosen").rectTransform;
            PlaceCheck();

            Ui.GameButton(Root, "Start Game", FrameStyle.GameGreen, Play, 56).Place(100, 1180, 880, 142);
        }

        private void PlaceCheck()
        {
            var c = System.Array.IndexOf(SeatArt.Order, _color);
            _check.Place(220 + c * 224f, 1068, 66, 66);
            _check.SetAsLastSibling();
        }

        private void Play()
        {
            var seats = SeatArt.Seats(_bots + 1, _color);
            var setup = new MatchSetup { Mode = MatchMode.VsComputer, Variant = GameVariant.Classic, ViewColor = _color };
            var b = 0;
            foreach (var color in seats)
            {
                if (color == _color)
                {
                    setup.Seats.Add(new SeatSetup { Color = color, Kind = SeatKind.LocalHuman, Name = Profile.Data.name, Avatar = Profile.Data.avatar, Frame = Profile.Data.frame, Level = Profile.Level });
                }
                else
                {
                    setup.Seats.Add(new SeatSetup
                    {
                        Color = color, Kind = SeatKind.Bot, BotLevel = _level, Name = "Bot " + ++b,
                        Frame = new[] { "frame_ruby", "frame_emerald", "frame_sapphire" }[b % 3],
                    });
                }
            }
            Router.Show(() => new VsScreen(setup));
        }
    }

    /// <summary>Local Multiplayer (Figma 2.4): up to four seats, each human or bot, on one device.</summary>
    public sealed class LocalSetupScreen : UiScreen
    {
        private sealed class Seat
        {
            public string Name;
            public bool Bot;
        }

        private static readonly string[] DefaultNames = { "", "Mira", "Leo", "Noor" };
        // Remembered while the game runs, so a second game keeps the same names.
        private static readonly List<Seat> _seats = new List<Seat>();
        private RectTransform _list;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Local Multiplayer");
            if (_seats.Count == 0)
            {
                _seats.Add(new Seat { Name = Profile.Data.name });
                _seats.Add(new Seat { Name = DefaultNames[1] });
            }
            _list = Ui.Node(Root, "Seats").Place(0, 0, 1080, 1440);
            Rebuild();
            Ui.GameButton(Root, "Start Game", FrameStyle.GameGreen, Play, 56).Place(100, 1180, 880, 142);
        }

        private void Rebuild()
        {
            Ui.Clear(_list);
            var colors = GameConfig.ForPlayers(_seats.Count).Seats;
            for (var i = 0; i < _seats.Count; i++)
            {
                var seat = _seats[i];
                var index = i;
                var y = 468 + i * 180f;
                var row = Ui.Frame(_list, FrameStyle.GameTeal, 30f, "Seat_" + (i + 1)).Place(100, y, 880, 154);
                var t = row.transform;
                SeatArt.Emblem(t, colors[i], 20, 20, 114);
                var input = Ui.Input(t, seat.Name, 42, v => seat.Name = string.IsNullOrWhiteSpace(v) ? seat.Name : v.Trim(), "Name");
                input.Place(158, 0, 218, 154);
                Ui.Image(t, Sprites.Icon("edit"), null, "Edit").Place(380, 29, 96, 96).Tappable(() => input.GetComponent<InputField>().ActivateInputField());
                Ui.GameButton(t, "Human", seat.Bot ? FrameStyle.GameMenu : FrameStyle.GameGreen, () => { seat.Bot = false; Rebuild(); }, 34, false)
                    .Place(498, 24, 206, 106);
                Ui.GameButton(t, "Bot", seat.Bot ? FrameStyle.GameGreen : FrameStyle.GameMenu, () =>
                {
                    if (index == 0)
                    {
                        Router.Toast("Player 1 plays on this device", 2f);
                        return;
                    }
                    seat.Bot = true;
                    Rebuild();
                }, 34, false).Place(714, 24, 142, 106);
            }
            if (_seats.Count < 4)
            {
                Ui.GameButton(_list, "+  Add player", FrameStyle.GameWhite, () =>
                {
                    _seats.Add(new Seat { Name = DefaultNames[_seats.Count] });
                    Rebuild();
                }).Place(100, 468 + _seats.Count * 180f + (_seats.Count == 3 ? -18f : 0f), 880, 110);
            }
            if (_seats.Count > 2)
            {
                // A small cross on the last row removes that seat.
                var last = _seats.Count - 1;
                Ui.GameButton(_list, "\u00D7", FrameStyle.GameRed, () =>
                {
                    _seats.RemoveAt(_seats.Count - 1);
                    Rebuild();
                }, 40).Place(944, 468 + last * 180f - 14, 56, 56);
            }
        }

        private void Play()
        {
            var seats = GameConfig.ForPlayers(_seats.Count).Seats;
            var setup = new MatchSetup { Mode = MatchMode.Local, Variant = GameVariant.Classic, ViewColor = PlayerColor.Red };
            var names = BotRoster.Names.OrderBy(_ => Random.value).ToArray();
            for (var i = 0; i < seats.Length; i++)
            {
                var color = seats[i];
                var s = _seats[i];
                if (s.Bot)
                    setup.Seats.Add(new SeatSetup { Color = color, Kind = SeatKind.Bot, BotLevel = BotLevel.Medium, Name = s.Name ?? names[i], Frame = "frame_ruby" });
                else
                    setup.Seats.Add(new SeatSetup
                    {
                        Color = color, Kind = SeatKind.LocalHuman, Name = s.Name,
                        Avatar = i == 0 ? Profile.Data.avatar : 1 + (i * 5) % 24, Frame = "frame_gold",
                    });
            }
            Router.Show(() => new GameScreen(setup));
        }
    }
}
