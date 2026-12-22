using System;
using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>
    /// Shop (Figma 9.1-9.3b): category tabs down the left, a big preview of the
    /// chosen item, and a grid of cards. Tap a card to preview it, tap it again
    /// to equip (owned) or buy. Bundles open on their own page.
    /// </summary>
    public sealed class ShopScreen : UiScreen
    {
        public enum Tab
        {
            Dice,
            Pawns,
            Boards,
            Themes,
        }

        private static readonly string[] TabNames = { "Dice", "Pawns", "Boards", "Themes", "Bundles" };

        private Tab _tab;
        private CatalogItem _selected;
        private RectTransform _content;
        private Text _title;

        public ShopScreen(Tab tab = Tab.Dice) => _tab = tab;

        public override void Build()
        {
            Widgets.Header(Root, Router, TabNames[(int)_tab]);
            _title = Root.Find("TitlePlate/Title").GetComponent<Text>();
            _content = Ui.Node(Root, "Content").Place(0, 0, 1080, 1440);
            Refresh();
        }

        private ItemCategory Category => _tab switch
        {
            Tab.Pawns => ItemCategory.Pawn,
            Tab.Boards => ItemCategory.Board,
            Tab.Themes => ItemCategory.Theme,
            _ => ItemCategory.Dice,
        };

        private void Refresh()
        {
            Ui.Clear(_content);
            _title.text = TabNames[(int)_tab];
            // Equipping a theme changes the scene right behind the shop.
            Root.Find("Background").GetComponent<Image>().SetSprite(Sprites.Get(Catalog.BackgroundFor(Profile.Data.theme, false)));
            for (var i = 0; i < TabNames.Length; i++)
            {
                var index = i;
                Ui.GameButton(_content, TabNames[i], i == (int)_tab ? FrameStyle.GameGreen : FrameStyle.GameMenu, () =>
                {
                    if (index == TabNames.Length - 1)
                    {
                        Router.Show(() => new BundlesScreen(), true);
                        return;
                    }
                    _tab = (Tab)index;
                    _selected = null;
                    Refresh();
                }, 32, false).Place(76, 462 + i * 172, 204, 146).gameObject.name = "Tab_" + TabNames[i];
            }

            var items = Catalog.InCategory(Category).Take(6).ToList();
            if (_selected == null || !items.Contains(_selected))
                _selected = items.FirstOrDefault(Profile.IsEquipped) ?? items.FirstOrDefault();

            var preview = Ui.Frame(_content, FrameStyle.GameTeal, 30f, "Preview").Place(300, 452, 696, 286);
            if (_selected != null) PreviewArt(preview.transform, _selected);

            for (var i = 0; i < items.Count; i++)
                Card(items[i], 300 + (i % 3) * 236, 762 + (i / 3) * 284);

            if (_tab == Tab.Boards || _tab == Tab.Themes)
                Ui.Label(_content, "A board changes the board. A theme changes the scene behind it.", 33, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Note")
                    .Place(296, 1086, 700, 140).horizontalOverflow = HorizontalWrapMode.Wrap;
        }

        private static void PreviewArt(Transform panel, CatalogItem item)
        {
            if (item.Category == ItemCategory.Pawn)
            {
                var colors = new[] { "red", "green", "yellow", "blue" };
                for (var i = 0; i < 4; i++)
                {
                    var img = Ui.Image(panel, Sprites.Get($"Art/Pawns/{item.Id}_{colors[i]}"), null, "Pawn_" + colors[i]).Place(36 + i * 165, 50, 122, 153);
                    img.preserveAspect = true;
                }
            }
            else
            {
                var size = item.Category == ItemCategory.Board ? 260f : item.Category == ItemCategory.Theme ? 248f : 224f;
                var img = Ui.Art(panel, item.Preview, "Item").Place((696 - size) / 2f, (286 - size) / 2f, size, size);
                img.preserveAspect = true;
                Tween.Pop(img.transform, 0.3f);
            }
        }

        private void Card(CatalogItem item, float x, float y)
        {
            var chosen = item == _selected;
            var card = Ui.Frame(_content, chosen ? FrameStyle.GameMenu : FrameStyle.GameTeal, 30f, "Card_" + item.Id).Place(x, y, 224, 268);
            card.raycastTarget = true;
            var art = Ui.Art(card.transform, item.Preview, "Art");
            if (item.Category == ItemCategory.Theme) art.Place(61, 12, 102, 136);
            else art.Place(48, 18, 128, 128);
            art.preserveAspect = true;
            Ui.Label(card.transform, item.Title, 34, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name").Place(0, 152, 224, 54);

            var owned = Profile.Owns(item.Id);
            var equipped = Profile.IsEquipped(item);
            var locked = !owned && item.UnlockLevel > 0;
            var status = equipped ? "EQUIPPED" : owned ? "Owned" : locked ? "Lv " + item.UnlockLevel : item.PriceText;
            Ui.Label(card.transform, status, 28, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Status").Place(0, 206, 224, 48);
            if (locked || (owned && !equipped))
                Ui.Image(card.transform, Sprites.Icon(locked ? "lock" : "check"), null, "Mark").Place(156, 8, 60, 60);

            // One tap shows the item in the preview and buys or equips it.
            card.Tappable(() =>
            {
                _selected = item;
                AudioManager.Play(Sfx.Pop);
                if (owned && !equipped) Profile.Equip(item);
                Refresh();
                if (locked) Router.Toast($"Reach level {item.UnlockLevel} to unlock this.", 2f, ScreenRouter.ToastKind.Info);
                else if (!owned) PurchasePopup.Open(Router, item, Refresh);
            });
        }
    }

    /// <summary>Bundles (Figma 9.4): three discounted sets of items.</summary>
    public sealed class BundlesScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Bundles");
            for (var i = 0; i < Catalog.Bundles.Length; i++)
            {
                var bundle = Catalog.Bundles[i];
                var row = ShopRow.Build(Root, i, bundle, bundle.Title, Kinds(bundle));
                var owned = bundle.Contents.All(Profile.Owns);
                if (!owned)
                {
                    var old = Ui.Label(row, $"{bundle.OldPrice} {bundle.CurrencyName}", 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "OldPrice").Place(646, 12, 218, 56);
                    Ui.Rect(old.transform, Theme.Ivory, "Strike").Place((218 - old.preferredWidth) / 2f, 27, old.preferredWidth, 3);
                }
                ShopRow.Button(row, owned ? "Owned" : bundle.PriceText, !owned,
                    () => PurchasePopup.Open(Router, bundle, () => Router.Replace(() => new BundlesScreen())));
            }
        }

        /// <summary>"Board + pawn + dice".</summary>
        private static string Kinds(CatalogItem bundle)
        {
            var text = string.Join(" + ", bundle.Contents.Select(id => Catalog.Find(id).Category.ToString().ToLowerInvariant()));
            return char.ToUpperInvariant(text[0]) + text.Substring(1);
        }
    }

    /// <summary>Coin packs, opened from the wallet's "+" and from "not enough coins". Laid out like Bundles.</summary>
    public sealed class CoinsScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Get Coins");
            var packs = Catalog.InCategory(ItemCategory.CoinPack).ToList();
            for (var i = 0; i < packs.Count; i++)
            {
                var pack = packs[i];
                var row = ShopRow.Build(Root, i, pack, pack.Title, pack.FullTitle);
                ShopRow.Button(row, pack.PriceText, true, () => PurchasePopup.Open(Router, pack, null));
            }
        }
    }

    /// <summary>A wide shop row: art, title, detail and a price button.</summary>
    internal static class ShopRow
    {
        public static Transform Build(Transform root, int index, CatalogItem item, string title, string detail)
        {
            var row = Ui.Frame(root, FrameStyle.GameTeal, 30f, "Row_" + item.Id).Place(96, 460 + index * 288, 888, 234).transform;
            Ui.Art(row, item.Preview, "Icon").Place(16, 12, 210, 210).preserveAspect = true;
            Ui.Label(row, title, 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Title").Place(250, 8, 390, 126);
            Ui.Label(row, detail, 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Detail").Place(250, 117, 396, 98);
            return row;
        }

        public static void Button(Transform row, string label, bool enabled, Action onClick)
        {
            var btn = Ui.GameButton(row, label, enabled ? FrameStyle.GameGreen : FrameStyle.GameDisabled, onClick, 32, false);
            btn.Place(650, 69, 218, 96);
            btn.Interactable = enabled;
        }
    }

    /// <summary>Confirm Purchase (Figma 9.5) and Purchase Failed (9.5b), for anything the game sells.</summary>
    public static class PurchasePopup
    {
        /// <param name="onChanged">Runs after the item was bought (and equipped or put away).</param>
        public static void Open(ScreenRouter router, CatalogItem item, Action onChanged)
        {
            var layer = Sheet(router, "ConfirmPurchase", "Confirm Purchase", item, item.PriceText);
            if (item.Category == ItemCategory.Bundle)
            {
                var text = string.Join(" + ", item.Contents.Select(id => Catalog.Find(id).FullTitle + (Profile.Owns(id) ? " (owned)" : "")));
                var contents = Ui.Label(layer, text, 32, Theme.Ivory, false, TextAnchor.MiddleCenter, "Contents").Place(90, 1064, 900, 100);
                contents.horizontalOverflow = HorizontalWrapMode.Wrap;
            }
            Ui.GameButton(layer, "Buy", FrameStyle.GameGreen, () =>
            {
                router.ClosePopup(layer);
                if (!Profile.TrySpend(item.Currency, item.Price))
                {
                    Failed(router, item);
                    return;
                }
                AudioManager.Play(Sfx.Coins);
                if (item.Category == ItemCategory.CoinPack)
                {
                    Profile.AddCoins(item.Amount);
                    router.Toast($"+{item.Amount:N0} coins!", 2f, ScreenRouter.ToastKind.Success);
                    onChanged?.Invoke();
                    return;
                }
                foreach (var id in item.Contents ?? new[] { item.Id }) Profile.Grant(id);
                NewItemPopup.Open(router, item, onChanged);
            }, 40).Place(100, 1194, 428, 120);
            Ui.GameButton(layer, "Cancel", FrameStyle.GameWhite, () => router.ClosePopup(layer), 40).Place(552, 1194, 428, 120);
        }

        private static void Failed(ScreenRouter router, CatalogItem item)
        {
            var layer = Sheet(router, "PurchaseFailed", "Purchase Failed", item, "Not enough " + item.CurrencyName);
            var gems = item.Currency == Currency.Gems;
            Ui.GameButton(layer, gems ? "Get Gems" : "Get Coins", FrameStyle.GameGreen, () =>
            {
                router.ClosePopup(layer);
                if (gems) Widgets.GetGems(router);
                else router.Show(() => new CoinsScreen(), true);
            }, 40).Place(100, 1194, 428, 120);
            Ui.GameButton(layer, "Cancel", FrameStyle.GameWhite, () => router.ClosePopup(layer), 40).Place(552, 1194, 428, 120);
        }

        private static RectTransform Sheet(ScreenRouter router, string name, string title, CatalogItem item, string line)
        {
            var layer = router.OpenPopup(name);
            Widgets.Sheet(layer, title, () => router.ClosePopup(layer));
            Ui.Art(layer, item.Preview, "Item").Place(378, 512, 324, 324).preserveAspect = true;
            Ui.Label(layer, item.FullTitle, 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Name").Place(90, 876, 900, 72);
            Ui.Label(layer, line, 46, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Line").Place(90, 980, 900, 80);
            return layer;
        }
    }
}
