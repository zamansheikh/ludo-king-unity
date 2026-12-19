using System;
using RoyalLudo.Audio;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>Squishy button: dips on press, springs back, plays a click.</summary>
    public sealed class UiButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerClickHandler, IPointerExitHandler
    {
        public event Action Clicked;
        public Text Label;
        public Graphic Target;
        public bool Silent;

        private bool _interactable = true;
        private bool _pressed;
        private bool _hadLip;
        private CanvasGroup _group;

        public bool Interactable
        {
            get => _interactable;
            set
            {
                _interactable = value;
                if (_group == null) _group = GetComponent<CanvasGroup>();
                if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();
                if (Target is RoyalFrame frame && frame.Lip)
                {
                    // Figma disabled buttons are grey, not faded.
                    if (!_enabledStyle.HasValue) _enabledStyle = frame.Style;
                    frame.Style = value ? _enabledStyle.Value : FrameStyle.Disabled;
                    _group.alpha = 1f;
                }
                else
                {
                    _group.alpha = value ? 1f : 0.5f;
                }
            }
        }

        private FrameStyle? _enabledStyle;

        /// <summary>Drops click handlers, so a rebuilt screen can wire the button again.</summary>
        public void ClearClicked() => Clicked = null;

        public void SetLabel(string text)
        {
            if (Label != null) Label.text = text;
        }

        public void OnPointerDown(PointerEventData e)
        {
            if (!_interactable) return;
            _pressed = true;
            if (Target is RoyalFrame frame)
            {
                frame.ShadowOffset = Vector2.zero;
                if (frame.Lip) _hadLip = true;
                frame.Lip = false;
            }
            Tween.Run(transform, "scale", 0.08f, Ease.OutQuad, t => transform.localScale = Vector3.one * Mathf.Lerp(1f, 0.95f, t));
        }

        public void OnPointerUp(PointerEventData e) => Release();

        public void OnPointerExit(PointerEventData e)
        {
            if (_pressed) Release();
        }

        private void Release()
        {
            if (!_pressed) return;
            _pressed = false;
            if (Target is RoyalFrame frame)
            {
                frame.ShadowOffset = new Vector2(0f, -8f);
                if (_hadLip) frame.Lip = true;
            }
            Tween.Scale(transform, transform.localScale, Vector3.one, 0.22f, Ease.OutBack);
        }

        public void OnPointerClick(PointerEventData e)
        {
            if (!_interactable) return;
            if (!Silent) AudioManager.Play(Sfx.Click);
            Clicked?.Invoke();
        }
    }
}
