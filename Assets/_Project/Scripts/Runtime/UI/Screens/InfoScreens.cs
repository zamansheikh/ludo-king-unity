using System;
using RoyalLudo.App;
using RoyalLudo.Audio;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Events (Figma 11.2): daily rewards, the weekly special event and tournaments.</summary>
    public sealed class EventsScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Events");
            Profile.RollEventWeek();

            var daily = Card("Daily Rewards", "gift", 472);
            var day = Profile.CanClaimDaily ? Profile.NextDailyIndex + 1 : Profile.Data.dailyStreak;
            Ui.Label(daily.transform, "Day " + Mathf.Max(1, day), 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Detail").Place(244, 114, 448, 96);
            Ui.GameButton(daily.transform, Profile.CanClaimDaily ? "Claim" : "Open", Profile.CanClaimDaily ? FrameStyle.GameGreen : FrameStyle.GameMenu,
                () => DailyRewardPopup.Open(Router), 34).Place(650, 66, 218, 96);

            var special = Card("Special Event", "dice", 752);
            var wins = Mathf.Min(Profile.EventGoal, Profile.Data.eventWins);
            Ui.Label(special.transform, $"{wins} / {Profile.EventGoal} games", 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Detail").Place(244, 106, 448, 64);
            var bar = Ui.Frame(special.transform, FrameStyle.GameTeal, 13f, "Progress", 3f).Place(252, 184, 322, 26);
            Ui.Frame(bar.transform, FrameStyle.GameGold, 11f, "Fill", 0f).Place(2, 2, Mathf.Max(22f, 318f * wins / Profile.EventGoal), 22);
            Ui.GameButton(special.transform, "View", FrameStyle.GameGreen, () => Router.Show(() => new SpecialEventScreen(), true), 34).Place(650, 66, 218, 96);

            var tour = Card("Tournament", "lock", 1032);
            Ui.FadeContents(tour, 0.65f);
            Ui.Label(tour.transform, "Coming soon", 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Detail").Place(244, 114, 628, 96);
        }

        private RoyalFrame Card(string title, string icon, float y)
        {
            var card = Ui.Frame(Root, FrameStyle.GameTeal, 30f, title).Place(96, y, 888, 228);
            Ui.Image(card.transform, Sprites.Icon(icon), null, "Icon").Place(16, 12, 204, 204);
            Ui.Label(card.transform, title, 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Title").Place(244, 8, 460, 123);
            return card;
        }
    }

    /// <summary>Special Event (Figma 11.3): win five online games this week for the Golden Dice.</summary>
    public sealed class SpecialEventScreen : UiScreen
    {
        private const string Prize = "dice_golden";
        private const int CoinsIfOwned = 2000;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Special Event");
            Profile.RollEventWeek();
            var art = Ui.Art(Root, "Art/Dice/dice_golden_6", "Dice").Place(386, 494, 308, 308);
            Tween.Pop(art.transform, 0.5f);
            Ui.Label(Root, "Win 5 games to earn the Golden Dice", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Goal").Place(90, 838, 900, 106);
            var wins = Mathf.Min(Profile.EventGoal, Profile.Data.eventWins);
            var bar = Ui.Frame(Root, FrameStyle.GameTeal, 13f, "Progress", 4f).Place(164, 984, 752, 26);
            Ui.Frame(bar.transform, FrameStyle.GameGold, 11f, "Fill", 0f).Place(2, 2, Mathf.Max(22f, 748f * wins / Profile.EventGoal), 22);
            var left = Profile.EventTimeLeft;
            Ui.Label(Root, $"{wins} / {Profile.EventGoal}     •     {left.Days}d {left.Hours}h", 46, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Status").Place(90, 1042, 900, 82);

            var done = wins >= Profile.EventGoal;
            var label = Profile.Data.eventClaimed ? "Claimed - see you next week" : done ? "Claim Golden Dice" : "Play Online";
            var btn = Ui.GameButton(Root, label, Profile.Data.eventClaimed ? FrameStyle.GameDisabled : FrameStyle.GameGreen, () =>
            {
                if (Profile.Data.eventClaimed) return;
                if (!done)
                {
                    Router.Show(() => new PlayOnlineScreen(), true);
                    return;
                }
                Profile.Data.eventClaimed = true;
                var item = Catalog.Items.Find(i => i.Id == Prize);
                if (Profile.Owns(Prize) || item == null)
                {
                    Profile.AddCoins(CoinsIfOwned);
                    AudioManager.Play(Sfx.Coins);
                    Router.Toast($"+{CoinsIfOwned:N0} coins!", 2f, ScreenRouter.ToastKind.Success);
                    Router.Replace(() => new SpecialEventScreen());
                    return;
                }
                Profile.Grant(Prize);
                NewItemPopup.Open(Router, item, () => Router.Replace(() => new SpecialEventScreen()));
            }, 44);
            btn.Place(100, 1192, 880, 116);
        }
    }
}
