using RoyalLudo.App;
using UnityEngine;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Lobby bell list (Figma 1.4): cream cards for things waiting for the player.</summary>
    public static class NotificationsPopup
    {
        public static int UnreadCount => Profile.CanClaimDaily ? 1 : 0;

        public static void Open(ScreenRouter router)
        {
            var layer = router.OpenPopup("Notifications");
            var dialog = Ui.RibbonDialog(layer, "Notifications", 72, 302, 936, 860);
            var p = dialog.transform;
            var row = 0;
            void Card(string icon, string text, System.Action onTap)
            {
                var card = Ui.Panel(p, FrameStyle.Cream, "Card_" + row).Place(48, 134 + row * 208, 840, 176);
                Ui.Image(card.transform, Sprites.Icon(icon), null, "Icon").Place(36, 35, 106, 106);
                Ui.Label(card.transform, text, 32, Theme.Hex("063337"), false, TextAnchor.MiddleLeft, "Text").Place(168, 0, 640, 176);
                if (onTap != null) card.Tappable(() => { router.ClosePopup(layer); onTap(); });
                row++;
            }
            if (Profile.CanClaimDaily) Card("rewards", "Daily reward ready", () => DailyRewardPopup.Open(router));
            Card("calendar", "Events are running", () => router.Show(() => new EventsScreen(), true));
            Card("invite", "Invite friends to a room", () => router.Show(() => new FriendsScreen(), true));
            Ui.GlyphButton(layer, "‹", () => router.ClosePopup(layer), "Back").Place(48, 84, 104, 104);
        }
    }

    /// <summary>Menu behind the lobby's chevron button.</summary>
    public static class LobbyMenu
    {
        public static void Open(ScreenRouter router)
        {
            var layer = router.OpenPopup("LobbyMenu");
            var dialog = Ui.RibbonDialog(layer, "Menu", 72, 302, 936, 700);
            var p = dialog.transform;
            Ui.Button(p, "Settings", Theme.IvoryButton, () => { router.ClosePopup(layer); router.Show(() => new SettingsScreen(), true); }).Place(120, 140, 696, 124);
            Ui.Button(p, "How to Play", Theme.IvoryButton, () => { router.ClosePopup(layer); HowToPlayScreen.OpenPopup(router); }).Place(120, 300, 696, 124);
            Ui.Button(p, "Close", Theme.Primary, () => router.ClosePopup(layer)).Place(120, 460, 696, 124);
        }
    }
}
