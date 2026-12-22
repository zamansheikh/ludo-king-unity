using System;
using System.Collections.Generic;
using UnityEngine;

namespace RoyalLudo.App
{
    /// <summary>One line of Match History (Figma 10.3).</summary>
    [Serializable]
    public sealed class MatchRecord
    {
        public string mode;
        public string result;
        public string opponents;
        public int coins;
    }

    [Serializable]
    public sealed class ProfileData
    {
        public string deviceId;
        public string name = "Player";
        public int avatar = 1;
        public string frame = "frame_gold";
        public int coins = 5000;
        public int gems = 50;
        public int xp;
        public int games;
        public int wins;
        public int winStreak;
        public int bestStreak;
        public int captures;
        public int sixes;
        public int onlineGames;
        public int onlineWins;
        public List<string> owned = new List<string>();
        public string dice = "dice_classic";
        public string pawn = "pawn_classic";
        public string board = "board_royal_palace";
        /// <summary>The scene behind the board. Empty in profiles saved before themes were separate.</summary>
        public string theme = "";
        public bool music = true;
        public bool sound = true;
        public bool vibration = true;
        public bool chat = true;
        public string language = "English";
        public int dailyStreak;
        public string lastDailyClaim = "";
        public bool seenTutorial;
        public List<MatchRecord> history = new List<MatchRecord>();
        public string eventWeek = "";
        public int eventWins;
        public bool eventClaimed;
        /// <summary>The online match still running for this player, to rejoin after a restart.</summary>
        public string activeMatch = "";
    }

    /// <summary>
    /// The local player's profile and wallet, saved in PlayerPrefs. Cosmetics,
    /// stats and daily rewards live here. Online matches settle coins through
    /// the server, which reports the new balance back.
    /// </summary>
    public static class Profile
    {
        private const string Key = "royal_ludo.profile.v1";
        public const int XpPerLevel = 500;

        private static ProfileData _data;

        public static event Action Changed;

        public static ProfileData Data
        {
            get
            {
                if (_data == null) Load();
                return _data;
            }
        }

        public static int Level => 1 + Data.xp / XpPerLevel;
        public static float LevelProgress => (Data.xp % XpPerLevel) / (float)XpPerLevel;

        public static void Load()
        {
            var json = PlayerPrefs.GetString(Key, string.Empty);
            if (!string.IsNullOrEmpty(json))
            {
                try { _data = JsonUtility.FromJson<ProfileData>(json); }
                catch { _data = null; }
            }
            if (_data == null)
            {
                _data = new ProfileData { name = "Player" + UnityEngine.Random.Range(1000, 9999) };
            }
            if (string.IsNullOrEmpty(_data.deviceId)) _data.deviceId = Guid.NewGuid().ToString("N");
            _data.owned ??= new List<string>();
            foreach (var free in Catalog.FreeItems)
                if (!_data.owned.Contains(free)) _data.owned.Add(free);
            if (string.IsNullOrEmpty(_data.theme)) SplitThemeFromBoard();
            UnlockLevelItems();
            Save();
        }

        /// <summary>Boards used to bring their own scene: whoever owns such a board keeps the scene as a theme.</summary>
        private static void SplitThemeFromBoard()
        {
            _data.theme = "theme_day";
            foreach (var (board, theme) in new[] { ("board_moonlit_garden", "theme_night"), ("board_desert_fort", "theme_desert") })
            {
                if (!_data.owned.Contains(board)) continue;
                if (!_data.owned.Contains(theme)) _data.owned.Add(theme);
                if (_data.board == board) _data.theme = theme;
            }
        }

        /// <summary>Adds items whose level has been reached; returns the new ones.</summary>
        public static List<CatalogItem> UnlockLevelItems()
        {
            var unlocked = Catalog.Items.FindAll(i => i.UnlockLevel > 0 && i.UnlockLevel <= Level && !Data.owned.Contains(i.Id));
            foreach (var item in unlocked) Data.owned.Add(item.Id);
            if (unlocked.Count > 0) Save();
            return unlocked;
        }

        public static void Save()
        {
            PlayerPrefs.SetString(Key, JsonUtility.ToJson(_data));
            PlayerPrefs.Save();
            Changed?.Invoke();
        }

        public static bool Owns(string id) => Data.owned.Contains(id);

        public static void SetCoins(int coins)
        {
            Data.coins = Mathf.Max(0, coins);
            Save();
        }

        public static void SetActiveMatch(string matchId)
        {
            matchId ??= "";
            if ((Data.activeMatch ?? "") == matchId) return;
            Data.activeMatch = matchId;
            Save();
        }

