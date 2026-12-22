using RoyalLudo.App;
using RoyalLudo.Core;
using RoyalLudo.UI;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.Game
{
    /// <summary>
    /// A player's corner plate (Figma "plate_0..3"): avatar in a seat-coloured ring
    /// with the turn-timer arc, "Name  Lv N", pawns-home pips, the seat emblem and,
    /// for everyone but the local roller, a small die. Top plates are 420x84 and
    /// bottom plates 420x156; every plate reads left to right.
    /// </summary>
    public sealed class PlayerPlate
    {
        public PlayerColor Color { get; }
        public RectTransform Root { get; }
        public DiceView Dice { get; }
        public RectTransform AvatarRoot { get; }

        private static readonly Color PipOff = Theme.Hex("577E7A");

        private readonly Image _timer;
        private readonly RoyalFrame _back;
        private readonly Text _name;
        private readonly Text _status;
        private readonly Image[] _pips = new Image[4];
        private readonly RectTransform _badge;
        private readonly bool _top;
        private readonly bool _isBot;
        private readonly string _nameOnly;
        private readonly string _nameAndLevel;
        private readonly Sprite _face;
        private bool _active;
        private float _glowTime;

        public PlayerPlate(Transform parent, SeatSetup seat, string diceSkin, bool top, float x, float y, string level, bool showDice)
        {
            Color = seat.Color;
            _top = top;
            const float w = 420f;
            var h = top ? 84f : 156f;
            Root = Ui.Node(parent, "Plate_" + seat.Color).Place(x, y, w, h);
            _back = Ui.Frame(Root, FrameStyle.GameTeal, 32f, "Back");
            _back.Stretch();

            var avatarSize = top ? 76f : 108f;
            var ay = top ? 4f : 24f;
            var sprite = seat.Kind == SeatKind.Bot
                ? Sprites.Get("Art/Avatars/bot_" + seat.BotLevel.ToString().ToLowerInvariant())
                : Sprites.Avatar(seat.Avatar);
            _face = sprite;
            AvatarRoot = Ui.SeatAvatar(Root, seat.Color, sprite).Place(4, ay, avatarSize, avatarSize);
            AvatarRoot.Find("Ring").GetComponent<RoyalFrame>().StrokeWidth = top ? 3.5f : 6f;

            _timer = Ui.Image(AvatarRoot, Sprites.Get("Art/UI/avatar_timer_ring"), Theme.GoldLight, "Timer");
            _timer.Stretch(-6f);
            _timer.type = Image.Type.Filled;
            _timer.fillMethod = Image.FillMethod.Radial360;
            _timer.fillOrigin = (int)Image.Origin360.Top;
            _timer.fillClockwise = false;
            _timer.enabled = false;

            _badge = Ui.Node(Root, "BotBadge").Place(29, ay + avatarSize - 26f, 54, 28);
            Ui.Frame(_badge, Theme.Hex("80309E"), Theme.Hex("80309E"), 12f, "Bg", 2f).Stretch();
            Ui.Label(_badge, "BOT", 18, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            _isBot = seat.Kind == SeatKind.Bot || seat.IsServerBot;
            _badge.gameObject.SetActive(_isBot);

            var textX = avatarSize + 8f;
            _nameOnly = seat.Name;
            _nameAndLevel = string.IsNullOrEmpty(level) ? seat.Name : seat.Name + "  " + level;
            _name = Ui.Label(Root, _nameAndLevel, 30, Theme.Ivory, false, TextAnchor.MiddleLeft, "Name");
            _name.Place(textX, top ? 1f : 8f, top ? 202f : 264f, top ? 42f : 80f);
            _name.resizeTextForBestFit = true;
            _name.resizeTextMinSize = 18;
            _name.resizeTextMaxSize = 30;

            _status = Ui.Label(Root, "", top ? 22 : 28, top ? Theme.GoldLight : Theme.Ivory, false, TextAnchor.MiddleLeft, "Status");
            _status.Place(textX, top ? 40f : 56f, 220f, 32f);
            _status.horizontalOverflow = HorizontalWrapMode.Overflow;

            var pipY = top ? 50f : 96f;
            for (var i = 0; i < 4; i++)
                _pips[i] = Ui.Image(Root, Sprites.Circle, PipOff, "Pip_" + i).Place(textX + 10f + i * 34f, pipY, 21, 21);

            var emblem = Ui.Image(Root, Sprites.Get("Art/UI/Controls/seat_" + seat.Color.ToString().ToLowerInvariant()), null, "Emblem");
            emblem.Place(top ? 248f : 270f, top ? 41f : 84f, 40, 40);

            Dice = new DiceView(Root, diceSkin);
            Dice.Root.Place(332, top ? 4f : 40f, 76, 76);
            Dice.Dim(true);
            Dice.SetVisible(showDice);
        }

        public void SetStatus(string text)
        {
            var shown = !string.IsNullOrEmpty(text);
            _status.text = text;
            _status.gameObject.SetActive(shown);
            // The bottom plates have room for a line between the name and the pips (Figma 5.1).
            if (_top)
            {
                foreach (var p in _pips) p.gameObject.SetActive(!shown);
                return;
            }
            foreach (var p in _pips) p.gameObject.SetActive(true);
            _name.text = shown ? _nameOnly : _nameAndLevel;
            _name.rectTransform.anchoredPosition = new Vector2(_name.rectTransform.anchoredPosition.x, shown ? -32f : -48f);
        }

        /// <summary>A bot covers for a person who dropped out: robot face and a faded plate (Figma 7.4).</summary>
        public void SetTakenOver(bool taken)
        {
            AvatarRoot.Find("Picture/Mask/Picture").GetComponent<Image>().sprite = taken ? Sprites.Get("Art/Avatars/bot_medium") : _face;
            _badge.gameObject.SetActive(taken || _isBot);
            Root.gameObject.GetOrAdd<CanvasGroup>().alpha = taken ? 0.6f : 1f;
        }

        public void SetPawnsHome(int count, int needed)
        {
            for (var i = 0; i < 4; i++)
            {
                _pips[i].enabled = i < needed;
                _pips[i].color = i < count ? Theme.GoldLight : PipOff;
            }
        }

        public void SetActive(bool active)
        {
            _active = active;
            Dice.Dim(!active);
            _back.Highlight = active;
            if (!active)
            {
                Root.localScale = Vector3.one;
                SetTimer(-1f);
            }
            else
            {
                Tween.Punch(Root, 0.05f, 0.25f);
            }
        }

        /// <summary>Fraction of turn time left, or negative to hide.</summary>
        public void SetTimer(float fraction)
        {
            _timer.enabled = fraction >= 0f;
            if (fraction < 0f) return;
            _timer.fillAmount = fraction;
            _timer.color = fraction < 0.3f ? Theme.Red : fraction < 0.6f ? Theme.Hex("FFE05B") : Theme.GoldLight;
        }

        public void SetGone(string label)
        {
            SetStatus(label);
            var group = AvatarRoot.gameObject.GetOrAdd<CanvasGroup>();
            group.alpha = 0.45f;
        }

        public void Tick(float dt)
        {
            Dice.Tick(dt);
            if (!_active) return;
            _glowTime += dt;
            var s = 1f + 0.015f * Mathf.Sin(_glowTime * 4f);
            Root.localScale = new Vector3(s, s, 1f);
        }
    }
}
