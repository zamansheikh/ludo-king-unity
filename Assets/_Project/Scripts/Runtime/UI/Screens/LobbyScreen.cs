using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Net;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Short branded loading screen shown once at start-up.</summary>
    /// <summary>Loading (Figma 1.1): logo and a red progress panel.</summary>
    public sealed class SplashScreen : UiScreen
    {
        private RectTransform _fill;
        private Text _label;

        public override void Build()
        {
            var bg = Ui.Art(Root, Catalog.BackgroundFor(Profile.Data.board, false), "Background").Stretch();
            bg.preserveAspect = false;
            Ui.Rounded(Root, Theme.Ivory, true, "Handle").Place(480, 24, 120, 12);
            var logo = Ui.Art(Root, "Art/Branding/logo_royal_ludo", "Logo").Place(192, 94, 696, 494);
            logo.preserveAspect = true;
            Tween.Pop(logo.transform, 0.6f);

            var panel = Ui.Frame(Root, Theme.Hex("E5273D"), Theme.Hex("890922"), 70f, "Progress", 4f).Place(150, 1220, 780, 152);
            _label = Ui.Label(panel.transform, "Loading... 0%", 40, Theme.Ivory, false, TextAnchor.MiddleCenter, "Label").Place(0, 27, 780, 48);
            Ui.Frame(Root, Theme.Hex("063337"), Theme.Hex("063337"), 18f, "Track", 0f).Place(220, 1309, 640, 36);
            _fill = Ui.Frame(Root, Theme.Hex("FFEA79"), Theme.Hex("F49D07"), 18f, "Fill", 0f).Place(220, 1309, 36, 36).rectTransform;
            _fill.pivot = new Vector2(0f, 0.5f);
            _fill.anchoredPosition = new Vector2(220f, _fill.anchoredPosition.y);
            Tween.Run(Root, "splash", 1.4f, Ease.Linear, t =>
            {
                if (_fill == null) return;
                _fill.sizeDelta = new Vector2(Mathf.Lerp(36f, 640f, t), 36f);
                _label.text = $"Loading... {Mathf.RoundToInt(t * 100)}%";
            }, () => Router.Show(() => new LobbyScreen()));
        }
    }

    /// <summary>First-run welcome over the lobby (Figma 1.3).</summary>
    public static class WelcomePopup
    {
        public static void Open(ScreenRouter router)
        {
            var layer = router.OpenPopup("Welcome");
            layer.Find("Scrim").GetComponent<Image>().color = new Color(0f, 0.075f, 0.114f, 0.69f);
            var panel = Ui.Panel(layer, FrameStyle.Teal, "Panel").Place(72, 302, 936, 860);
            Tween.Pop(panel.transform);
            var p = panel.transform;
            var ribbon = Ui.Frame(p, Theme.Hex("E5273D"), Theme.Hex("890922"), 50f, "Ribbon", 4f).Place(47, -62, 842, 138);
            Ui.Label(ribbon.transform, "Welcome to Royal Ludo!", 56, Theme.Ivory, true, TextAnchor.MiddleCenter, "Title").Stretch(10f);
            Ui.Image(p, Sprites.Icon("chest"), null, "Chest").Place(323, 161, 290, 290);
            Ui.Label(p, $"Here's {Profile.Data.coins:N0} coins to start.", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Body").Place(40, 483, 856, 50);
            Ui.Button(p, "How to play", Theme.IvoryButton, () =>
            {
                router.ClosePopup(layer);
                router.Show(() => new HowToPlayPagesScreen(), true);
            }, 40).Place(48, 570, 406, 124);
            Ui.Button(p, "Let's play", Theme.Primary, () => router.ClosePopup(layer), 40).Place(482, 570, 406, 124);
        }
    }

    /// <summary>Lobby (Figma 1.2): player bar, four mode cards and the bottom navigation.</summary>
    public sealed class LobbyScreen : UiScreen
    {
        private static bool _offeredDaily;

        public override void Build()
        {
            var bg = Ui.Art(Root, Catalog.BackgroundFor(Profile.Data.board, false), "Background").Stretch();
            bg.preserveAspect = false;
            Ui.Rounded(Root, Theme.Ivory, true, "Handle").Place(480, 24, 120, 12);

            BuildTopBar();

            ModeCard("PlayOnline", "mode_yellow", "globe", "Play Online", Theme.Brown, 48, 420,
                () => Router.Show(() => new PlayOnlineScreen(), true));
            ModeCard("PlayWithFriends", "mode_green", "friends", "Play with Friends", Theme.Ivory, 552, 420,
                () => Router.Show(() => new FriendsScreen(), true));
            ModeCard("VsComputer", "mode_purple", "robot", "Vs Computer", Theme.Ivory, 48, 806,
                () => Router.Show(() => new BotSetupScreen(), true));
            ModeCard("LocalMultiplayer", "mode_red", "two_pawns", "Local Multiplayer", Theme.Ivory, 552, 806,
                () => Router.Show(() => new LocalSetupScreen(), true));

            var nav = Ui.Node(Root, "Navigation").Place(48, 1202, 984, 180);
            Skin.Frame(nav, "lobby_nav", "Bg").raycastTarget = true;
            NavButton(nav.transform, 0, "shop", "Shop", () => Router.Show(() => new ShopScreen(), true));
            NavButton(nav.transform, 1, "events", "Events", () => Router.Show(() => new EventsScreen(), true));
            NavButton(nav.transform, 2, "rewards", "Rewards", () => DailyRewardPopup.Open(Router), Profile.CanClaimDaily);
            NavButton(nav.transform, 3, "trophy", "Leaderboard", () => Router.Show(() => new LeaderboardScreen(), true));
            NavButton(nav.transform, 4, "profile", "Profile", () => Router.Show(() => new ProfileScreen(), true));
        }

        public override void OnShow()
        {
            if (OnlineClient.Instance != null)
            {
                if (!string.IsNullOrEmpty(Profile.Data.activeMatch))
                {
                    // The game was closed mid-match: the server puts us back at the table.
                    Router.Toast("Rejoining your match...");
                    OnlineClient.Instance.EnsureConnected(null);
                    return;
                }
                OnlineClient.Instance.Disconnect();
            }
            if (!_offeredDaily && Profile.CanClaimDaily && Profile.Data.seenTutorial)
            {
                _offeredDaily = true;
                Tween.Delay(0.6f, () => { if (Router.Current == this) DailyRewardPopup.Open(Router); });
            }
            else if (!Profile.Data.seenTutorial)
            {
                Profile.Data.seenTutorial = true;
                Profile.Save();
                Tween.Delay(0.6f, () => { if (Router.Current == this) WelcomePopup.Open(Router); });
            }
        }

        public override bool OnBack()
        {
            Router.Confirm("Leave Royal Ludo?", "Come back soon, the palace awaits.", "Exit", "Stay", WebBridge.RequestClose);
            return true;
        }

        private void BuildTopBar() => Widgets.TopBar(Root, Router);

        private void ModeCard(string name, string skin, string icon, string label, Color ink, float x, float y, System.Action onClick)
        {
            var card = Ui.Node(Root, "Mode_" + name).Place(x, y, 480, 360);
            Skin.Frame(card, skin, "Face").Tappable(onClick);
            Ui.Image(card, Sprites.Icon(icon), null, "Icon").Place(126, 18, 228, 228);
            Skin.Text(card, label, 40, ink, TextAlignmentOptions.Center, "Label", true).Place(0, 252, 480, 86);
            Tween.Pop(card, 0.45f);
        }

        private void NavButton(Transform nav, int index, string icon, string label, System.Action onClick, bool badge = false)
        {
            var cell = Ui.Node(nav, "Nav_" + label).Place(7 + index * 194, 21, 194, 138);
            var hit = Ui.Rect(cell, new Color(0, 0, 0, 0), "Hit").Stretch();
            hit.Tappable(onClick);
            Ui.Image(cell, Sprites.Icon(icon), null, "Icon").Place(49, 4, 96, 96);
            Skin.Text(cell, label, 26, Theme.Ivory, TextAlignmentOptions.Center, "Label").Place(0, 104, 194, 31);
            var dot = Ui.Badge(cell, "1").Place(152, -8, 48, 48);
            dot.gameObject.SetActive(badge);
            if (!badge) return;
            void Hide()
            {
                if (dot == null)
                {
                    Profile.Changed -= Hide;
                    return;
                }
                if (!Profile.CanClaimDaily) dot.gameObject.SetActive(false);
            }
            Profile.Changed += Hide;
        }
    }
}
