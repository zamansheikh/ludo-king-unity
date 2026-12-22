using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>
    /// Base for every full-stage screen. <see cref="Build"/> describes the
    /// screen in code; when a baked prefab exists (Resources/Prefabs/Screens/
    /// &lt;TypeName&gt;) the code adopts its objects, so edits made in the prefab show.
    /// </summary>
    public abstract class UiScreen
    {
        public RectTransform Root { get; private set; }
        protected ScreenRouter Router { get; private set; }
        public CanvasGroup Group { get; private set; }

        internal void Attach(ScreenRouter router, RectTransform root)
        {
            Router = router;
            Root = root;
            Group = root.gameObject.GetOrAdd<CanvasGroup>();
        }

        /// <summary>Create the screen's UI under <see cref="Root"/>.</summary>
        public abstract void Build();

        public virtual void OnShow() { }
        public virtual void OnHide() { }

        /// <summary>Android-style back. Return true when handled.</summary>
        public virtual bool OnBack() => false;

        public virtual void Tick(float dt) { }
    }

    /// <summary>
    /// Owns the stage: one active screen, a popup layer above it, and toasts.
    /// Switching screens cross-fades.
    /// </summary>
    public sealed class ScreenRouter : MonoBehaviour
    {
        public RectTransform Stage { get; private set; }
        public RectTransform ScreenLayer { get; private set; }
        public RectTransform PopupLayer { get; private set; }
        public RectTransform ToastLayer { get; private set; }
        public UiScreen Current { get; private set; }

        private readonly List<RectTransform> _popups = new List<RectTransform>();
        private readonly Stack<Func<UiScreen>> _history = new Stack<Func<UiScreen>>();
        private Func<UiScreen> _currentFactory;

        public const string ScreenPrefabFolder = "Prefabs/Screens/";
        public const string PopupPrefabFolder = "Prefabs/Popups/";

        public void Init(RectTransform stage)
        {
            Stage = stage;
            UiNode.Of(stage).Claim();
            ScreenLayer = Ui.Node(stage, "Screens").Stretch();
            PopupLayer = Ui.Node(stage, "Popups").Stretch();
            ToastLayer = Ui.Node(stage, "Toasts").Stretch();
        }

        /// <summary>
        /// Root for a screen or popup: an instance of its baked prefab when there is
        /// one, otherwise an empty object. Either way it is a centred 1080x1440 frame.
        /// </summary>
        private static RectTransform CreateRoot(Transform layer, string prefabPath, string name)
        {
            var prefab = Resources.Load<GameObject>(prefabPath);
            RectTransform root;
            if (prefab != null)
            {
                root = (RectTransform)Instantiate(prefab, layer, false).transform;
                root.name = name;
                UiNode.Of(root).Claim();
            }
            else
            {
                root = Ui.Node(layer, name);
            }
            root.anchorMin = root.anchorMax = root.pivot = new Vector2(0.5f, 0.5f);
            root.anchoredPosition = Vector2.zero;
            root.sizeDelta = new Vector2(Theme.StageWidth, Theme.StageHeight);
            root.localScale = Vector3.one;
            return root;
        }

        /// <summary>Builds a screen without showing it, for the editor's prefab bake.</summary>
        public RectTransform BuildForBake(UiScreen screen)
        {
            var root = CreateRoot(ScreenLayer, ScreenPrefabFolder + screen.GetType().Name, screen.GetType().Name);
            screen.Attach(this, root);
            screen.Build();
            return root;
        }

        /// <summary>Replace the current screen. <paramref name="remember"/> pushes the old one for Back.</summary>
        public T Show<T>(Func<T> factory, bool remember = false) where T : UiScreen
        {
            if (remember && _currentFactory != null) _history.Push(_currentFactory);
            if (!remember) _history.Clear();
            _currentFactory = factory;
            var screen = factory();
            Swap(screen);
            return screen;
        }

        /// <summary>Rebuilds the current place with another screen, keeping what Back returns to.</summary>
        public void Replace(Func<UiScreen> factory)
        {
            _currentFactory = factory;
            Swap(factory());
        }

        /// <summary>Back to the lobby, forgetting the history.</summary>
        public void ShowHome() => Show(() => new Screens.LobbyScreen());

        public void Back()
        {
            if (_history.Count == 0) return;
            var factory = _history.Pop();
            _currentFactory = factory;
            Swap(factory());
        }

        public bool CanGoBack => _history.Count > 0;

        private void Swap(UiScreen next)
        {
            CloseAllPopups();
            var old = Current;
            if (old != null)
            {
                old.OnHide();
                var oldRoot = old.Root;
                oldRoot.GetComponent<CanvasGroup>().blocksRaycasts = false;
                Tween.Fade(old.Group, 0f, 0.18f, Ease.Linear, () => Destroy(oldRoot.gameObject));
            }

            var root = CreateRoot(ScreenLayer, ScreenPrefabFolder + next.GetType().Name, next.GetType().Name);
            next.Attach(this, root);
            next.Build();
            UiNode.Sweep(root);
            Current = next;
            next.Group.alpha = 0f;
            Tween.Fade(next.Group, 1f, 0.22f);
            next.OnShow();
        }

        private void Update()
        {
            Current?.Tick(Time.deltaTime);
        }

        private void LateUpdate() => UiNode.FlushSweeps();

        // ── Popups ─────────────────────────────────────────────────────────
        /// <summary>A modal layer with a scrim. Build content into the returned panel root.</summary>
        public RectTransform OpenPopup(string name, bool closeOnScrim = true)
        {
            var layer = CreateRoot(PopupLayer, PopupPrefabFolder + name, name);
            var group = layer.gameObject.GetOrAdd<CanvasGroup>();
            var scrim = Ui.Scrim(layer);
            if (closeOnScrim) scrim.Tappable(() => ClosePopup(layer), true);
            _popups.Add(layer);
            // Content is built by the caller right after this returns; unused prefab parts are hidden at frame end.
            UiNode.ScheduleSweep(layer);
            if (Application.isPlaying)
            {
                group.alpha = 0f;
                Tween.Fade(group, 1f, 0.18f);
            }
            return layer;
        }

        public void ClosePopup(RectTransform layer)
        {
            if (layer == null || !_popups.Remove(layer)) return;
            var group = layer.GetComponent<CanvasGroup>();
            group.blocksRaycasts = false;
            Tween.Fade(group, 0f, 0.15f, Ease.Linear, () => { if (layer != null) Destroy(layer.gameObject); });
        }

        public void CloseAllPopups()
        {
            foreach (var p in _popups.ToArray()) ClosePopup(p);
        }

        public bool HasPopup => _popups.Count > 0;

        public void HandleBack()
        {
            if (_popups.Count > 0)
            {
                ClosePopup(_popups[_popups.Count - 1]);
                return;
            }
            if (Current != null && Current.OnBack()) return;
            if (CanGoBack) Back();
        }

        // ── Standard dialogs (Figma 13.x) ──────────────────────────────────
        /// <summary>
        /// Two-button dialog. With <paramref name="danger"/>, the safe choice is green on
        /// the left and the risky one red on the right (13.1); otherwise the main choice
        /// is green on the left and the other ivory on the right (13.3).
        /// </summary>
        public void Confirm(string title, string body, string yes, string no, Action onYes, Action onNo = null, bool danger = false, string icon = null)
        {
            var layer = OpenPopup("Confirm", false);
            layer.Find("Scrim").GetComponent<Image>().SetColor(new Color(0.016f, 0.118f, 0.133f, 0.52f));
            var hasIcon = !string.IsNullOrEmpty(icon);
            var h = hasIcon ? 806f : 594f;
            var y = 720f - h / 2f;
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Dialog").Place(48, y, 984, h);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            var top = 44f;
            var iconImg = Ui.Image(p, hasIcon ? Sprites.Icon(icon) : null, null, "Icon").Place(386, 62, 212, 212);
            iconImg.gameObject.SetActive(hasIcon);
            if (hasIcon) top = 308f;
            Ui.Label(p, title, 62, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(42, top, 900, 86);
            Ui.Label(p, body, 44, Theme.Ivory, true, TextAnchor.UpperCenter, "Body").Place(42, top + 104, 900, 150);
            void Yes() { ClosePopup(layer); onYes?.Invoke(); }
            void No() { ClosePopup(layer); onNo?.Invoke(); }
            var by = h - 210f;
            if (danger)
            {
                Ui.GameButton(p, no, FrameStyle.GameGreen, No).Place(52, by, 428, 120);
                Ui.GameButton(p, yes, FrameStyle.GameRed, Yes).Place(504, by, 428, 120);
            }
            else
            {
                Ui.GameButton(p, yes, FrameStyle.GameGreen, Yes).Place(52, by, 428, 120);
                Ui.GameButton(p, no, FrameStyle.GameWhite, No).Place(504, by, 428, 120);
            }
        }

        /// <summary>One-button dialog with an optional big icon (Figma 13.5 Connection lost).</summary>
        public void Info(string title, string body, string ok = "OK", Action onOk = null, string icon = null)
        {
            var layer = OpenPopup("Info", false);
            layer.Find("Scrim").GetComponent<Image>().SetColor(new Color(0.016f, 0.118f, 0.133f, 0.52f));
            var hasIcon = !string.IsNullOrEmpty(icon);
            var hasBody = !string.IsNullOrEmpty(body);
            var h = (hasIcon ? 728f : 470f) + (hasBody ? 110f : 0f);
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 30f, "Dialog").Place(48, 720f - h / 2f, 984, h);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            var iconImg = Ui.Image(p, hasIcon ? Sprites.Icon(icon) : null, null, "Icon").Place(370, 66, 244, 244);
            iconImg.gameObject.SetActive(hasIcon);
            var top = hasIcon ? 336f : 60f;
            Ui.Label(p, title, 54, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(42, top, 900, 112);
            var bodyText = Ui.Label(p, body ?? "", 40, Theme.Ivory, true, TextAnchor.UpperCenter, "Body").Place(42, top + 120, 900, 110);
            bodyText.gameObject.SetActive(hasBody);
            Ui.GameButton(p, ok, FrameStyle.GameGreen, () =>
            {
                ClosePopup(layer);
                onOk?.Invoke();
            }, 44).Place(52, h - 172f, 880, 116);
        }

        public enum ToastKind
        {
            Info,
            Success,
            Error,
        }

        /// <summary>Banner at the top of the sheet that hides itself (Figma 13.8).</summary>
        public void Toast(string text, float seconds = 2.2f, ToastKind kind = ToastKind.Info)
        {
            var root = Ui.Node(ToastLayer, "Toast").Place(159, 186, 762, 110);
            var style = kind == ToastKind.Success ? FrameStyle.GameGreen : kind == ToastKind.Error ? FrameStyle.GameRed : FrameStyle.GameBlue;
            Ui.Frame(root, style, 30f, "Bg").Stretch();
            var label = Ui.Label(root, text, 46, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch(16f);
            label.resizeTextForBestFit = true;
            label.resizeTextMinSize = 26;
            label.resizeTextMaxSize = 46;
            var group = root.gameObject.GetOrAdd<CanvasGroup>();
            group.blocksRaycasts = false;
            Tween.Pop(root);
            Tween.Delay(seconds, () =>
            {
                if (root == null) return;
                Tween.Fade(group, 0f, 0.3f, Ease.Linear, () => { if (root != null) Destroy(root.gameObject); });
            });
        }
    }
}
