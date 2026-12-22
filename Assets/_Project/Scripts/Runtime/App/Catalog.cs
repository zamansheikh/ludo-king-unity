using System.Collections.Generic;
using System.Linq;

namespace RoyalLudo.App
{
    public enum Currency
    {
        Coins,
        Gems,
    }

    public enum ItemCategory
    {
        Dice,
        Pawn,
        Board,
        Theme,
        Frame,
        CoinPack,
        Bundle,
    }

    public sealed class CatalogItem
    {
        public string Id;
        public string Title;
        public ItemCategory Category;
        public Currency Currency;
        public int Price;
        /// <summary>For coin packs: coins granted.</summary>
        public int Amount;
        /// <summary>Not sold: unlocks by itself at this level. 0 for items with a price.</summary>
        public int UnlockLevel;
        /// <summary>For bundles: the price before the discount.</summary>
        public int OldPrice;
        /// <summary>For bundles: ids of the items inside.</summary>
        public string[] Contents;

        public string PriceText => $"{Price:N0} {CurrencyName}";
        public string CurrencyName => Currency == Currency.Coins ? "coins" : "gems";

        /// <summary>Name used on its own, away from the item's shop tab.</summary>
        public string FullTitle => Category switch
        {
            ItemCategory.CoinPack => $"{Amount:N0} coins",
            ItemCategory.Dice => Title + " Dice",
            ItemCategory.Pawn => Title + " Pawns",
            ItemCategory.Board => Title + " Board",
            ItemCategory.Theme => Title + " Theme",
            ItemCategory.Frame => Title + " Frame",
            ItemCategory.Bundle => Title + " Bundle",
            _ => Title,
        };

        /// <summary>Shop tier: Common, Rare, Epic or Legendary.</summary>
        public string Rarity => Currency == Currency.Gems || Price >= 4000 ? "Legendary"
            : UnlockLevel > 0 || Price >= 2500 ? "Epic"
            : Price > 0 ? "Rare" : "Common";

        /// <summary>Resources path of the preview sprite.</summary>
        public string Preview => Category switch
        {
            ItemCategory.Dice => $"Art/Dice/{Id}_6",
            ItemCategory.Pawn => $"Art/Pawns/{Id}_red",
            ItemCategory.Board => $"Art/Board/{Id}",
            ItemCategory.Theme => Catalog.BackgroundFor(Id, false),
            ItemCategory.Frame => $"Art/Avatars/{Id}",
            ItemCategory.Bundle => "Art/Icons/icon_bundle",
            _ => Amount >= 30000 ? "Art/Icons/icon_chest" : Amount >= 12000 ? "Art/Icons/icon_bundle" : "Art/Icons/icon_coin",
        };
    }

    /// <summary>Everything the shop sells.</summary>
    public static class Catalog
    {
        public static readonly string[] FreeItems = { "dice_classic", "pawn_classic", "board_royal_palace", "theme_day", "frame_gold" };

