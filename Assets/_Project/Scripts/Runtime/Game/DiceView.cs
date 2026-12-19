using System;
using System.Collections;
using RoyalLudo.Audio;
using RoyalLudo.UI;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.Game
{
    /// <summary>A tappable die that tumbles through the roll strip and lands on a face.</summary>
    public sealed class DiceView
    {
        public RectTransform Root { get; }
        public event Action Tapped;

        private readonly Image _glow;
        private readonly Image _face;
        private readonly UiButton _button;
        private readonly string _skin;
        private readonly Sprite[] _strip;
        private bool _ready;
        private float _pulse;
        private int _value = 6;

        public DiceView(Transform parent, string skin)
        {
            _skin = skin;
            Root = Ui.Node(parent, "Dice");
            _glow = Ui.Image(Root, Sprites.Glow, Theme.GoldLight, "Glow");
            _glow.rectTransform.anchorMin = new Vector2(-0.35f, -0.35f);
            _glow.rectTransform.anchorMax = new Vector2(1.35f, 1.35f);
            _glow.rectTransform.offsetMin = _glow.rectTransform.offsetMax = Vector2.zero;
            _glow.enabled = false;
            _face = Ui.Image(Root, FaceSprite(6), null, "Face").Stretch();
            _button = _face.Tappable(() => { if (_ready) Tapped?.Invoke(); }, true);
            _face.raycastTarget = false;
            _strip = Sprites.SliceStrip("Art/Dice/dice_roll_strip", 8);
        }

        private Sprite FaceSprite(int value)
        {
            var path = $"Art/Dice/{_skin}_{value}";
            return Sprites.Exists(path) ? Sprites.Get(path) : Sprites.Get($"Art/Dice/dice_classic_{value}");
        }

        public void SetVisible(bool visible) => Root.gameObject.SetActive(visible);

        public void Show(int value)
        {
            _value = Mathf.Clamp(value, 1, 6);
            _face.sprite = FaceSprite(_value);
        }

        /// <summary>Waiting for a tap: glow and breathe.</summary>
        public void SetReady(bool ready)
        {
            _ready = ready;
            _glow.enabled = ready;
            _face.raycastTarget = ready;
            if (!ready) Root.localScale = Vector3.one;
        }

        public void Dim(bool dim) => _face.color = dim ? new Color(1, 1, 1, 0.45f) : Color.white;

        public void Tick(float dt)
        {
            if (!_ready) return;
            _pulse += dt;
            var s = 1f + Mathf.Sin(_pulse * 6f) * 0.06f;
            Root.localScale = new Vector3(s, s, 1f);
            _glow.color = Theme.GoldLight.WithAlpha(0.55f + 0.35f * Mathf.Sin(_pulse * 6f));
        }

        public IEnumerator Roll(int value)
        {
            SetReady(false);
            AudioManager.Play(Sfx.DiceRoll);
            const float duration = 0.6f;
            var t = 0f;
            var frame = 0;
            var rng = new System.Random();
            while (t < duration)
            {
                t += Time.deltaTime;
                var k = t / duration;
                if (_strip != null && k < 0.75f)
                {
                    _face.sprite = _strip[frame++ % _strip.Length];
                }
                else if (Time.frameCount % 3 == 0)
                {
                    _face.sprite = FaceSprite(rng.Next(1, 7));
                }
                Root.localEulerAngles = new Vector3(0, 0, Mathf.Sin(k * 30f) * 18f * (1f - k));
                var jump = Mathf.Abs(Mathf.Sin(k * Mathf.PI * 3f)) * 14f * (1f - k);
                Root.localScale = Vector3.one * (1f + jump / 100f);
                yield return null;
            }
            Root.localEulerAngles = Vector3.zero;
            Show(value);
            AudioManager.Play(Sfx.DiceLand);
            Tween.Scale(Root, Vector3.one * 1.25f, Vector3.one, 0.3f, Ease.OutBack);
            yield return new WaitForSeconds(0.15f);
        }
    }
}
