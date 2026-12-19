using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Audio;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>
    /// Shop (Figma 9.x): category tabs down the left, a big preview of the
    /// chosen item, and a 3x2 grid of cards. Tap a card to preview it, tap it
    /// again to equip (owned) or buy (Figma 9.5 / 9.5b).
    /// </summary>
    public sealed class ShopScreen : UiScreen
    {
        public enum Tab
        {
            Dice,
            Pawns,
            Boards,
            Frames,
            Coins,
        }

        private static readonly string[] TabNames = { "Dice", "Pawns", "Boards", "Frames", "Bundles" };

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
            Tab.Frames => ItemCategory.Frame,
            Tab.Coins => ItemCategory.CoinPack,
            _ => ItemCategory.Dice,
        };

        private void Refresh()
        {
            Ui.Clear(_content);
            _title.text = TabNames[(int)_tab];
            for (var i = 0; i < TabNames.Length; i++)
            {
                var tab = (Tab)i;
                Ui.GameButton(_content, TabNames[i], tab == _tab ? FrameStyle.GameGreen : FrameStyle.GameMenu, () =>
                {
                    _tab = tab;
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
        }

        private static Sprite Art(CatalogItem item) => item.Category == ItemCategory.CoinPack
            ? Sprites.Icon(item.Amount >= 30000 ? "chest" : item.Amount >= 12000 ? "bundle" : "coin")
            : Sprites.Get(item.Preview);

        private void PreviewArt(Transform panel, CatalogItem item)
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
                var size = item.Category == ItemCategory.Board ? 260f : 224f;
                var img = Ui.Image(panel, Art(item), null, "Item").Place((696 - size) / 2f, (286 - size) / 2f, size, size);
                img.preserveAspect = true;
                Tween.Pop(img.transform, 0.3f);
            }
        }

        private void Card(CatalogItem item, float x, float y)
        {
            var chosen = item == _selected;
            var card = Ui.Frame(_content, chosen ? FrameStyle.GameMenu : FrameStyle.GameTeal, 30f, "Card_" + item.Id).Place(x, y, 224, 268);
            card.raycastTarget = true;
            var art = Ui.Image(card.transform, Art(item), null, "Art").Place(48, 18, 128, 128);
            art.preserveAspect = true;
            var name = item.Category == ItemCategory.CoinPack ? item.Amount.ToString("N0") : item.Title;
            Ui.Label(card.transform, name, 34, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name").Place(0, 152, 224, 54);

            var owned = item.Category != ItemCategory.CoinPack && Profile.Owns(item.Id);
            var status = Profile.IsEquipped(item) ? "EQUIPPED"
                : owned ? "Owned"
                : $"{item.Price:N0} {(item.Currency == Currency.Coins ? "coins" : "gems")}";
            Ui.Label(card.transform, status, 28, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Status").Place(0, 206, 224, 48);
            if (owned && !Profile.IsEquipped(item))
                Ui.Image(card.transform, Sprites.Icon("check"), null, "Check").Place(156, 8, 60, 60);

            card.Tappable(() =>
            {
                if (!chosen)
                {
                    _selected = item;
                    AudioManager.Play(Sfx.Pop);
                    Refresh();
                    return;
                }
                if (owned)
                {
                    if (Profile.IsEquipped(item)) return;
                    Profile.Equip(item);
                    AudioManager.Play(Sfx.Pop);
                    Refresh();
                    return;
                }
                ConfirmPurchase(item);
            });
        }

        // ── Figma 9.5 Confirm Purchase / 9.5b Purchase Failed ──────────────
        private void ConfirmPurchase(CatalogItem item)
        {
            var layer = Router.OpenPopup("ConfirmPurchase");
            RectTransform rt = layer;
            Widgets.Sheet(rt, "Confirm Purchase", () => Router.ClosePopup(layer));
            var art = Ui.Image(layer, Art(item), null, "Item").Place(378, 512, 324, 324);
            art.preserveAspect = true;
            Ui.Label(layer, DisplayName(item), 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Name").Place(90, 876, 900, 72);
            var gems = item.Currency == Currency.Gems;
            Ui.Label(layer, $"{item.Price:N0} {(gems ? "gems" : "coins")}", 46, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Price").Place(90, 980, 900, 80);
            Ui.GameButton(layer, "Buy", FrameStyle.GameGreen, () =>
            {
                Router.ClosePopup(layer);
                if (!Profile.TrySpend(item.Currency, item.Price))
                {
                    PurchaseFailed(item);
                    return;
                }
                AudioManager.Play(Sfx.Coins);
                if (item.Category == ItemCategory.CoinPack)
                {
                    Profile.AddCoins(item.Amount);
                    Router.Toast($"+{item.Amount:N0} coins!", 2f, ScreenRouter.ToastKind.Success);
                    Refresh();
                }
                else
                {
                    Profile.Grant(item.Id);
                    NewItemPopup.Open(Router, item, Refresh);
                }
            }, 40).Place(100, 1194, 428, 120);
            Ui.GameButton(layer, "Cancel", FrameStyle.GameWhite, () => Router.ClosePopup(layer), 40).Place(552, 1194, 428, 120);
        }

        private void PurchaseFailed(CatalogItem item)
        {
            var layer = Router.OpenPopup("PurchaseFailed");
            RectTransform rt = layer;
            Widgets.Sheet(rt, "Purchase Failed", () => Router.ClosePopup(layer));
            var art = Ui.Image(layer, Art(item), null, "Item").Place(378, 512, 324, 324);
            art.preserveAspect = true;
            Ui.Label(layer, DisplayName(item), 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Name").Place(90, 876, 900, 72);
            var gems = item.Currency == Currency.Gems;
            Ui.Label(layer, gems ? "Not enough gems" : "Not enough coins", 46, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Reason").Place(90, 980, 900, 80);
            Ui.GameButton(layer, gems ? "Get Gems" : "Get Coins", FrameStyle.GameGreen, () =>
            {
                Router.ClosePopup(layer);
                if (gems)
                {
                    WebBridge.RequestRecharge();
                    if (!WebBridge.IsEmbedded) Router.Toast("Gems are bought in the app's wallet.");
                }
                else
                {
                    _tab = Tab.Coins;
                    _selected = null;
                    Refresh();
                }
            }, 40).Place(100, 1194, 428, 120);
            Ui.GameButton(layer, "Cancel", FrameStyle.GameWhite, () => Router.ClosePopup(layer), 40).Place(552, 1194, 428, 120);
        }

        private static string DisplayName(CatalogItem item) => item.Category switch
        {
            ItemCategory.CoinPack => $"{item.Amount:N0} coins",
            ItemCategory.Dice => item.Title + " Dice",
            ItemCategory.Pawn => item.Title + " Pawns",
            ItemCategory.Frame => item.Title + " Frame",
            _ => item.Title,
        };
    }
}