        public static readonly List<CatalogItem> Items = new List<CatalogItem>
        {
            Item("dice_classic", "Classic", ItemCategory.Dice, Currency.Coins, 0),
            Item("dice_ruby", "Ruby", ItemCategory.Dice, Currency.Gems, 90),
            Item("dice_golden", "Golden", ItemCategory.Dice, Currency.Coins, 4000),
            LevelItem("dice_galaxy", "Galaxy", ItemCategory.Dice, 10),
            Item("dice_sapphire", "Sapphire", ItemCategory.Dice, Currency.Coins, 500),
            Item("dice_emerald", "Emerald", ItemCategory.Dice, Currency.Gems, 120),

            Item("pawn_classic", "Classic", ItemCategory.Pawn, Currency.Coins, 0),
            Item("pawn_crown", "Crown", ItemCategory.Pawn, Currency.Gems, 90),
            Item("pawn_gem", "Gem", ItemCategory.Pawn, Currency.Coins, 2500),
            LevelItem("pawn_elephant", "Elephant", ItemCategory.Pawn, 10),
            Item("pawn_royal", "Royal", ItemCategory.Pawn, Currency.Coins, 500),
            Item("pawn_jade", "Jade", ItemCategory.Pawn, Currency.Gems, 120),

            Item("board_royal_palace", "Palace", ItemCategory.Board, Currency.Coins, 0),
            Item("board_moonlit_garden", "Garden", ItemCategory.Board, Currency.Gems, 90),
            Item("board_desert_fort", "Fort", ItemCategory.Board, Currency.Coins, 5000),

            Item("theme_day", "Day", ItemCategory.Theme, Currency.Coins, 0),
            Item("theme_night", "Night", ItemCategory.Theme, Currency.Gems, 90),
            Item("theme_desert", "Desert", ItemCategory.Theme, Currency.Coins, 5000),

            Item("frame_gold", "Gold", ItemCategory.Frame, Currency.Coins, 0),
            Item("frame_ruby", "Ruby", ItemCategory.Frame, Currency.Coins, 1000),
            Item("frame_emerald", "Emerald", ItemCategory.Frame, Currency.Coins, 1000),
            Item("frame_sapphire", "Sapphire", ItemCategory.Frame, Currency.Coins, 1000),
            Item("frame_ivory", "Ivory", ItemCategory.Frame, Currency.Coins, 1500),
            Item("frame_amethyst", "Amethyst", ItemCategory.Frame, Currency.Gems, 20),

            new CatalogItem { Id = "coins_small", Title = "Pouch", Category = ItemCategory.CoinPack, Currency = Currency.Gems, Price = 10, Amount = 2000 },
            new CatalogItem { Id = "coins_medium", Title = "Chest", Category = ItemCategory.CoinPack, Currency = Currency.Gems, Price = 50, Amount = 12000 },
            new CatalogItem { Id = "coins_large", Title = "Treasury", Category = ItemCategory.CoinPack, Currency = Currency.Gems, Price = 100, Amount = 30000 },
        };

        /// <summary>Discounted sets of items (Figma 9.4).</summary>
        public static readonly CatalogItem[] Bundles =
        {
            BundleOf("bundle_starter", "Starter", 90, 130, "dice_ruby", "pawn_crown"),
            BundleOf("bundle_palace", "Palace", 150, 200, "board_moonlit_garden", "dice_emerald"),
            BundleOf("bundle_royal", "Royal", 220, 300, "board_desert_fort", "pawn_jade", "dice_golden"),
        };

        private static CatalogItem BundleOf(string id, string title, int price, int oldPrice, params string[] contents) =>
            new CatalogItem { Id = id, Title = title, Category = ItemCategory.Bundle, Currency = Currency.Gems, Price = price, OldPrice = oldPrice, Contents = contents };

        private static CatalogItem LevelItem(string id, string title, ItemCategory category, int level) =>
            new CatalogItem { Id = id, Title = title, Category = category, UnlockLevel = level };

        private static CatalogItem Item(string id, string title, ItemCategory category, Currency currency, int price) =>
            new CatalogItem { Id = id, Title = title, Category = category, Currency = currency, Price = price };

        public static IEnumerable<CatalogItem> InCategory(ItemCategory category) => Items.Where(i => i.Category == category);

        public static CatalogItem Find(string id) => Items.FirstOrDefault(i => i.Id == id);

        /// <summary>The scene a theme shows behind the lobby, menus and board.</summary>
        public static string BackgroundFor(string themeId, bool blurred) => themeId switch
        {
            "theme_night" => blurred ? "Art/Backgrounds/bg_palace_night_blur" : "Art/Backgrounds/bg_palace_night",
            "theme_desert" => blurred ? "Art/Backgrounds/bg_desert_fort_blur" : "Art/Backgrounds/bg_desert_fort",
            _ => blurred ? "Art/Backgrounds/bg_palace_blur" : "Art/Backgrounds/bg_palace",
        };
    }
}
