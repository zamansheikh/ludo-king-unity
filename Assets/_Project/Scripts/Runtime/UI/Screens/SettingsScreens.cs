using System;
using RoyalLudo.App;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Settings (Figma 12.1): sound, vibration, chat, language and help links.</summary>
    public sealed class SettingsScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Settings");
            BuildToggles(Root);
            var language = Ui.GameButton(Root, $"Language        {Profile.Data.language}", FrameStyle.GameWhite,
                () => Router.Show(() => new LanguageScreen(), true), 36, false);
            language.Place(100, 876, 880, 102);
            language.DropArrow(880);
            Link("How to Play", 100, 1002, () => Router.Show(() => new HowToPlayPagesScreen(), true));
            Link("Help & Support", 546, 1002, () => Router.Info("Help & Support",
                "Stuck in a game? Use the menu to leave, or wait: a bot plays for anyone who drops out.", "OK", null, "help"));
            Link("Privacy Policy", 100, 1126, () => Router.Info("Privacy Policy",
                "Your profile lives on this device. Online play shares your name and avatar with your table.", "OK", null, "privacy"));
            Link("Terms of Service", 546, 1126, () => Router.Info("Terms of Service",
                "Coins and gems have no cash value. Play fair: bots take over for players who leave.", "OK", null, "terms"));
            Ui.Label(Root, "v" + Application.version, 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "Version").Place(90, 1254, 900, 70);
        }

        private void Link(string label, float x, float y, Action onTap) =>
            Ui.GameButton(Root, label, FrameStyle.GameMenu, onTap, 34, false).Place(x, y, 432, 108);

        /// <summary>The four switches, at their Figma rows.</summary>
        internal static void BuildToggles(Transform parent, float top = 442f)
        {
            Row(parent, 0, "music", "Music", Profile.Data.music, v => Profile.Data.music = v, top);
            Row(parent, 1, "sound_on", "Sound FX", Profile.Data.sound, v => Profile.Data.sound = v, top);
            Row(parent, 2, "vibration", "Vibration", Profile.Data.vibration, v => Profile.Data.vibration = v, top);
            Row(parent, 3, "emoji", "Chat & Emojis", Profile.Data.chat, v => Profile.Data.chat = v, top);
        }

        private static void Row(Transform parent, int i, string icon, string label, bool on, Action<bool> set, float top)
        {
            var y = top + i * 105f;
            Ui.Image(parent, Sprites.Icon(icon), null, "Icon_" + label).Place(100, y, 96, 96);
            Ui.Label(parent, label, 38, Theme.Ivory, false, TextAnchor.MiddleLeft, "Label_" + label).Place(224, y, 464, 96);
            Widgets.Switch(parent, label, on, v =>
            {
                set(v);
                Profile.Save();
            }).Place(758, y, 208, 96);
        }

        /// <summary>In-game settings: the same switches over the board.</summary>
        public static void OpenPopup(ScreenRouter router)
        {
            var layer = router.OpenPopup("Settings");
            RectTransform layerRt = layer;
            Widgets.Sheet(layerRt, "Settings", () => router.ClosePopup(layer));
            BuildToggles(layer);
            Ui.GameButton(layer, "Done", FrameStyle.GameGreen, () => router.ClosePopup(layer), 44).Place(100, 1192, 880, 116);
        }
    }

    /// <summary>Language (Figma 12.3).</summary>
    public sealed class LanguageScreen : UiScreen
    {
        private static readonly string[] Languages = { "English", "Bangla", "Hindi", "Arabic", "Spanish", "French" };

        public override void Build()
        {
            Widgets.Header(Root, Router, "Language");
            for (var i = 0; i < Languages.Length; i++)
            {
                var lang = Languages[i];
                var chosen = Profile.Data.language == lang;
                var btn = Ui.GameButton(Root, lang, chosen ? FrameStyle.GameGreen : FrameStyle.GameWhite, () =>
                {
                    Profile.Data.language = lang;
                    Profile.Save();
                    if (lang != "English") Router.Toast("Translations are on the way. Text stays in English for now.", 2.6f);
                    Router.Back();
                }, 44);
                btn.Place(100, 454 + i * 146, 880, 116);
                var check = Ui.Image(btn.transform, Sprites.Icon("check"), null, "Check").Place(754, 10, 96, 96);
                check.gameObject.SetActive(chosen);
            }
        }
    }

    /// <summary>How to Play (Figma 12.2): five pages with dots and Next.</summary>
    internal static class HowToPlayPages
    {
        public const int Count = 5;

        public static readonly string[] Titles =
        {
            "Roll a 6 to leave home", "Move around the board", "Land on others to capture",
            "Get all 4 pawns home to win", "Star cells are safe",
        };

        /// <summary>Builds page <paramref name="page"/> into <paramref name="root"/> (stage coordinates).</summary>
        public static RectTransform Build(RectTransform root, int page, Action next)
        {
            var art = Ui.Node(root, "Page");
            art.Place(0, 0, 1080, 1440);
            Fill(art, page, next);
            return art;
        }

        /// <summary>Puts page <paramref name="page"/> into a container made by <see cref="Build"/>.</summary>
        public static void Fill(RectTransform art, int page, Action next)
        {
            switch (page)
            {
                case 0:
                    Ui.Art(art, "Art/Dice/dice_classic_6", "Dice").Place(370, 506, 340, 340);
                    break;
                case 1:
                    Ui.Art(art, "Art/Board/" + Profile.Data.board, "Board").Place(327, 458, 426, 426);
                    break;
                case 2:
                    Ui.Art(art, "Art/Pawns/piece_red", "Red").Place(242, 580, 176, 220);
                    Ui.Art(art, "Art/Pawns/piece_yellow", "Yellow").Place(640, 580, 176, 220);
                    var pow = Ui.Frame(art, FrameStyle.GameRed, 30f, "Pow").Place(380, 498, 320, 130);
                    Ui.Label(pow.transform, "POW!", 60, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
                    break;
                case 3:
                    Ui.Image(art, Sprites.Icon("trophy"), null, "Trophy").Place(339, 466, 402, 402);
                    break;
                default:
                    Ui.Image(art, Sprites.Get("Art/UI/Controls/star_gold"), null, "Star").Place(422, 470, 236, 236);
                    break;
            }
            var titleY = page == 4 ? 732f : 904f;
            Ui.Label(art, Titles[page], 52, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(90, titleY, 900, 106);
            if (page == 4)
            {
                Ui.Label(art, "Quick: Start on the track. First to 2 home wins.", 34, Theme.Ivory, false, TextAnchor.MiddleCenter, "Quick").Place(90, 846, 900, 90);
                Ui.Label(art, "Team: Both partners must bring all 8 pawns home.", 34, Theme.Ivory, false, TextAnchor.MiddleCenter, "Team").Place(90, 948, 900, 100);
            }
            for (var i = 0; i < Count; i++)
                Ui.Image(art, Sprites.Circle, i == page ? Theme.GoldLight : Theme.Hex("529091"), "Dot_" + i).Place(430 + i * 50, 1100, 24, 24);
            Ui.GameButton(art, page == Count - 1 ? "Let's play" : "Next", FrameStyle.GameGreen, next, 44).Place(100, 1192, 880, 116);
        }
    }

    /// <summary>How to Play as a screen (from the lobby and settings).</summary>
    public sealed class HowToPlayPagesScreen : UiScreen
    {
        private int _page;
        private RectTransform _content;

        public override void Build()
        {
            Widgets.Header(Root, Router, "How to Play", () =>
            {
                if (_page > 0) Show(_page - 1);
                else Router.Back();
            });
            _content = HowToPlayPages.Build(Root, _page, Next);
        }

        private void Next()
        {
            if (_page < HowToPlayPages.Count - 1) Show(_page + 1);
            else Router.Back();
        }

        private void Show(int page)
        {
            _page = page;
            Ui.Clear(_content);
            HowToPlayPages.Fill(_content, page, Next);
        }
    }

    /// <summary>How to Play over the board (from the pause menu and the first-run tip).</summary>
    public static class HowToPlayScreen
    {
        public static void OpenPopup(ScreenRouter router) => Show(router, 0);

        private static void Show(ScreenRouter router, int page)
        {
            var layer = router.OpenPopup("HowToPlay");
            RectTransform rt = layer;
            Widgets.Sheet(rt, "How to Play", () =>
            {
                router.ClosePopup(layer);
                if (page > 0) Show(router, page - 1);
            });
            HowToPlayPages.Build(layer, page, () =>
            {
                router.ClosePopup(layer);
                if (page < HowToPlayPages.Count - 1) Show(router, page + 1);
            });
        }
    }
}
