using System;
using System.Collections;
using RoyalLudo.Core;
using RoyalLudo.UI;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.Game
{
    /// <summary>One pawn on the board: sprite, shadow, "can move" ring and tap target.</summary>
    public sealed class PawnView
    {
        private const float Width = 80f;
        private const float Height = 86f;
        // The pawn's base sits this far below the sprite's centre.
        private const float BaseLift = 20f;

        public PlayerColor Color { get; }
        public int Index { get; }
        public RectTransform Root { get; }
        public event Action Tapped;

        private readonly RectTransform _visual;
        private readonly RectTransform _body;
        private readonly Image _ring;
        private readonly Image _glow;
        private readonly Image _sprite;
        private readonly Image _shadow;
        private readonly UiButton _hit;
        private Vector2 _offset;
        private float _scale = 1f;
        private bool _movable;
        private float _bobTime;
        private Coroutine _bob;

        public PawnView(Transform layer, PlayerColor color, int index, string skin, float uprightAngle)
        {
            Color = color;
            Index = index;
            Root = Ui.Node(layer, $"Pawn_{color}_{index}");
            Root.sizeDelta = new Vector2(Width, Height);
            Root.localEulerAngles = new Vector3(0, 0, uprightAngle);

            _visual = Ui.Node(Root, "Visual");
            _visual.sizeDelta = new Vector2(Width, Height);

            _shadow = Ui.Image(_visual, Sprites.Glow, new UnityEngine.Color(0, 0, 0, 0.55f), "Shadow");
            _shadow.preserveAspect = false;
            _shadow.rectTransform.sizeDelta = new Vector2(58, 22);
            _shadow.rectTransform.anchoredPosition = new Vector2(0, -6);

            _glow = Ui.Image(_visual, Sprites.Glow, new UnityEngine.Color(1f, 0.86f, 0.3f, 0.9f), "Glow");
            _glow.preserveAspect = false;
            _glow.rectTransform.sizeDelta = new Vector2(Width * 1.9f, Width * 1.3f);
            _glow.rectTransform.anchoredPosition = new Vector2(0, -4);
            _glow.enabled = false;

            _ring = Ui.Art(_visual, "Art/Pawns/pawn_ring_move", "Ring");
            _ring.rectTransform.sizeDelta = new Vector2(Width * 1.25f, Height * 1.25f);
            _ring.rectTransform.anchoredPosition = new Vector2(0, BaseLift);
            _ring.enabled = false;

            _body = Ui.Node(_visual, "Body");
            _body.sizeDelta = new Vector2(Width, Height);
            _body.anchoredPosition = new Vector2(0, BaseLift);

            var path = $"Art/Pawns/{skin}_{Theme.ColorKey(color)}";
            if (!Sprites.Exists(path)) path = $"Art/Pawns/pawn_classic_{Theme.ColorKey(color)}";
            _sprite = Ui.Art(_body, path, "Sprite");
            _sprite.rectTransform.sizeDelta = new Vector2(Width, Height);

            var hit = Ui.Rect(Root, new UnityEngine.Color(0, 0, 0, 0), "Hit");
            hit.rectTransform.sizeDelta = new Vector2(Cell, Cell + 16);
            hit.rectTransform.anchoredPosition = new Vector2(0, 10);
            _hit = hit.Tappable(() => Tapped?.Invoke(), true);
            hit.raycastTarget = false;
        }

        private static float Cell => BoardView.Cell;

        public float ScreenY(float boardAngle)
        {
            var p = Root.anchoredPosition;
            var rad = boardAngle * Mathf.Deg2Rad;
            return p.x * Mathf.Sin(rad) + p.y * Mathf.Cos(rad);
        }

        public void SetRest(Vector2 pos, Vector2 offset, float scale, bool animate)
        {
            _offset = offset;
            _scale = scale;
            if (animate)
            {
                Tween.Move(Root, pos, 0.18f);
                Tween.Move(_visual, offset, 0.18f);
                Tween.Scale(_visual, _visual.localScale, Vector3.one * scale, 0.18f, Ease.OutQuad);
            }
            else
            {
                Root.anchoredPosition = pos;
                _visual.anchoredPosition = offset;
                _visual.localScale = Vector3.one * scale;
            }
        }

        public void ClearOffset()
        {
            _visual.anchoredPosition = Vector2.zero;
            _visual.localScale = Vector3.one;
        }

        public void SetFaded(bool faded) => _sprite.color = faded ? new UnityEngine.Color(1, 1, 1, 0.35f) : UnityEngine.Color.white;

        public void SetMovable(bool movable, bool interactive)
        {
            _hit.GetComponent<Graphic>().raycastTarget = interactive;
            if (_movable == movable) return;
            _movable = movable;
            _ring.enabled = movable;
            _glow.enabled = movable;
            if (_bob != null) Tween.Stop(_bob);
            _bob = null;
            if (movable)
            {
                _bobTime = 0f;
                _bob = Tween.Play(Bob());
            }
            else
            {
                _body.anchoredPosition = new Vector2(0, BaseLift);
                _ring.transform.localScale = Vector3.one;
            }
        }

        private IEnumerator Bob()
        {
            while (_movable && Root != null)
            {
                _bobTime += Time.deltaTime;
                var s = Mathf.Abs(Mathf.Sin(_bobTime * 5.5f));
                _body.anchoredPosition = new Vector2(0, BaseLift + s * 10f);
                _ring.transform.localScale = Vector3.one * (1f + 0.08f * Mathf.Sin(_bobTime * 6f));
                _glow.color = new UnityEngine.Color(1f, 0.86f, 0.3f, 0.55f + 0.4f * Mathf.Abs(Mathf.Sin(_bobTime * 3f)));
                yield return null;
            }
        }

        /// <summary>Jump to a board position along an arc.</summary>
        public IEnumerator HopTo(Vector2 target, float duration, float height)
        {
            var from = Root.anchoredPosition;
            var t = 0f;
            while (t < duration)
            {
                if (Root == null) yield break;
                t += Time.deltaTime;
                var k = Mathf.Clamp01(t / duration);
                Root.anchoredPosition = Vector2.Lerp(from, target, k);
                var arc = Mathf.Sin(k * Mathf.PI) * height;
                _body.anchoredPosition = new Vector2(0, BaseLift + arc);
                var squash = 1f + Mathf.Sin(k * Mathf.PI) * 0.08f;
                _body.localScale = new Vector3(2f - squash, squash, 1f);
                yield return null;
            }
            Root.anchoredPosition = target;
            _body.anchoredPosition = new Vector2(0, BaseLift);
            _body.localScale = Vector3.one;
        }

        public IEnumerator FlyHome(Vector2 target, float duration)
        {
            var from = Root.anchoredPosition;
            var t = 0f;
            while (t < duration)
            {
                if (Root == null) yield break;
                t += Time.deltaTime;
                var k = Tween.Evaluate(Ease.InOutQuad, t / duration);
                Root.anchoredPosition = Vector2.Lerp(from, target, k);
                _body.anchoredPosition = new Vector2(0, BaseLift + Mathf.Sin(k * Mathf.PI) * 160f);
                _body.localEulerAngles = new Vector3(0, 0, k * 720f);
                yield return null;
            }
            Root.anchoredPosition = target;
            _body.anchoredPosition = new Vector2(0, BaseLift);
            _body.localEulerAngles = Vector3.zero;
            Tween.Pop(_body, 0.3f);
        }
    }
}
