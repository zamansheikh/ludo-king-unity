using System.Collections.Generic;
using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Core;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>
    /// Match result (Figma 8.1 You Won, 8.2 Final Standings, 8.3 You Lost, 8.6 Opponents left).
    /// Two-seat games get the big win/lose card; bigger tables get the podium.
    /// </summary>
    public sealed class ResultScreen : UiScreen
    {
        private readonly MatchSetup _setup;
        private readonly List<PlayerColor> _ranking;
        private readonly Dictionary<PlayerColor, int> _rewards;
        private readonly int _xp;
        private readonly bool _deserted;

        public ResultScreen(MatchSetup setup, List<PlayerColor> ranking, Dictionary<PlayerColor, int> rewards, int xp, bool deserted = false)
        {
            _setup = setup;
            _ranking = ranking;
            _rewards = rewards;
            _xp = xp;
            _deserted = deserted;
        }

        private bool LocalWon
        {
            get
            {
                if (_ranking.Count == 0 || _setup.Mode == MatchMode.Local) return false;
                if (_ranking[0] == _setup.ViewColor) return true;
                return _setup.Variant == GameVariant.Team && _ranking.Count > 1 && _ranking[1] == _setup.ViewColor;
            }
        }

        private bool Podium => _setup.Mode == MatchMode.Local || _ranking.Count > 2 && _setup.Variant != GameVariant.Team;

        private int MyCoins => _rewards.TryGetValue(_setup.ViewColor, out var c) ? c : 0;

        public override void Build()
        {
            var won = LocalWon;
            var title = Podium ? "Final Standings" : won ? "You Won!" : "You Lost";
            Widgets.Header(Root, Router, title, Home);
            if (Podium) BuildPodium();
            else if (won) BuildWin();
            else BuildLoss();
        }

        // ── 8.1 / 8.6 ─────────────────────────────────────────────────────
        private void BuildWin()
        {
            Confetti(Root);
            Ui.Image(Root, Sprites.Icon("trophy"), null, "Trophy").Place(372, 504, 336, 336);
            Ui.Image(Root, Sprites.Icon("crown"), null, "Crown").Place(469, 440, 142, 142);
            Tween.Pop(Root.Find("Trophy"), 0.5f);
            var y = 858f;
            if (_deserted)
            {
                Ui.Label(Root, "Your opponents left the game", 40, Theme.Ivory, true, TextAnchor.MiddleCenter, "Deserted").Place(80, 836, 920, 68);
                y = 902f;
            }
            var coins = MyCoins;
            Ui.Label(Root, coins > 0 ? "+" + coins.ToString("N0") : "Well played!", 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Coins").Place(90, y, 900, 96);
            Ui.Label(Root, $"+{_xp} EXP", 42, Theme.Ivory, true, TextAnchor.MiddleCenter, "Exp").Place(90, _deserted ? 992 : 962, 900, 82);
            ExpBar();
            Buttons("Play Again");
        }

        // ── 8.3 ──────────────────────────────────────────────────────────
        private void BuildLoss()
        {
            var me = _setup.Seat(_setup.ViewColor);
            Ui.SeatAvatar(Root, me.Color, Sprites.Avatar(me.Avatar), "Avatar").Place(372, 504, 336, 336);
            Ui.Label(Root, "Better luck next time!", 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Headline").Place(90, 858, 900, 96);
            Ui.Label(Root, $"+{_xp} EXP", 42, Theme.Ivory, true, TextAnchor.MiddleCenter, "Exp").Place(90, 962, 900, 82);
            ExpBar();
            Buttons("Rematch");
        }

        // ── 8.2 ──────────────────────────────────────────────────────────
        private static readonly (float x, float top, float h, FrameStyle style)[] Steps =
        {
            (400, 558, 258, FrameStyle.PodiumGold),
            (108, 602, 214, FrameStyle.PodiumSilver),
            (692, 646, 170, FrameStyle.PodiumBronze),
        };

        private void BuildPodium()
        {
            for (var i = 0; i < Mathf.Min(3, _ranking.Count); i++)
            {
                var seat = _setup.Seat(_ranking[i]);
                var step = Steps[i];
                var block = Ui.Frame(Root, step.style, 30f, "Place" + (i + 1)).Place(step.x, step.top, 278, step.h);
                var name = Ui.Label(block.transform, $"{i + 1} • {seat.Name}", 36, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name").Place(8, 46, 262, 58);
                name.resizeTextForBestFit = true;
                name.resizeTextMinSize = 22;
                name.resizeTextMaxSize = 36;
                Ui.Label(block.transform, Coins(seat.Color), 38, Theme.Ivory, false, TextAnchor.MiddleCenter, "Coins").Place(0, 108, 278, 50);
                Ui.SeatAvatar(Root, seat.Color, AvatarOf(seat), "Avatar" + (i + 1)).Place(step.x + 66, step.top - 102, 146, 146);
            }
            if (_ranking.Count > 3)
            {
                var seat = _setup.Seat(_ranking[3]);
                var row = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Place4").Place(96, 832, 888, 118);
                Ui.SeatAvatar(row.transform, seat.Color, AvatarOf(seat), "Avatar").Place(16, 12, 94, 94);
                Ui.Label(row.transform, "4   " + seat.Name, 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Name").Place(134, 8, 690, 64);
                Ui.Label(row.transform, Coins(seat.Color) + " coins", 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Coins").Place(134, 59, 666, 50);
            }
            if (_setup.Mode != MatchMode.Local)
            {
                var coins = MyCoins;
                var line = coins > 0 ? $"+{coins:N0}     •     +{_xp} EXP" : $"+{_xp} EXP";
                Ui.Label(Root, line, 54, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Rewards").Place(90, 988, 900, 100);
            }
            Buttons("Play Again");
        }

        private string Coins(PlayerColor color) => _rewards.TryGetValue(color, out var c) ? c.ToString("N0") : "0";

        private static Sprite AvatarOf(SeatSetup seat) => seat.Kind == SeatKind.Bot
            ? Sprites.Get("Art/Avatars/bot_" + seat.BotLevel.ToString().ToLowerInvariant())
            : Sprites.Avatar(seat.Avatar);

        // ── Shared parts ─────────────────────────────────────────────────
        private void ExpBar()
        {
            var track = Ui.Frame(Root, FrameStyle.GameTeal, 13f, "Progress", 4f).Place(178, 1094, 724, 26);
            var fill = Ui.Frame(track.transform, FrameStyle.GameGold, 11f, "Fill", 0f).Place(2, 2, 0, 22);
            fill.rectTransform.pivot = new Vector2(0f, 0.5f);
            fill.rectTransform.anchoredPosition = new Vector2(2f, fill.rectTransform.anchoredPosition.y);
            var target = 720f * Profile.LevelProgress;
            Tween.Run(fill, "fill", 0.8f, Ease.OutQuad, t => fill.rectTransform.sizeDelta = new Vector2(target * t, 22));
        }

        private void Buttons(string again)
        {
            Ui.GameButton(Root, again, FrameStyle.GameGreen, PlayAgain, 40).Place(100, 1194, 428, 120).gameObject.name = "PlayAgain";
            Ui.GameButton(Root, "Back to Lobby", FrameStyle.GameWhite, Home, 40).Place(552, 1194, 428, 120).gameObject.name = "Lobby";
        }

        private static readonly Vector4[] ConfettiBits =
        {
            new Vector4(128, 456, 14, 30), new Vector4(439, 537, 28, 33), new Vector4(750, 621, 33, 24), new Vector4(238, 703, 32, 20),
            new Vector4(542, 435, 31, 31), new Vector4(849, 523, 19, 32), new Vector4(329, 617, 25, 33), new Vector4(632, 717, 33, 28),
            new Vector4(126, 476, 30, 15), new Vector4(443, 565, 32, 29), new Vector4(768, 654, 23, 33), new Vector4(269, 740, 21, 32),
            new Vector4(580, 476, 32, 30), new Vector4(891, 561, 32, 18), new Vector4(376, 638, 33, 26), new Vector4(681, 720, 27, 33),
            new Vector4(168, 466, 16, 31), new Vector4(465, 561, 30, 32), new Vector4(773, 665, 33, 23), new Vector4(268, 763, 33, 22),
            new Vector4(589, 506, 30, 32), new Vector4(916, 595, 17, 31), new Vector4(410, 677, 26, 33), new Vector4(721, 761, 33, 26),
        };

        private static readonly Color[] ConfettiColors =
            { Theme.Hex("E53935"), Theme.Hex("43A047"), Theme.Hex("FDD835"), Theme.Hex("1E88E5") };

        /// <summary>Figma confetti: 24 rounded bits in the four seat colours.</summary>
        internal static void Confetti(Transform parent)
        {
            var layer = Ui.Node(parent, "Confetti").Stretch();
            for (var i = 0; i < ConfettiBits.Length; i++)
            {
                var b = ConfettiBits[i];
                var bit = Ui.Rounded(layer, ConfettiColors[i % 4], false, "Bit").Place(b.x, b.y, b.z, b.w);
                bit.raycastTarget = false;
                bit.rectTransform.localEulerAngles = new Vector3(0, 0, (i * 37) % 60 - 30);
            }
        }

        public override void OnShow()
        {
            AudioManager.Play(LocalWon || _setup.Mode == MatchMode.Local ? Sfx.Win : Sfx.Lose);
            if (MyCoins > 0) Tween.Delay(0.6f, () => AudioManager.Play(Sfx.Coins));
            var before = 1 + Mathf.Max(0, Profile.Data.xp - _xp) / Profile.XpPerLevel;
            if (_xp > 0 && Profile.Level > before)
            {
                var level = Profile.Level;
                Tween.Delay(1.4f, () => { if (Router.Current == this) LevelUpPopup.Open(Router, level); });
            }
        }

        public override bool OnBack()
        {
            Home();
            return true;
        }

        private void Home() => Router.ShowHome();

        private void PlayAgain()
        {
            switch (_setup.Mode)
            {
                case MatchMode.Online:
                    if (Profile.Data.coins < _setup.Fee)
                    {
                        OnlineSetupScreen.NotEnoughCoins(Router, _setup.Fee);
                        return;
                    }
                    var variant = _setup.Variant;
                    var players = _setup.Seats.Count;
                    var fee = _setup.Fee;
                    Router.ShowHome();
                    Router.Show(() => new MatchmakingScreen(variant, players, fee), true);
                    break;
                case MatchMode.Friends:
                    Router.ShowHome();
                    Router.Show(() => new FriendsScreen(), true);
                    break;
                default:
                    var again = new MatchSetup { Mode = _setup.Mode, Variant = _setup.Variant, ViewColor = _setup.ViewColor, Seats = _setup.Seats };
                    Router.Show(() => new GameScreen(again));
                    break;
            }
        }
    }

    /// <summary>Level Up (Figma 8.4): a reward of coins for every new level.</summary>
    public static class LevelUpPopup
    {
        public const int Reward = 500;

        public static void Open(ScreenRouter router, int level)
        {
            Profile.AddCoins(Reward);
            var unlocked = Profile.UnlockLevelItems();
            AudioManager.Play(Sfx.Win);
            var layer = router.OpenPopup("LevelUp");
            RectTransform rt = layer;
            Widgets.Sheet(rt, "Level Up", () => router.ClosePopup(layer));
            ResultScreen.Confetti(layer);
            var icon = Ui.Image(layer, Sprites.Icon("exp"), null, "Icon").Place(372, 504, 336, 336);
            Tween.Pop(icon.transform, 0.5f);
            Ui.Label(layer, "Level " + level, 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Level").Place(90, 858, 900, 96);
            var line = $"+{Reward} coins" + (unlocked.Count > 0 ? "   •   " + string.Join(" and ", unlocked.ConvertAll(i => i.FullTitle)) + " unlocked" : "");
            Ui.Label(layer, line, unlocked.Count > 1 ? 34 : 42, Theme.Ivory, true, TextAnchor.MiddleCenter, "Reward").Place(90, 962, 900, 82);
            Ui.GameButton(layer, "Continue", FrameStyle.GameGreen, () => router.ClosePopup(layer), 44).Place(100, 1188, 880, 116);
        }
    }

    /// <summary>New Item (Figma 8.5): shown after buying or unlocking a cosmetic.</summary>
    public static class NewItemPopup
    {
        public static void Open(ScreenRouter router, CatalogItem item, System.Action onClose = null)
        {
            AudioManager.Play(Sfx.Win);
            var layer = router.OpenPopup("NewItem");
            RectTransform rt = layer;
            void Close()
            {
                router.ClosePopup(layer);
                onClose?.Invoke();
            }
            Widgets.Sheet(rt, "New Item", Close);
            ResultScreen.Confetti(layer);
            var art = Ui.Art(layer, item.Preview, "Item").Place(372, 504, 336, 336);
            art.preserveAspect = true;
            Tween.Pop(art.transform, 0.5f);
            Ui.Label(layer, item.FullTitle, 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(90, 858, 900, 96);
            Ui.Label(layer, item.Rarity, 42, Theme.Ivory, true, TextAnchor.MiddleCenter, "Rarity").Place(90, 962, 900, 82);
            Ui.GameButton(layer, "Equip", FrameStyle.GameGreen, () =>
            {
                Profile.Equip(item);
                Close();
            }, 40).Place(100, 1194, 428, 120);
            Ui.GameButton(layer, "Later", FrameStyle.GameWhite, Close, 40).Place(552, 1194, 428, 120);
        }
    }
}
