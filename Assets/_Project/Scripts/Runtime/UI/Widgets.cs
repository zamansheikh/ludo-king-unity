using System;
using RoyalLudo.App;
using RoyalLudo.Net;
using UnityEngine;
using RoyalLudo.UI.Screens;
using TMPro;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>Shared screen furniture: backgrounds, headers, segmented pickers.</summary>
    public static class Widgets
    {
        public static void Background(RectTransform root, bool blurred = true)
        {
            var bg = Ui.Art(root, Catalog.BackgroundFor(Profile.Data.theme, blurred), "Background").Stretch();
            bg.preserveAspect = false;
            var shade = Ui.Rect(root, Color.white, "Shade").Stretch();
            shade.Gradient(new Color(0, 0, 0, 0.35f), new Color(0, 0, 0, 0.55f));
            Ui.Rounded(root, new Color(1, 1, 1, 0.5f), true, "Handle").Center(540, 30, 120, 12);
        }

        /// <summary>Lobby top bar (Figma "Player and wallet"): avatar, name, level, coins, gems, bell and menu.</summary>
        public static void TopBar(RectTransform root, ScreenRouter router)
        {
            var t = Ui.Node(root, "PlayerAndWallet").Place(48, 76, 984, 136);
            Skin.Frame(t, "lobby_bar", "Bg").raycastTarget = true;

            var player = Ui.Node(t, "Player").Place(20, 18, 300, 100);
            var hit = Ui.Rect(player, Color.clear, "Hit").Stretch();
            hit.Tappable(() => router.Show(() => new ProfileScreen(), true));
            // The gold frame comes with every profile, so the bar only shows one the player picked.
            var face = Sprites.Avatar(Profile.Data.avatar);
            var framed = Profile.Data.frame != "frame_gold";
            (framed ? Ui.FramedAvatar(player, face, Profile.Data.frame, 100, 6, "Framed") : Ui.AvatarCircle(player, face)).Place(0, 0, 100, 100);
            Skin.Text(player, Profile.Data.name, 40, Theme.Ivory, TextAlignmentOptions.Left, "Name").Place(114, 5, 140, 48).Fit(22);
            Skin.Text(player, "Lv. " + Profile.Level, 32, Theme.GoldLight, TextAlignmentOptions.Left, "Level").Place(114, 55, 180, 39);

            var coins = TopPill(t, "coin", Profile.Data.coins.ToString("N0"), 293, 242, 18, 94, 203,
                () => router.Show(() => new CoinsScreen(), true));
            var gems = TopPill(t, "gem", Profile.Data.gems.ToString("N0"), 549, 196, 15, 91, 160, () => GetGems(router));
            void Refresh()
            {
                if (coins == null)
                {
                    Profile.Changed -= Refresh;
                    return;
                }
                coins.text = Profile.Data.coins.ToString("N0");
                gems.text = Profile.Data.gems.ToString("N0");
            }
            Profile.Changed += Refresh;

            var bell = Ui.Node(t, "Notifications").Place(759, 20, 96, 96);
            Skin.Frame(bell, "lobby_chip", "Bg").Tappable(() => NotificationsPopup.Open(router));
            Ui.Image(bell, Sprites.Icon("bell")).Place(17, 17, 62, 62);
            var unread = NotificationsPopup.UnreadCount;
            var badge = Ui.Badge(bell, unread.ToString()).Place(54, -8, 48, 48);
            badge.gameObject.SetActive(unread > 0);
            void Count()
            {
                if (badge == null)
                {
                    FriendBook.Changed -= Count;
                    Profile.Changed -= Count;
                    return;
                }
                var n = NotificationsPopup.UnreadCount;
                badge.GetComponentInChildren<TMP_Text>(true).text = n.ToString();
                badge.gameObject.SetActive(n > 0);
            }
            FriendBook.Changed += Count;
            Profile.Changed += Count;

            var more = Ui.Node(t, "More").Place(869, 20, 96, 96);
            Skin.Frame(more, "lobby_chip", "Bg").Tappable(() => LobbyMenu.Open(router));
            // Fredoka has no "\u2304" glyph: a rotated "\u2039" draws the same chevron.
            var chev = Skin.Text(more, "\u2039", 52, Theme.Ivory, TextAlignmentOptions.Center, "Chevron");
            chev.rectTransform.SetRect(r =>
            {
                r.anchorMin = Vector2.zero;
                r.anchorMax = Vector2.one;
                r.offsetMin = r.offsetMax = Vector2.zero;
                r.localEulerAngles = new Vector3(0, 0, 90);
            });
        }

        /// <summary>Gems are sold by the host app's wallet.</summary>
        public static void GetGems(ScreenRouter router)
        {
            WebBridge.RequestRecharge();
            if (!WebBridge.IsEmbedded) router.Toast("Gems are bought in the app's wallet.");
        }

        /// <summary>Figma wallet chip (96 tall): icon, amount and a green plus, at the Figma offsets.</summary>
        private static TextMeshProUGUI TopPill(Transform parent, string icon, string amount, float x, float w,
            float iconX, float textX, float plusX, Action onPlus)
        {
            var pill = Ui.Node(parent, "Pill_" + icon).Place(x, 20, w, 96);
            Skin.Frame(pill, "lobby_chip", "Bg").Tappable(onPlus);
            Ui.Image(pill, Sprites.Icon(icon), null, "Icon").Place(iconX, 17, 62, 62);
            var text = Skin.Text(pill, amount, 32, Theme.Ivory, TextAlignmentOptions.Left, "Amount").Place(textX, 29, plusX - textX - 4, 39).Fit(20);
            Skin.Text(pill, "+", 40, Theme.Hex("83F05B"), TextAlignmentOptions.Left, "Plus").Place(plusX, 24, 30, 48);
            return text;
        }

        /// <summary>
        /// The Figma setup-screen template: board background, top bar, a big teal panel
        /// (48,342 984x1040), a round-cornered back button and a red title plate.
        /// Content is placed on the screen root in the same stage coordinates as Figma.
        /// </summary>
        public static RoyalFrame Header(RectTransform root, ScreenRouter router, string title, Action onBack = null, bool panel = true)
        {
            var bg = Ui.Art(root, Catalog.BackgroundFor(Profile.Data.theme, false), "Background").Stretch();
            bg.preserveAspect = false;
            Ui.Rounded(root, Theme.Ivory, true, "Handle").Place(480, 24, 120, 12);
            TopBar(root, router);
            return Sheet(root, title, onBack ?? (() => router.Back()), panel);
        }

        /// <summary>The panel, back button and title plate of the setup template, without the top bar.</summary>
        public static RoyalFrame Sheet(RectTransform root, string title, Action onBack, bool panel = true)
        {
            var sheetNode = Ui.Frame(root, FrameStyle.GameSheet, 48f, "Sheet", 7f).Place(48, 342, 984, 1040);
            sheetNode.raycastTarget = true;
            sheetNode.gameObject.SetActive(panel);
            Ui.GameButton(root, "\u2039", FrameStyle.GameMenu, onBack, 76).Place(48, 278, 108, 122)
                .gameObject.name = "Back";
            var plate = Ui.Frame(root, FrameStyle.GameRed, 30f, "TitlePlate").Place(170, 270, 740, 138);
            var t = Ui.Label(plate.transform, title, 60, Theme.Ivory, true, TextAnchor.MiddleCenter, "Title").Stretch();
            t.resizeTextForBestFit = true;
            t.resizeTextMinSize = 36;
            t.resizeTextMaxSize = 60;
            return panel ? sheetNode : null;
        }

        /// <summary>On / Off pill switch (Figma settings toggle, 208x96).</summary>
        public static RectTransform Switch(Transform parent, string name, bool on, Action<bool> onChange)
        {
            var root = Ui.Node(parent, "Switch_" + name);
            var bg = Ui.Frame(root, on ? FrameStyle.GameGreen : FrameStyle.GameTeal, 48f, "Track").Stretch();
            bg.raycastTarget = true;
            var knob = Ui.Image(root, Sprites.Circle, Theme.Ivory, "Knob");
            var label = Ui.Label(root, on ? "On" : "Off", 32, Theme.Ivory, false, TextAnchor.MiddleCenter, "Label");
            void Paint(bool v)
            {
                bg.Style = v ? FrameStyle.GameGreen : FrameStyle.GameTeal;
                knob.Place(v ? 122 : 10, 10, 76, 76);
                label.Place(v ? 6 : 90, 0, 108, 96);
                label.text = v ? "On" : "Off";
            }
            Paint(on);
            var state = on;
            bg.Tappable(() =>
            {
                state = !state;
                Paint(state);
                onChange?.Invoke(state);
            });
            return root;
        }

        /// <summary>Figma empty state (13.8d/e): gold title, big icon and one action.</summary>
        public static RectTransform EmptyState(Transform parent, string title, string icon, string action, Action onAction)
        {
            var root = Ui.Node(parent, "Empty").Place(0, 0, 1080, 1440);
            Ui.Label(root, title, 56, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(90, 454, 900, 110);
            Ui.Image(root, Sprites.Icon(icon), null, "Icon").Place(388, 600, 304, 304);
            var btn = Ui.GameButton(root, action, FrameStyle.GameGreen, onAction, 44);
            btn.Place(100, 1078, 880, 116);
            btn.gameObject.SetActive(!string.IsNullOrEmpty(action));
            return root;
        }

        /// <summary>Gold Lilita section heading inside a setup panel.</summary>
        public static Text Section(Transform parent, string text, float x, float y, float w = 880f, int size = 42) =>
            Ui.Label(parent, text, size, Theme.GoldLight, true, TextAnchor.MiddleLeft, "Section_" + text).Place(x, y, w, 64);

        /// <summary>
        /// Row of option buttons: ivory when idle, green when chosen (Figma "2 Players / 3 Players / 4 Players").
        /// </summary>
        public static RectTransform Choice(Transform parent, string name, string[] options, int selected, Action<int> onChange,
            float x, float y, float w, float h, float gap = 16f, int fontSize = 36, Func<int, bool> canPick = null)
        {
            var root = Ui.Node(parent, "Choice_" + name).Place(x, y, w, h);
            var cell = (w - gap * (options.Length - 1)) / options.Length;
            var buttons = new UiButton[options.Length];
            void Paint(int sel)
            {
                for (var k = 0; k < buttons.Length; k++)
                {
                    var on = k == sel;
                    var face = (RoyalFrame)buttons[k].Target;
                    face.Style = on ? FrameStyle.GameGreen : FrameStyle.GameWhite;
                    buttons[k].Label.color = on ? Theme.Ivory : Theme.Hex("093639");
                }
            }
            for (var i = 0; i < options.Length; i++)
            {
                var index = i;
                buttons[i] = Ui.GameButton(root, options[i], FrameStyle.GameWhite, () =>
                {
                    if (canPick != null && !canPick(index)) return;
                    Paint(index);
                    onChange?.Invoke(index);
                }, fontSize, false);
                buttons[i].Place(i * (cell + gap), 0, cell, h);
            }
            Paint(selected);
            return root;
        }

        public static void Wallet(RectTransform root, ScreenRouter router, float x, float y)
        {
            var coins = Ui.CurrencyPill(root, "coin", Ui.FormatCoins(Profile.Data.coins), () => router.Show(() => new CoinsScreen(), true), out var c);
            c.Place(x, y, 250, 68);
            var gems = Ui.CurrencyPill(root, "gem", Profile.Data.gems.ToString(), () => GetGems(router), out var g);
            g.Place(x + 262, y, 180, 68);
            void Refresh()
            {
                if (coins == null || gems == null)
                {
                    Profile.Changed -= Refresh;
                    return;
                }
                coins.text = Ui.FormatCoins(Profile.Data.coins);
                gems.text = Profile.Data.gems.ToString();
            }
            Profile.Changed += Refresh;
        }

        /// <summary>Row of mutually exclusive options; the selected one is gold.</summary>
        public static RectTransform Segmented(Transform parent, string[] options, int selected, Action<int> onChange, int fontSize = 36)
        {
            var root = Ui.Node(parent, "Segmented");
            Build(root, options, selected, onChange, fontSize);
            return root;
        }

        private static void Build(RectTransform root, string[] options, int selected, Action<int> onChange, int fontSize)
        {
            Ui.Clear(root);
            var n = options.Length;
            for (var i = 0; i < n; i++)
            {
                var index = i;
                var btn = Ui.Button(root, options[i], i == selected ? Theme.Gold : Theme.Teal, () =>
                {
                    if (index == selected) return;
                    onChange?.Invoke(index);
                    Build(root, options, index, onChange, fontSize);
                }, fontSize);
                var rt = (RectTransform)btn.transform;
                rt.anchorMin = new Vector2(i / (float)n, 0f);
                rt.anchorMax = new Vector2((i + 1) / (float)n, 1f);
                rt.offsetMin = new Vector2(6, 8);
                rt.offsetMax = new Vector2(-6, 0);
                if (i == selected) btn.Label.color = Theme.Ink;
            }
        }

        /// <summary>Section caption in gold.</summary>
        public static Text Caption(Transform parent, string text, float x, float y, float w) =>
            Ui.Title(parent, text, 36, Theme.GoldLight, Theme.TealDeep, TextAnchor.MiddleLeft).Place(x, y, w, 50);
    }
}