        public static void AddCoins(int delta)
        {
            Data.coins = Mathf.Max(0, Data.coins + delta);
            Save();
        }

        public static bool TrySpend(Currency currency, int amount)
        {
            if (currency == Currency.Coins)
            {
                if (Data.coins < amount) return false;
                Data.coins -= amount;
            }
            else
            {
                if (Data.gems < amount) return false;
                Data.gems -= amount;
            }
            Save();
            return true;
        }

        public static void Grant(string id)
        {
            if (!Data.owned.Contains(id)) Data.owned.Add(id);
            Save();
        }

        public static void Equip(CatalogItem item)
        {
            switch (item.Category)
            {
                case ItemCategory.Dice: Data.dice = item.Id; break;
                case ItemCategory.Pawn: Data.pawn = item.Id; break;
                case ItemCategory.Board: Data.board = item.Id; break;
                case ItemCategory.Theme: Data.theme = item.Id; break;
                case ItemCategory.Frame: Data.frame = item.Id; break;
                case ItemCategory.Bundle:
                    foreach (var id in item.Contents) Equip(Catalog.Find(id));
                    return;
            }
            Save();
        }

        public static bool IsEquipped(CatalogItem item) => item.Category switch
        {
            ItemCategory.Dice => Data.dice == item.Id,
            ItemCategory.Pawn => Data.pawn == item.Id,
            ItemCategory.Board => Data.board == item.Id,
            ItemCategory.Theme => Data.theme == item.Id,
            ItemCategory.Frame => Data.frame == item.Id,
            _ => false,
        };

        /// <summary>Record a finished match. Returns xp gained.</summary>
        public static int RecordMatch(bool won, bool online, int captures, int sixes, bool left = false)
        {
            Data.games++;
            if (won) Data.wins++;
            Data.winStreak = won ? Data.winStreak + 1 : 0;
            Data.bestStreak = Mathf.Max(Data.bestStreak, Data.winStreak);
            if (online)
            {
                Data.onlineGames++;
                if (won) Data.onlineWins++;
            }
            Data.captures += captures;
            Data.sixes += sixes;
            if (won && online)
            {
                RollEventWeek();
                Data.eventWins++;
            }
            var xp = left ? 0 : 50 + (won ? 100 : 0) + captures * 10;
            Data.xp += xp;
            Save();
            return xp;
        }

        /// <summary>Adds a Match History line, keeping the last 20.</summary>
        public static void AddHistory(MatchRecord record)
        {
            Data.history.Insert(0, record);
            if (Data.history.Count > 20) Data.history.RemoveRange(20, Data.history.Count - 20);
            Save();
        }

        // ── Weekly special event (Figma 11.3) ───────────────────────────────
        public const int EventGoal = 5;

        /// <summary>Monday (UTC) of the current event week.</summary>
        private static DateTime WeekStart
        {
            get
            {
                var d = DateTime.UtcNow.Date;
                return d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
            }
        }

        public static TimeSpan EventTimeLeft => WeekStart.AddDays(7) - DateTime.UtcNow;

        /// <summary>Starts a fresh event when the week has turned over.</summary>
        public static void RollEventWeek()
        {
            var week = WeekStart.ToString("yyyy-MM-dd");
            if (Data.eventWeek == week) return;
            Data.eventWeek = week;
            Data.eventWins = 0;
            Data.eventClaimed = false;
        }

        // ── Daily reward ─────────────────────────────────────────────────────
        public static readonly int[] DailyCoins = { 500, 750, 1000, 1500, 2000, 3000, 5000 };
        public const int DailyDay7Gems = 10;

        private static string Today => DateTime.UtcNow.ToString("yyyy-MM-dd");

        public static bool CanClaimDaily => Data.lastDailyClaim != Today;

        /// <summary>Index (0-6) of the reward the next claim gives.</summary>
        public static int NextDailyIndex
        {
            get
            {
                if (string.IsNullOrEmpty(Data.lastDailyClaim)) return 0;
                var yesterday = DateTime.UtcNow.AddDays(-1).ToString("yyyy-MM-dd");
                var continues = Data.lastDailyClaim == yesterday || Data.lastDailyClaim == Today;
                return continues ? Data.dailyStreak % 7 : 0;
            }
        }

        public static int ClaimDaily()
        {
            if (!CanClaimDaily) return 0;
            var index = NextDailyIndex;
            var coins = DailyCoins[index];
            Data.coins += coins;
            if (index == 6) Data.gems += DailyDay7Gems;
            Data.dailyStreak = index + 1;
            Data.lastDailyClaim = Today;
            Save();
            return coins;
        }
    }
}
