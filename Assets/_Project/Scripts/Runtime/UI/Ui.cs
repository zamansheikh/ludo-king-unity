using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>
    /// Code-built uGUI kit. Positions use design pixels on the 1080x1440 stage,
    /// measured from the parent's top-left corner, like the Figma frames.
    ///
    /// Every helper is "get or create": under a screen prefab it adopts the
    /// existing object instead of making a new one, and property writes skip
    /// anything that was edited in the prefab (see <see cref="UiNode"/>).
    /// </summary>
    public static class Ui
    {
        private static Font _title;
        private static Font _body;

        public static Font TitleFont => _title != null ? _title : (_title = LoadFont("Fonts/LilitaOne-Regular"));
        public static Font BodyFont => _body != null ? _body : (_body = LoadFont("Fonts/Fredoka-SemiBold"));
        private static Font _bold;
        public static Font BoldFont => _bold != null ? _bold : (_bold = LoadFont("Fonts/Fredoka-Bold"));

        /// <summary>The Figma text shadow under Lilita One titles: 0,3 blur 2, black at 34%.</summary>
        public static readonly Color TextShadow = new Color(0f, 0f, 0f, 0.34f);

        private static Font LoadFont(string path)
        {
            var f = Resources.Load<Font>(path);
            return f != null ? f : Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }

        // ── Nodes and layout ───────────────────────────────────────────────
        /// <summary>The child called <paramref name="name"/>: adopted from the prefab when present, else created.</summary>
        public static RectTransform Node(Transform parent, string name) => Node(parent, name, name);

        /// <summary>
        /// Like <see cref="Node(Transform,string)"/>, but looked up by <paramref name="keyName"/>
        /// so the visible name can change (a button named after its label).
        /// </summary>
        public static RectTransform Node(Transform parent, string name, string keyName)
        {
            var key = keyName + "#" + UiNode.Of(parent).NextIndex(keyName);
            for (var i = 0; i < parent.childCount; i++)
            {
                var child = parent.GetChild(i);
                var n = child.GetComponent<UiNode>();
                if (n == null || n.Claimed || n.Key != key || !(child is RectTransform found)) continue;
                n.Claim();
                if (Application.isPlaying && found.name != name && found.name.StartsWith(keyName + "_")) found.name = name;
                return found;
            }
            var go = new GameObject(name, typeof(RectTransform));
            go.layer = 5;
            var rt = (RectTransform)go.transform;
            rt.SetParent(parent, false);
            var node = go.AddComponent<UiNode>();
            node.Init(key);
            node.Claim();
            return rt;
        }

        /// <summary>
        /// Start rebuilding a container's contents. Existing children are reused
        /// by the next build calls, and any left unused are hidden afterwards.
        /// </summary>
        public static void Clear(Transform container)
        {
            UiNode.Of(container).BeginPass();
            UiNode.ScheduleSweep(container);
        }

        /// <summary>The component of exactly type <typeparamref name="T"/>, added if missing.</summary>
        public static T GetOrAdd<T>(this GameObject go) where T : Component
        {
            foreach (var c in go.GetComponents<T>())
                if (c.GetType() == typeof(T)) return c;
            return go.AddComponent<T>();
        }

        /// <summary>Change a RectTransform's layout unless it was edited in the prefab.</summary>
        public static RectTransform SetRect(this RectTransform rt, Action<RectTransform> write)
        {
            UiNode.Merge(rt, "rect", () => UiNode.RectOf(rt), () => write(rt));
            return rt;
        }

        /// <summary>Place by top-left corner and size, in the parent's design pixels.</summary>
        public static T Place<T>(this T c, float x, float y, float w, float h) where T : Component
        {
            ((RectTransform)c.transform).SetRect(rt =>
            {
                rt.anchorMin = rt.anchorMax = new Vector2(0f, 1f);
                rt.pivot = new Vector2(0.5f, 0.5f);
                rt.sizeDelta = new Vector2(w, h);
                rt.anchoredPosition = new Vector2(x + w * 0.5f, -(y + h * 0.5f));
            });
            return c;
        }

        /// <summary>Place by centre point.</summary>
        public static T Center<T>(this T c, float cx, float cy, float w, float h) where T : Component =>
            c.Place(cx - w * 0.5f, cy - h * 0.5f, w, h);

        public static T Stretch<T>(this T c, float inset = 0f) where T : Component
        {
            ((RectTransform)c.transform).SetRect(rt =>
            {
                rt.anchorMin = Vector2.zero;
                rt.anchorMax = Vector2.one;
                rt.pivot = new Vector2(0.5f, 0.5f);
                rt.offsetMin = new Vector2(inset, inset);
                rt.offsetMax = new Vector2(-inset, -inset);
            });
            return c;
        }

        // ── Edit-aware property setters ────────────────────────────────────
        public static void SetSprite(this Image img, Sprite sprite) =>
            UiNode.Merge(img, "sprite", () => UiNode.F(img.sprite), () => img.sprite = sprite);

        public static void SetColor(this Graphic g, Color color) =>
            UiNode.Merge(g, "color", () => UiNode.F(g.color), () => g.color = color);

        public static void SetText(this Text t, string text) =>
            UiNode.Merge(t, "text", () => t.text, () => t.text = text);

        private static void SetImageStyle(Image img, UnityEngine.UI.Image.Type type, bool preserveAspect) =>
            UiNode.Merge(img, "imageStyle", () => img.type + "," + img.preserveAspect, () =>
            {
                img.type = type;
                img.preserveAspect = preserveAspect;
            });

        public static Vector2 Size(this Component c) => ((RectTransform)c.transform).rect.size;

        // ── Graphics ───────────────────────────────────────────────────────
        public static Image Image(Transform parent, Sprite sprite, Color? color = null, string name = "Image")
        {
            var rt = Node(parent, name);
            var img = rt.gameObject.GetOrAdd<Image>();
            img.SetSprite(sprite);
            img.SetColor(color ?? Color.white);
            img.raycastTarget = false;
            var sliced = sprite != null && sprite.border != Vector4.zero;
            SetImageStyle(img, sliced ? UnityEngine.UI.Image.Type.Sliced : UnityEngine.UI.Image.Type.Simple, !sliced);
            return img;
        }

        public static Image Art(Transform parent, string path, string name = null) =>
            Image(parent, Sprites.Get(path), null, name ?? System.IO.Path.GetFileName(path));

        public static Image Rect(Transform parent, Color color, string name = "Rect")
        {
            var img = Image(parent, Sprites.White, color, name);
            SetImageStyle(img, UnityEngine.UI.Image.Type.Simple, false);
            return img;
        }

        public static Image Rounded(Transform parent, Color color, bool small = false, string name = "Rounded")
        {
            var img = Image(parent, small ? Sprites.RoundedSmall : Sprites.Rounded, color, name);
            SetImageStyle(img, UnityEngine.UI.Image.Type.Sliced, false);
            return img;
        }

        public static UiGradient Gradient(this Graphic g, Color top, Color bottom)
        {
            var grad = g.gameObject.GetOrAdd<UiGradient>();
            UiNode.Merge(grad, "gradient", () => UiNode.F(grad.Top) + "|" + UiNode.F(grad.Bottom), () => grad.Set(top, bottom));
            return grad;
        }

        /// <summary>Full-screen dark scrim that blocks input.</summary>
        public static Image Scrim(Transform parent, float alpha = 0.69f)
        {
            var img = Rect(parent, new Color(0f, 0.075f, 0.114f, alpha), "Scrim").Stretch();
            img.raycastTarget = true;
            return img;
        }

        // ── Text ───────────────────────────────────────────────────────────
        public static Text Label(Transform parent, string text, int size, Color? color = null, bool title = false,
            TextAnchor align = TextAnchor.MiddleCenter, string name = "Label")
        {
            var rt = Node(parent, name);
            var t = rt.gameObject.GetOrAdd<Text>();
            UiNode.Merge(t, "font", () => UiNode.F(t.font) + "," + t.fontSize + "," + t.alignment + "," + t.fontStyle, () =>
            {
                t.font = title ? TitleFont : BodyFont;
                t.fontSize = size;
                t.alignment = align;
                t.fontStyle = FontStyle.Normal;
                t.horizontalOverflow = HorizontalWrapMode.Wrap;
                t.verticalOverflow = VerticalWrapMode.Overflow;
                t.supportRichText = true;
            });
            t.SetColor(color ?? Color.white);
            t.SetText(text);
            t.raycastTarget = false;
            if (title) t.Outlined(Color.black, 0f);
            return t;
        }

        /// <summary>Lets a label shrink down to <paramref name="min"/> to fit its box.</summary>
        public static Text Shrink(this Text t, int min)
        {
            t.resizeTextForBestFit = true;
            t.resizeTextMinSize = min;
            t.resizeTextMaxSize = t.fontSize;
            return t;
        }

        /// <summary>Chunky title text with a dark outline and drop shadow.</summary>
        public static Text Title(Transform parent, string text, int size, Color? color = null, Color? outline = null,
            TextAnchor align = TextAnchor.MiddleCenter)
        {
            var t = Label(parent, text, size, color ?? Color.white, true, align, "Title");
            t.Outlined(outline ?? Theme.Ink, Mathf.Max(2f, size / 14f));
            return t;
        }

        /// <summary>
        /// Text effect from the style guide: Lilita One titles get a soft drop shadow,
        /// Fredoka body text stays flat. (The arguments are kept for older call sites;
        /// the design has no outlined text.)
        /// </summary>
        public static Text Outlined(this Text t, Color color, float width)
        {
            var old = t.GetComponent<Outline>();
            if (old != null && old.GetType() == typeof(Outline)) DestroyEffect(old);
            if (t.font != TitleFont)
            {
                var plain = t.GetComponent<Shadow>();
                if (plain != null && plain.GetType() == typeof(Shadow)) DestroyEffect(plain);
                return t;
            }
            var s = t.gameObject.GetOrAdd<Shadow>();
            UiNode.Merge(s, "shadow", () => UiNode.F(s.effectColor) + "|" + UiNode.F(s.effectDistance), () =>
            {
                s.effectColor = TextShadow;
                s.effectDistance = new Vector2(0, -3f * Mathf.Max(0.45f, t.fontSize / 48f));
            });
            return t;
        }

        private static void DestroyEffect(Component c)
        {
            if (Application.isPlaying) UnityEngine.Object.Destroy(c);
            else UnityEngine.Object.DestroyImmediate(c);
        }

        // ── Royal 3D frames ────────────────────────────────────────────────
        /// <summary>
        /// A Royal 3D frame (gradient, gold stroke, highlight, drop shadow) on its own node.
        /// Radius 46 is the big-panel radius in the design, 40 the control radius, and a
        /// radius of half the height makes a pill.
        /// </summary>
        public static RoyalFrame Frame(Transform parent, FrameStyle style, float radius = 40f, string name = "Frame", float stroke = 4f)
        {
            var rt = Node(parent, name);
            var old = rt.GetComponent<Image>();
            if (old != null) DestroyEffect(old);
            var f = rt.gameObject.GetOrAdd<RoyalFrame>();
            UiNode.Merge(f, "frame", () => f.Style + "|" + UiNode.F(f.Radius) + "|" + UiNode.F(f.StrokeWidth),
                () =>
                {
                    f.Style = style;
                    f.Radius = radius;
                    f.StrokeWidth = stroke;
                });
            f.raycastTarget = false;
            return f;
        }

        /// <summary>Frame with custom gradient colours.</summary>
        public static RoyalFrame Frame(Transform parent, Color top, Color bottom, float radius = 40f, string name = "Frame", float stroke = 4f, float start = 0.34f)
        {
            var f = Frame(parent, FrameStyle.Custom, radius, name, stroke);
            UiNode.Merge(f, "colors", () => "custom", () => f.SetColors(top, bottom, start));
            return f;
        }

        // ── Buttons ────────────────────────────────────────────────────────
        /// <summary>Royal 3D pill button (Figma btn_* components): gradient, gold stroke, dark lip.</summary>
        public static UiButton Button(Transform parent, string label, ButtonStyle style, Action onClick, int fontSize = 40, string icon = null)
        {
            var root = Node(parent, "Button_" + label, "Button");
            var face = Frame(root, style.Frame, 68f, "Face").Stretch();
            face.Lip = true;
            face.raycastTarget = true;

            var btn = root.gameObject.GetOrAdd<UiButton>();
            btn.Target = face;
            btn.ClearClicked();

            var ink = style.Frame == FrameStyle.Ivory || style.Frame == FrameStyle.Gold ? Theme.Brown : Theme.Ivory;
            var text = Label(root, label, fontSize, ink, true, TextAnchor.MiddleCenter, "Text").Stretch();
            text.rectTransform.SetRect(r => r.offsetMin = new Vector2(0, 6));
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            btn.Label = text;

            if (!string.IsNullOrEmpty(icon))
            {
                var ic = Image(root, Sprites.Icon(icon), null, "Icon");
                ic.rectTransform.SetRect(r =>
                {
                    r.anchorMin = r.anchorMax = new Vector2(0f, 0.5f);
                    r.sizeDelta = new Vector2(fontSize * 1.5f, fontSize * 1.5f);
                    r.anchoredPosition = new Vector2(fontSize * 1.2f, 3f);
                });
                text.rectTransform.SetRect(r => r.offsetMin = new Vector2(fontSize * 1.6f, 6));
            }

            if (onClick != null) btn.Clicked += onClick;
            return btn;
        }

        /// <summary>
        /// Gameplay / system-dialog button (Figma pages 5 and 13): four-stop gradient,
        /// radius 30, Lilita One label.
        /// </summary>
        public static UiButton GameButton(Transform parent, string label, FrameStyle style, Action onClick, int fontSize = 40, bool title = true)
        {
            var root = Node(parent, "Button_" + label, "Button");
            var face = Frame(root, style, 30f, "Face").Stretch();
            face.raycastTarget = true;
            var btn = root.gameObject.GetOrAdd<UiButton>();
            btn.Target = face;
            btn.ClearClicked();
            var ink = style == FrameStyle.GameWhite ? Theme.Hex("093639") : Theme.Ivory;
            var text = Label(root, label, fontSize, ink, title, TextAnchor.MiddleCenter, "Text").Stretch();
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            btn.Label = text;
            if (onClick != null) btn.Clicked += onClick;
            return btn;
        }

        /// <summary>
        /// Lobby-style dialog (Figma 1.3 / 1.4): teal panel with a crimson title ribbon
        /// overlapping its top edge. Coordinates are the panel's, in stage pixels.
        /// </summary>
        public static RoyalFrame RibbonDialog(Transform layer, string title, float x, float y, float w, float h)
        {
            var panel = Panel(layer, FrameStyle.Teal, "Dialog").Place(x, y, w, h);
            var ribbon = Ribbon(layer, title, 56);
            ribbon.Place(x + 47, y - 62, w - 94, 138);
            return panel;
        }

        /// <summary>Fades everything inside a frame but not the frame itself (a translucent frame shows its stroke layer).</summary>
        public static void FadeContents(Graphic frame, float alpha)
        {
            foreach (Transform child in frame.transform)
                child.gameObject.GetOrAdd<CanvasGroup>().alpha = alpha;
            var tint = frame.color;
            frame.color = new Color(tint.r * 0.75f, tint.g * 0.75f, tint.b * 0.75f, 1f);
        }

        /// <summary>Single-line text field drawn as a plain Lilita label (tap to edit).</summary>
        public static RectTransform Input(Transform parent, string value, int fontSize, Action<string> onEnd, string name = "Input", int maxLength = 12)
        {
            var root = Node(parent, name);
            var hit = Rect(root, new Color(0, 0, 0, 0), "Hit").Stretch();
            hit.raycastTarget = true;
            var text = Label(root, value, fontSize, Theme.Ivory, true, TextAnchor.MiddleLeft, "Text").Stretch();
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            text.supportRichText = false;
            var field = root.gameObject.GetOrAdd<InputField>();
            field.textComponent = text;
            field.targetGraphic = hit;
            field.characterLimit = maxLength;
            field.lineType = InputField.LineType.SingleLine;
            field.SetTextWithoutNotify(value);
            field.onEndEdit.RemoveAllListeners();
            if (onEnd != null) field.onEndEdit.AddListener(v => onEnd(v));
            return root;
        }

        /// <summary>Round cream icon button (Figma circle_back / circle_close / circle_info).</summary>
        public static UiButton IconButton(Transform parent, string icon, Action onClick, float iconScale = 0.66f)
        {
            var root = Node(parent, "IconButton_" + icon);
            var disc = Frame(root, FrameStyle.Cream, 40f, "Disc").Stretch();
            disc.raycastTarget = true;
            var img = Image(root, Sprites.Icon(icon), null, "Icon");
            img.rectTransform.SetRect(rt =>
            {
                rt.anchorMin = new Vector2(0.5f - iconScale / 2f, 0.5f - iconScale / 2f);
                rt.anchorMax = new Vector2(0.5f + iconScale / 2f, 0.5f + iconScale / 2f);
                rt.offsetMin = rt.offsetMax = Vector2.zero;
            });
            var btn = root.gameObject.GetOrAdd<UiButton>();
            btn.Target = disc;
            btn.ClearClicked();
            if (onClick != null) btn.Clicked += onClick;
            return btn;
        }

        /// <summary>Round cream button with a text glyph (the Figma back and close buttons).</summary>
        public static UiButton GlyphButton(Transform parent, string glyph, Action onClick, string name = null)
        {
            var root = Node(parent, name ?? "GlyphButton");
            var disc = Frame(root, FrameStyle.Cream, 40f, "Disc").Stretch();
            disc.raycastTarget = true;
            var text = Label(root, glyph, 56, Theme.Brown, true, TextAnchor.MiddleCenter, "Glyph").Stretch();
            text.rectTransform.SetRect(r => r.offsetMin = new Vector2(0, 4));
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            var btn = root.gameObject.GetOrAdd<UiButton>();
            btn.Target = disc;
            btn.ClearClicked();
            if (onClick != null) btn.Clicked += onClick;
            return btn;
        }

        /// <summary>Makes any graphic tappable.</summary>
        public static UiButton Tappable(this Graphic g, Action onClick, bool silent = false)
        {
            g.raycastTarget = true;
            var btn = g.gameObject.GetOrAdd<UiButton>();
            btn.Target = g;
            btn.Silent = silent;
            btn.ClearClicked();
            if (onClick != null) btn.Clicked += onClick;
            return btn;
        }

        // ── Panels ─────────────────────────────────────────────────────────
        /// <summary>Royal 3D panel: teal gradient, gold stroke, radius 46.</summary>
        public static RoyalFrame Panel(Transform parent, FrameStyle style = FrameStyle.Teal, string name = "Panel")
        {
            var f = Frame(parent, style, 46f, name);
            f.raycastTarget = true;
            return f;
        }

        /// <summary>Crimson title ribbon (Figma ribbon_title).</summary>
        public static RectTransform Ribbon(Transform parent, string text, int size = 50)
        {
            var root = Node(parent, "Ribbon");
            Frame(root, FrameStyle.Ribbon, 50f, "Band").Stretch();
            var t = Title(root, text, size, Theme.Ivory, Theme.CrimsonBottom).Stretch();
            t.rectTransform.SetRect(r => r.offsetMin = new Vector2(0, 4));
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            return root;
        }

        /// <summary>Currency pill from the lobby: deep teal, 2px gold stroke, icon, amount and a green plus.</summary>
        public static Text CurrencyPill(Transform parent, string icon, string amount, Action onPlus, out RectTransform root)
        {
            root = Node(parent, "Pill_" + icon);
            var bg = Frame(root, FrameStyle.TealDeep, 46f, "Bg", 2f).Stretch();
            bg.raycastTarget = onPlus != null;
            if (onPlus != null) bg.Tappable(onPlus);
            var ic = Image(root, Sprites.Icon(icon), null, "Icon");
            ic.rectTransform.SetRect(r =>
            {
                r.anchorMin = r.anchorMax = new Vector2(0f, 0.5f);
                r.sizeDelta = new Vector2(62, 62);
                r.anchoredPosition = new Vector2(49, 0);
            });
            var text = Label(root, amount, 32, Theme.Ivory, false, TextAnchor.MiddleLeft, "Amount").Stretch();
            text.rectTransform.SetRect(r =>
            {
                r.offsetMin = new Vector2(94, 0);
                r.offsetMax = new Vector2(onPlus != null ? -40 : -12, 0);
            });
            if (onPlus != null)
            {
                var plus = Label(root, "+", 40, Theme.Hex("83F05B"), false, TextAnchor.MiddleCenter, "Plus");
                plus.rectTransform.SetRect(prt =>
                {
                    prt.anchorMin = prt.anchorMax = new Vector2(1f, 0.5f);
                    prt.sizeDelta = new Vector2(30, 50);
                    prt.anchoredPosition = new Vector2(-28, 2);
                });
            }
            return text;
        }

        /// <summary>Red count badge with a gold ring (Figma "badge").</summary>
        public static RectTransform Badge(Transform parent, string text, string name = "Badge")
        {
            var root = Node(parent, name);
            Skin.Frame(root, "lobby_badge", "Bg");
            Skin.Text(root, text, 26, Theme.Ivory, TMPro.TextAlignmentOptions.Center, "Count").Stretch();
            return root;
        }

        /// <summary>
        /// The "opens a list" arrow just after a button's label. Call again after changing the label.
        /// The fonts have no down arrow, so this is a turned "\u2039".
        /// </summary>
        public static void DropArrow(this UiButton button, float width)
        {
            var arrow = Label(button.transform, "\u2039", 46, button.Label.color, true, TextAnchor.MiddleCenter, "Arrow");
            var rt = arrow.rectTransform;
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = new Vector2(50, 50);
            rt.anchoredPosition = new Vector2(Mathf.Min(button.Label.preferredWidth / 2f + 46f, width / 2f - 40f), 0f);
            rt.localEulerAngles = new Vector3(0, 0, 90);
        }

        /// <summary>Round avatar picture with no frame ring (the lobby top bar).</summary>
        public static RectTransform AvatarCircle(Transform parent, Sprite avatar, string name = "Avatar")
        {
            var root = Node(parent, name);
            var mask = Image(root, Sprites.Circle, Theme.TealDeep, "Mask").Stretch();
            mask.gameObject.GetOrAdd<Mask>().showMaskGraphic = true;
            var pic = Image(mask.transform, avatar, null, "Picture").Stretch();
            SetImageStyle(pic, UnityEngine.UI.Image.Type.Simple, false);
            return root;
        }

        private static readonly Dictionary<string, (string color, bool square)> AvatarFrames = new Dictionary<string, (string, bool)>
        {
            ["frame_gold"] = ("F5C542", false),
            ["frame_ruby"] = ("C8102E", true),
            ["frame_emerald"] = ("35B44A", false),
            ["frame_sapphire"] = ("2C7BE8", true),
            ["frame_amethyst"] = ("8A48E8", false),
            ["frame_ivory"] = ("FFF6DF", true),
        };

        /// <summary>One of the six avatar frames (Figma 10.2): a coloured ring or rounded square.</summary>
        public static RoyalFrame AvatarFrame(Transform parent, string frameId, float size, float stroke, string name)
        {
            if (!AvatarFrames.TryGetValue(frameId ?? "", out var look)) look = AvatarFrames["frame_gold"];
            var f = Frame(parent, FrameStyle.GameTeal, look.square ? size * 0.25f : 999f, name, stroke);
            f.StrokeColor = Theme.Hex(look.color);
            return f;
        }

        /// <summary>A round avatar inside the frame its player chose.</summary>
        public static RectTransform FramedAvatar(Transform parent, Sprite avatar, string frameId, float size, float stroke, string name = "Avatar")
        {
            var root = Node(parent, name);
            AvatarFrame(root, frameId, size, stroke, "Ring").Stretch();
            AvatarCircle(root, avatar, "Picture").Stretch(stroke);
            return root;
        }

        /// <summary>Frame style of a seat colour (Figma Sun / Leaf / Star / Moon).</summary>
        public static FrameStyle SeatStyle(RoyalLudo.Core.PlayerColor c) => c switch
        {
            RoyalLudo.Core.PlayerColor.Green => FrameStyle.SeatGreen,
            RoyalLudo.Core.PlayerColor.Yellow => FrameStyle.SeatYellow,
            RoyalLudo.Core.PlayerColor.Blue => FrameStyle.SeatBlue,
            _ => FrameStyle.SeatRed,
        };

        /// <summary>Avatar in a ring of its seat colour (Figma room and versus screens).</summary>
        public static RectTransform SeatAvatar(Transform parent, RoyalLudo.Core.PlayerColor color, Sprite avatar, string name = "Avatar")
        {
            var root = Node(parent, name);
            Frame(root, SeatStyle(color), 999f, "Ring").Stretch();
            AvatarCircle(root, avatar, "Picture").Stretch(6f);
            return root;
        }

        /// <summary>Round avatar inside its frame.</summary>
        public static RectTransform Avatar(Transform parent, Sprite avatar, Sprite frame, string name = "Avatar")
        {
            var root = Node(parent, name);
            var mask = Image(root, Sprites.Circle, Theme.TealDeep, "Mask").Stretch(14f);
            mask.gameObject.GetOrAdd<Mask>().showMaskGraphic = true;
            var pic = Image(mask.transform, avatar, null, "Picture").Stretch(-4f);
            SetImageStyle(pic, UnityEngine.UI.Image.Type.Simple, false);
            var fr = Image(root, frame, null, "Frame").Stretch();
            SetImageStyle(fr, UnityEngine.UI.Image.Type.Simple, false);
            return root;
        }

        /// <summary>Gold (or any) outline around a graphic, editable in the prefab.</summary>
        public static Outline Border(this Graphic g, Color color, float width = 2f)
        {
            var o = g.gameObject.GetOrAdd<Outline>();
            UiNode.Merge(o, "outline", () => UiNode.F(o.effectColor) + "|" + UiNode.F(o.effectDistance), () =>
            {
                o.effectColor = color;
                o.effectDistance = new Vector2(width, -width);
            });
            return o;
        }

        public static string FormatCoins(int value)
        {
            if (value >= 1_000_000) return (value / 1_000_000f).ToString(value % 1_000_000 == 0 ? "0" : "0.#") + "M";
            if (value >= 100_000) return (value / 1000) + "K";
            return value.ToString("N0");
        }
    }
}
