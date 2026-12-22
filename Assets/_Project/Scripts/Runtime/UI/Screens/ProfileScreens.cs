using System;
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
    /// <summary>Profile (Figma 10.1): avatar, name, level, stats and links.</summary>
    public sealed class ProfileScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Profile");
            var d = Profile.Data;
            Ui.FramedAvatar(Root, Sprites.Avatar(d.avatar), d.frame, 186, 8).Place(102, 450, 186, 186);
            Ui.Image(Root, Sprites.Icon("edit"), null, "Edit").Place(238, 552, 96, 96)
                .Tappable(() => Router.Show(() => new ChooseAvatarScreen(), true));
            var name = Ui.Input(Root, d.name, 50, v =>
            {
                v = (v ?? "").Trim();
                if (v.Length < 2)
                {
                    Router.Toast("Names need at least 2 letters.", 2f, ScreenRouter.ToastKind.Error);
                    Router.Replace(() => new ProfileScreen());
                    return;
                }
                Profile.Data.name = v;
                Profile.Save();
                Router.Toast("Name saved", 1.6f, ScreenRouter.ToastKind.Success);
                Router.Replace(() => new ProfileScreen());
            }, "Name", 14);
            // Name and level sit centred over the bar as one line.
            var level = Ui.Label(Root, "•    Lv " + Profile.Level, 50, Theme.Ivory, true, TextAnchor.MiddleLeft, "Level");
            var nameWidth = Mathf.Min(name.GetComponent<InputField>().textComponent.preferredWidth + 40f, 420f);
            var left = 644f - (nameWidth + level.preferredWidth) / 2f;
            name.Place(left, 454, nameWidth, 74);
            level.Place(left + nameWidth, 454, 260, 74);

            var bar = Ui.Frame(Root, FrameStyle.GameTeal, 13f, "Progress", 4f).Place(354, 542, 580, 26);
            Ui.Frame(bar.transform, FrameStyle.GameGold, 11f, "Fill", 0f).Place(2, 2, Mathf.Max(22f, 576f * Profile.LevelProgress), 22);
            Ui.Label(Root, $"{d.xp % Profile.XpPerLevel:N0} / {Profile.XpPerLevel:N0} EXP", 32, Theme.Ivory, false, TextAnchor.MiddleLeft, "Exp").Place(352, 574, 576, 62);

            var rate = d.games > 0 ? 100f * d.wins / d.games : 0f;
            var stats = new (string label, string value)[]
            {
                ("Games", d.games.ToString("N0")),
                ("Wins", d.wins.ToString("N0")),
                ("Win Rate", rate.ToString("0.#") + "%"),
                ("Captures", d.captures.ToString("N0")),
            };
            for (var i = 0; i < stats.Length; i++)
            {
                var box = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Stat_" + stats[i].label).Place(92 + i * 226, 688, 214, 148);
                Ui.Label(box.transform, stats[i].label, 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "Label").Place(0, 18, 214, 48);
                Ui.Label(box.transform, stats[i].value, 46, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Value").Place(0, 64, 214, 68);
            }

            var links = new (string label, Action open)[]
            {
                ("Avatar", () => Router.Show(() => new ChooseAvatarScreen(), true)),
                ("My Collection", () => Router.Show(() => new CollectionScreen(), true)),
                ("Achievements", () => Router.Show(() => new AchievementsScreen(), true)),
                ("Match History", () => Router.Show(() => new MatchHistoryScreen(), true)),
                ("Friends", () => Router.Show(() => new FriendListScreen(), true)),
                ("Settings", () => Router.Show(() => new SettingsScreen(), true)),
            };
            for (var i = 0; i < links.Length; i++)
                Ui.GameButton(Root, links[i].label, FrameStyle.GameMenu, links[i].open, 38, false)
                    .Place(94 + (i % 2) * 454, 886 + (i / 2) * 152, 436, 130).gameObject.name = links[i].label;
        }
    }

    /// <summary>Choose Avatar (Figma 10.2): 24 portraits and the avatar frames.</summary>
    public sealed class ChooseAvatarScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Choose Avatar");
            var d = Profile.Data;
            for (var i = 0; i < 24; i++)
            {
                var idx = i + 1;
                var x = 106 + (i % 6) * 146;
                var y = 456 + (i / 6) * 152;
                if (idx == d.avatar)
                    Ui.Frame(Root, FrameStyle.GameGold, 999f, "Selected", 0f).Place(x - 7, y - 7, 146, 146);
                var pic = Ui.AvatarCircle(Root, Sprites.Avatar(idx), "Avatar_" + idx);
                pic.Place(x, y, 132, 132);
                var hit = pic.GetComponentInChildren<Image>();
                hit.raycastTarget = true;
                hit.Tappable(() =>
                {
                    Profile.Data.avatar = idx;
                    Profile.Save();
                    AudioManager.Play(Sfx.Pop);
                    Router.Replace(() => new ChooseAvatarScreen());
                });
            }
            Ui.Label(Root, "Frames", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "FramesTitle").Place(90, 1072, 900, 72);
            var order = new[] { "frame_gold", "frame_ruby", "frame_emerald", "frame_sapphire", "frame_amethyst", "frame_ivory" };
            var frames = order.Select(Catalog.Find).ToList();
            for (var i = 0; i < frames.Count; i++)
            {
                var f = frames[i];
                var owned = Profile.Owns(f.Id);
                var x = 106 + i * 146;
                var slot = Ui.AvatarFrame(Root, f.Id, 124, 9, "Slot_" + f.Id).Place(x, 1164, 124, 124);
                slot.raycastTarget = true;
                if (!owned) Ui.Image(slot.transform, Sprites.Icon("lock"), null, "Lock").Place(22, 22, 80, 80);
                else if (f.Id == d.frame) Ui.Image(slot.transform, Sprites.Icon("check"), null, "Check").Place(32, 32, 60, 60);
                slot.Tappable(() =>
                {
                    if (!owned)
                    {
                        PurchasePopup.Open(Router, f, () => Router.Replace(() => new ChooseAvatarScreen()));
                        return;
                    }
                    Profile.Equip(f);
                    Router.Replace(() => new ChooseAvatarScreen());
                });
            }
        }
    }

    /// <summary>Match History (Figma 10.3), with the empty state when there are no games yet.</summary>
    public sealed class MatchHistoryScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Match History");
            var list = Profile.Data.history;
            if (list.Count == 0)
            {
                Widgets.EmptyState(Root, "No matches yet", "history", "Play Online", () => Router.Show(() => new PlayOnlineScreen(), true));
                return;
            }
            for (var i = 0; i < Mathf.Min(5, list.Count); i++)
            {
                var m = list[i];
                var row = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Match_" + i).Place(96, 462 + i * 174, 888, 146);
                var icon = m.mode == "Team" ? "team" : m.mode == "Quick" ? "lightning" : "dice";
                Ui.Image(row.transform, Sprites.Icon(icon), null, "Icon").Place(16, 12, 122, 122);
                Ui.Label(row.transform, $"{m.mode}   •   {m.result}", 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Title").Place(162, 8, 690, 79);
                var coins = m.coins == 0 ? "" : m.coins > 0 ? $"    /    +{m.coins:N0}" : $"    /    −{-m.coins:N0}";
                var line = Ui.Label(row.transform, m.opponents + coins, 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Detail");
                line.Place(162, 73, 666, 61);
                line.horizontalOverflow = HorizontalWrapMode.Wrap;
                line.resizeTextForBestFit = true;
                line.resizeTextMinSize = 20;
                line.resizeTextMaxSize = 30;
            }
        }
    }

    /// <summary>Achievements (Figma 10.4): six badges that pay coins once.</summary>
    public sealed class AchievementsScreen : UiScreen
    {
        private sealed class Badge
        {
            public string Id;
            public string Title;
            public string Icon;
            public int Goal;
            public int Reward;
            public Func<int> Progress;
        }

        private static readonly Badge[] Badges =
        {
            new Badge { Id = "ach_first_win", Title = "First win", Icon = "gold", Goal = 1, Reward = 500, Progress = () => Profile.Data.wins },
            new Badge { Id = "ach_collector", Title = "Collector", Icon = "silver", Goal = 10, Reward = 1000, Progress = () => Profile.Data.owned.Count(id => Catalog.Items.Any(i => i.Id == id)) },
            new Badge { Id = "ach_champion", Title = "Champion", Icon = "bronze", Goal = 10, Reward = 2000, Progress = () => Profile.Data.onlineWins },
            new Badge { Id = "ach_streak", Title = "Streak", Icon = "trophy", Goal = 5, Reward = 1000, Progress = () => Profile.Data.bestStreak },
            new Badge { Id = "ach_royal", Title = "Royal", Icon = "crown", Goal = 10, Reward = 3000, Progress = () => Profile.Level },
            new Badge { Id = "ach_veteran", Title = "Veteran", Icon = "achievements", Goal = 100, Reward = 5000, Progress = () => Profile.Data.games },
        };

        public override void Build()
        {
            Widgets.Header(Root, Router, "Achievements");
            var ready = new List<Badge>();
            for (var i = 0; i < Badges.Length; i++)
            {
                var b = Badges[i];
                var progress = Mathf.Min(b.Goal, b.Progress());
                var claimed = Profile.Owns(b.Id);
                var done = progress >= b.Goal;
                var locked = progress == 0 && !done;
                if (done && !claimed) ready.Add(b);
                var card = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Badge_" + b.Id).Place(100 + (i % 3) * 296, 466 + (i / 3) * 330, 284, 318);
                var icon = Ui.Image(card.transform, Sprites.Icon(locked ? "lock" : b.Icon), null, "Icon").Place(29, 6, 226, 226);
                if (!done && !locked) icon.color = new Color(1, 1, 1, 0.55f);
                Ui.Label(card.transform, b.Title, 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "Title").Place(2, 232, 280, 40);
                var status = claimed ? "Done" : done ? "Claim" : locked ? "Locked" : $"{progress} / {b.Goal}";
                Ui.Label(card.transform, status, 26, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Status").Place(2, 272, 280, 42);
                if (!done && !locked)
                {
                    var bar = Ui.Frame(card.transform, FrameStyle.GameTeal, 13f, "Progress", 3f).Place(40, 194, 204, 26);
                    Ui.Frame(bar.transform, FrameStyle.GameGold, 11f, "Fill", 0f).Place(2, 2, Mathf.Max(22f, 200f * progress / b.Goal), 22);
                }
            }
            var reward = ready.Sum(b => b.Reward);
            var btn = Ui.GameButton(Root, reward > 0 ? $"Claim  +{reward:N0}" : "Claim", reward > 0 ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () =>
            {
                if (reward == 0) return;
                foreach (var b in ready) Profile.Grant(b.Id);
                Profile.AddCoins(reward);
                AudioManager.Play(Sfx.Coins);
                Router.Toast($"+{reward:N0} coins!", 2f, ScreenRouter.ToastKind.Success);
                Router.Replace(() => new AchievementsScreen());
            }, 44);
            btn.Place(100, 1178, 880, 116);
            btn.Interactable = reward > 0;
        }
    }

    /// <summary>My Collection (Figma 10.5): what's equipped, what else you own.</summary>
    public sealed class CollectionScreen : UiScreen
    {
        private const int PerPage = 5;
        private CatalogItem _picked;
        private int _page;

        public override void Build()
        {
            Widgets.Header(Root, Router, "My Collection");
            Ui.Label(Root, "Equipped", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "EquippedTitle").Place(90, 448, 900, 72);
            var equipped = new[] { ItemCategory.Dice, ItemCategory.Pawn, ItemCategory.Board }
                .Select(c => Catalog.InCategory(c).FirstOrDefault(Profile.IsEquipped)).Where(i => i != null).ToList();
            for (var i = 0; i < equipped.Count; i++)
            {
                var item = equipped[i];
                var card = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "Equipped_" + item.Id).Place(100 + i * 296, 544, 284, 308);
                var art = Ui.Image(card.transform, Sprites.Get(item.Preview), null, "Art").Place(34, 6, 216, 216);
                art.preserveAspect = true;
                Ui.Label(card.transform, item.Title, 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "Title").Place(2, 222, 280, 40);
                Ui.Label(card.transform, "Equipped", 26, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Status").Place(2, 262, 280, 42);
            }

            Ui.Label(Root, "Owned", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "OwnedTitle").Place(90, 876, 900, 72);
            var owned = Catalog.Items.Where(i => i.Category != ItemCategory.CoinPack && Profile.Owns(i.Id) && !Profile.IsEquipped(i)).ToList();
            if (_picked != null && !owned.Contains(_picked)) _picked = null;
            var pages = Mathf.Max(1, (owned.Count + PerPage - 1) / PerPage);
            _page = Mathf.Clamp(_page, 0, pages - 1);
            if (pages > 1)
            {
                Ui.GameButton(Root, "\u2039", FrameStyle.GameMenu, () => Turn(-1), 50).Place(100, 872, 88, 80);
                Ui.GameButton(Root, "\u203A", FrameStyle.GameMenu, () => Turn(1), 50).Place(892, 872, 88, 80);
            }
            for (var i = 0; i < Mathf.Min(PerPage, owned.Count - _page * PerPage); i++)
            {
                var item = owned[_page * PerPage + i];
                var x = 112 + i * 176;
                if (item == _picked) Ui.Frame(Root, FrameStyle.GameGold, 30f, "Picked", 0f).Place(x - 8, 968, 166, 166);
                var art = Ui.Image(Root, Sprites.Get(item.Preview), null, "Owned_" + item.Id).Place(x, 976, 150, 150);
                art.preserveAspect = true;
                art.Tappable(() =>
                {
                    _picked = item;
                    Rebuild();
                });
            }
            if (owned.Count == 0)
                Ui.Label(Root, "Win coins and visit the shop for more", 32, Theme.GoldLight, false, TextAnchor.MiddleCenter, "None").Place(90, 1010, 900, 80);

            var label = owned.Count == 0 ? "Visit Shop" : _picked == null ? "Pick an item" : "Equip " + _picked.FullTitle;
            var btn = Ui.GameButton(Root, label, owned.Count == 0 || _picked != null ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () =>
            {
                if (owned.Count == 0)
                {
                    Router.Show(() => new ShopScreen(), true);
                    return;
                }
                if (_picked == null) return;
                Profile.Equip(_picked);
                AudioManager.Play(Sfx.Pop);
                _picked = null;
                Rebuild();
            }, 44);
            btn.Place(100, 1184, 880, 116);
        }

        private void Turn(int by)
        {
            var count = Catalog.Items.Count(i => i.Category != ItemCategory.CoinPack && Profile.Owns(i.Id) && !Profile.IsEquipped(i));
            var pages = (count + PerPage - 1) / PerPage;
            _page = (_page + by + pages) % pages;
            _picked = null;
            Rebuild();
        }

        private void Rebuild()
        {
            Ui.Clear(Root);
            Build();
        }
    }

    /// <summary>Leaderboard (Figma 11.1): scope tabs, podium, fourth place and your row.</summary>
    public sealed class LeaderboardScreen : UiScreen
    {
        private static readonly string[] Scopes = { "Friends", "Country", "Global" };
        private static readonly string[] Periods = { "Daily", "Weekly", "All-time" };
        private static readonly string[] PeriodKeys = { "daily", "weekly", "all" };
        private static readonly string[] EmptyTexts = { "No wins yet today", "No wins yet this week", "No wins yet" };
        private RectTransform _board;
        private Text _status;
        private static readonly string[] ScopeKeys = { "friends", "country", "global" };
        private int _period = 1;
        private int _scope = 2;
        private int _request;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Leaderboard");
            Widgets.Choice(Root, "Scope", Scopes, _scope, i =>
            {
                _scope = i;
                Refresh();
            }, 100, 446, 880, 96, 12, 35);
            Widgets.Choice(Root, "Period", Periods, _period, i =>
            {
                _period = i;
                Refresh();
            }, 100, 558, 880, 96, 12, 35);
            _board = Ui.Node(Root, "Board").Place(0, 0, 1080, 1440);
            _status = Ui.Label(Root, "Loading...", 34, Theme.Ivory, false, TextAnchor.MiddleCenter, "Status");
            _status.Place(90, 820, 900, 120);
        }

        public override void OnShow() => Refresh();

        private void Refresh()
        {
            Ui.Clear(_board);
            _status.text = "";
            Skeleton();
            // Answers can arrive out of order when tabs are tapped quickly.
            var request = ++_request;
            ApiClient.Instance.GetLeaderboard(PeriodKeys[_period], ScopeKeys[_scope], res =>
            {
                if (request == _request && Router.Current == this) Fill(res);
            });
        }

        private static readonly (float x, float top, float h, FrameStyle style)[] Steps =
        {
            (400, 776, 258, FrameStyle.PodiumGold),
            (108, 820, 214, FrameStyle.PodiumSilver),
            (692, 864, 170, FrameStyle.PodiumBronze),
        };

        private static readonly PlayerColor[] Rings = { PlayerColor.Green, PlayerColor.Red, PlayerColor.Blue };

        /// <summary>Grey rows while the rankings load (Figma 13.8f).</summary>
        private void Skeleton()
        {
            for (var i = 0; i < 4; i++)
            {
                var row = Ui.Frame(_board, FrameStyle.GameMenu, 30f, "Loading" + i).Place(100, 690 + i * 142, 880, 122).transform;
                var grey = Theme.Hex("5A8D8B");
                Ui.Image(row, Sprites.Circle, grey, "Avatar").Place(16, 15, 92, 92);
                Ui.Rounded(row, grey, true, "Name").Place(136, 26, 460, 34);
                Ui.Rounded(row, grey, true, "Wins").Place(136, 76, 250, 22);
            }
        }

        private void Fill(LeaderboardResponse res)
        {
            Ui.Clear(_board);
            if (res?.entries == null)
            {
                _status.text = "Can't load the rankings right now.\nTap a tab to try again.";
                return;
            }
            var list = res.entries;
            _status.text = list.Length > 0 ? "" : EmptyTexts[_period] + "\n" + (_scope == 1 && string.IsNullOrEmpty(WebBridge.GetParam("country"))
                ? "Country rankings need your country from the app." : "Win an online match to take first place!");
            for (var i = 0; i < Mathf.Min(3, list.Length); i++)
            {
                var e = list[i];
                var s = Steps[i];
                var block = Ui.Frame(_board, s.style, 30f, "Place" + (i + 1)).Place(s.x, s.top, 278, s.h);
                var name = Ui.Label(block.transform, $"{i + 1} • {e.name}", 36, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name").Place(8, 46, 262, 58);
                name.resizeTextForBestFit = true;
                name.resizeTextMinSize = 22;
                name.resizeTextMaxSize = 36;
                Ui.Label(block.transform, e.wins.ToString("N0"), 38, Theme.Ivory, false, TextAnchor.MiddleCenter, "Wins").Place(0, 108, 278, 50);
                Ui.SeatAvatar(_board, Rings[i], AvatarFor(e), "Avatar" + (i + 1)).Place(s.x + 66, s.top - 102, 146, 146);
            }
            if (list.Length > 3) Row(list[3], 1056, 116, 92, "Fourth");
            if (res.me != null && res.me.rank > 4) Row(res.me, 1198, 124, 100, "You");
        }

        private void Row(LeaderboardEntry e, float y, float h, float avatar, string name)
        {
            var row = Ui.Frame(_board, FrameStyle.GameTeal, 30f, name).Place(96, y, 888, h);
            Ui.AvatarCircle(row.transform, AvatarFor(e), "Avatar").Place(16, 12, avatar, avatar);
            var x = 32 + avatar + 16;
            Ui.Label(row.transform, $"{e.rank}   {(e.you ? "You" : e.name)}", 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Name").Place(x, 8, 690, 63);
            Ui.Label(row.transform, $"{e.wins:N0} {(e.wins == 1 ? "win" : "wins")}", 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Wins").Place(x, h - 60, 666, 50);
        }

        private static Sprite AvatarFor(LeaderboardEntry e) => Sprites.Avatar(Mathf.Clamp(e.avatar, 1, 24));
    }

    /// <summary>Daily Rewards (Figma 11.4): a week of coins with a chest on day 7.</summary>
    public static class DailyRewardPopup
    {
        public static void Open(ScreenRouter router)
        {
            var layer = router.OpenPopup("Daily");
            RectTransform rt = layer;
            Widgets.Sheet(rt, "Daily Rewards", () => router.ClosePopup(layer));
            var can = Profile.CanClaimDaily;
            var today = can ? Profile.NextDailyIndex : Mathf.Max(0, Profile.Data.dailyStreak - 1);
            for (var i = 0; i < 7; i++)
            {
                var claimed = can ? i < today : i <= today;
                var cell = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Day" + (i + 1)).Place(94 + i * 128, 476, 122, 186);

                var icon = claimed ? "check" : i == 6 ? "chest" : "coin";
                var img = Ui.Image(cell.transform, Sprites.Icon(icon), null, "Icon").Place(11, 16, 100, 100);
                Ui.Label(cell.transform, "Day " + (i + 1), 28, Theme.Ivory, false, TextAnchor.MiddleCenter, "Label").Place(0, 120, 122, 54);
                if (i > today) Ui.FadeContents(cell, 0.5f);
            }
            var big = Ui.Image(layer, Sprites.Icon(today == 6 ? "chest" : "coin"), null, "Reward").Place(352, 702, 376, 376);
            Tween.Pop(big.transform, 0.5f);
            var reward = Profile.DailyCoins[today].ToString("N0") + " coins" + (today == 6 ? $"  +  {Profile.DailyDay7Gems} gems" : "");
            Ui.Label(layer, $"Day {today + 1}   •   {reward}", 48, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Day").Place(90, 1090, 900, 66);
            var btn = Ui.GameButton(layer, can ? "Claim Reward" : "Come back tomorrow", can ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () =>
            {
                if (!Profile.CanClaimDaily)
                {
                    router.ClosePopup(layer);
                    return;
                }
                var coins = Profile.ClaimDaily();
                router.ClosePopup(layer);
                AudioManager.Play(Sfx.Coins);
                router.Toast($"+{coins:N0} coins!", 2f, ScreenRouter.ToastKind.Success);
            }, 44);
            btn.Place(100, 1196, 880, 116);
        }
    }
}
