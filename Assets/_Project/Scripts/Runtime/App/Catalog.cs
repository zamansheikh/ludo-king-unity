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
        Frame,
        CoinPack,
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

        /// <summary>Shop tier by price: Common, Rare, Epic or Legendary.</summary>
        public string Rarity => Currency == Currency.Gems ? "Legendary" : Price >= 3500 ? "Epic" : Price >= 1500 ? "Rare" : "Common";

        /// <summary>Resources path of the preview sprite.</summary>
        public string Preview => Category switch
        {
            ItemCategory.Dice => $"Art/Dice/{Id}_6",
            ItemCategory.Pawn => $"Art/Pawns/{Id}_red",
            ItemCategory.Board => $"Art/Board/{Id}",
            ItemCategory.Frame => $"Art/Avatars/{Id}",
            _ => "Art/Icons/icon_coin",
        };
    }

    /// <summary>Everything the shop sells.</summary>
    public static class Catalog
    {
        public static readonly string[] FreeItems = { "dice_classic", "pawn_classic", "board_royal_palace", "frame_gold" };

        public static readonly List<CatalogItem> Items = new List<CatalogItem>
        {
            Item("dice_classic", "Classic", ItemCategory.Dice, Currency.Coins, 0),
            Item("dice_ruby", "Ruby", ItemCategory.Dice, Currency.Coins, 1500),
            Item("dice_sapphire", "Sapphire", ItemCategory.Dice, Currency.Coins, 2500),
            Item("dice_emerald", "Emerald", ItemCategory.Dice, Currency.Coins, 2500),
            Item("dice_golden", "Golden", ItemCategory.Dice, Currency.Coins, 4000),
            Item("dice_galaxy", "Galaxy", ItemCategory.Dice, Currency.Gems, 30),

            Item("pawn_classic", "Classic", ItemCategory.Pawn, Currency.Coins, 0),
            Item("pawn_crown", "Crown", ItemCategory.Pawn, Currency.Coins, 2000),
            Item("pawn_gem", "Gem", ItemCategory.Pawn, Currency.Coins, 2500),
            Item("pawn_elephant", "Elephant", ItemCategory.Pawn, Currency.Coins, 3000),
            Item("pawn_jade", "Jade", ItemCategory.Pawn, Currency.Coins, 3500),
            Item("pawn_royal", "Royal", ItemCategory.Pawn, Currency.Gems, 40),

            Item("board_royal_palace", "Royal Palace", ItemCategory.Board, Currency.Coins, 0),
            Item("board_moonlit_garden", "Moonlit Garden", ItemCategory.Board, Currency.Coins, 5000),
            Item("board_desert_fort", "Desert Fort", ItemCategory.Board, Currency.Gems, 50),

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

        private static CatalogItem Item(string id, string title, ItemCategory category, Currency currency, int price) =>
            new CatalogItem { Id = id, Title = title, Category = category, Currency = currency, Price = price };

        public static IEnumerable<CatalogItem> InCategory(ItemCategory category) => Items.Where(i => i.Category == category);

        public static CatalogItem Find(string id) => Items.FirstOrDefault(i => i.Id == id);

        /// <summary>Full-screen background that goes with a board theme.</summary>
        public static string BackgroundFor(string boardId, bool blurred) => boardId switch
        {
            "board_moonlit_garden" => blurred ? "Art/Backgrounds/bg_palace_night_blur" : "Art/Backgrounds/bg_palace_night",
            "board_desert_fort" => blurred ? "Art/Backgrounds/bg_desert_fort_blur" : "Art/Backgrounds/bg_desert_fort",
            _ => blurred ? "Art/Backgrounds/bg_palace_blur" : "Art/Backgrounds/bg_palace",
        };
    }
}
