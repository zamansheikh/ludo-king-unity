using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>The colour presets of the Royal 3D style guide.</summary>
    public enum FrameStyle
    {
        Custom,
        Teal,
        TealDeep,
        Green,
        Ivory,
        Cream,
        Crimson,
        Danger,
        Purple,
        Blue,
        Disabled,
        ModeYellow,
        ModeGreen,
        ModePurple,
        ModeRed,
        Gold,
        Ribbon,
        Badge,
        // The gameplay and system-dialog look: four evenly spaced gradient stops.
        GameTeal,
        GameGreen,
        GameRed,
        GameWhite,
        GameBlue,
        GameMenu,
        GamePurple,
        /// <summary>The big content panel behind setup screens (stroke 7, radius 48).</summary>
        GameSheet,
        GameGold,
        GameDisabled,
        SeatRed,
        SeatGreen,
        SeatYellow,
        SeatBlue,
        PodiumGold,
        PodiumSilver,
        PodiumBronze,
    }

    /// <summary>
    /// The Royal 3D frame from the Figma style guide, drawn as a mesh so it stays
    /// crisp at any size: a rounded rectangle with a vertical gradient, an inside
    /// gold stroke, a soft top highlight, an optional dark lip at the bottom and a
    /// drop shadow. Every value is editable in the Inspector.
    /// </summary>
    [ExecuteAlways]
    [RequireComponent(typeof(CanvasRenderer))]
    [AddComponentMenu("Royal Ludo/Royal Frame")]
    public sealed class RoyalFrame : MaskableGraphic
    {
        [Tooltip("Pick a preset from the style guide, or Custom to use the colours below.")]
        [SerializeField] private FrameStyle style = FrameStyle.Teal;
        [SerializeField] private Color top = Theme.Hex("0E4D4F");
        [SerializeField] private Color bottom = Theme.Hex("063337");
        [Tooltip("Where the gradient starts to darken, from the top (0-1).")]
        [SerializeField, Range(0f, 1f)] private float gradientStart = 0.34f;
        [Tooltip("Optional extra stops: when set, these colours run top to bottom, evenly spaced, instead of Top/Bottom.")]
        [SerializeField] private Color[] stops = new Color[0];
        /// <summary>Where each stop sits, 0 (top) to 1 (bottom). Empty means evenly spaced.</summary>
        [SerializeField] private float[] stopPositions = new float[0];

        [SerializeField] private float radius = 40f;
        [SerializeField] private Color strokeColor = Theme.Hex("F5C542");
        [SerializeField] private float strokeWidth = 4f;

        [SerializeField] private bool highlight = true;
        [SerializeField] private bool lip;
        [SerializeField] private bool shadow = true;
        [SerializeField] private Vector2 shadowOffset = new Vector2(0f, -8f);
        [SerializeField] private Color shadowColor = new Color(0f, 0.086f, 0.082f, 0.88f);
        [SerializeField] private float shadowSoftness = 4f;

        private const int CornerSegments = 10;
        private static readonly List<Vector2> Outline = new List<Vector2>();
        private static readonly List<Vector2> Normals = new List<Vector2>();

        public FrameStyle Style
        {
            get => style;
            set
            {
                style = value;
                ApplyStyle();
                SetVerticesDirty();
            }
        }

        public float Radius
        {
            get => radius;
            set { radius = value; SetVerticesDirty(); }
        }

        public float StrokeWidth
        {
            get => strokeWidth;
            set { strokeWidth = value; SetVerticesDirty(); }
        }

        public Color StrokeColor
        {
            get => strokeColor;
            set { strokeColor = value; SetVerticesDirty(); }
        }

        public bool Lip
        {
            get => lip;
            set { lip = value; SetVerticesDirty(); }
        }

        public bool Shadow
        {
            get => shadow;
            set { shadow = value; SetVerticesDirty(); }
        }

        public bool Highlight
        {
            get => highlight;
            set { highlight = value; SetVerticesDirty(); }
        }

        /// <summary>Shadow offset; a pressed button drops it to zero.</summary>
        public Vector2 ShadowOffset
        {
            get => shadowOffset;
            set { shadowOffset = value; SetVerticesDirty(); }
        }

        public void SetColors(Color topColor, Color bottomColor, float start = 0.34f)
        {
            style = FrameStyle.Custom;
            top = topColor;
            bottom = bottomColor;
            gradientStart = start;
            stops = new Color[0];
            SetVerticesDirty();
        }

        /// <summary>Evenly spaced gradient stops for a custom look, or null for the preset stops.</summary>
        public static Color[] Stops(FrameStyle s) => s switch
        {
            FrameStyle.GameTeal => new[] { Theme.Hex("0C474B"), Theme.Hex("093639"), Theme.Hex("072A2C"), Theme.Hex("051E1F") },
            FrameStyle.GameGreen => new[] { Theme.Hex("45F854"), Theme.Hex("34BC40"), Theme.Hex("299332"), Theme.Hex("1D6723") },
            FrameStyle.GameRed => new[] { Theme.Hex("FF153D"), Theme.Hex("C8102E"), Theme.Hex("9C0C24"), Theme.Hex("6E0919") },
            FrameStyle.GameWhite => new[] { Theme.Hex("FFFFFF"), Theme.Hex("FFF6E0"), Theme.Hex("C7C0AF"), Theme.Hex("8C877B") },
            FrameStyle.GameBlue => new[] { Theme.Hex("30A4FF"), Theme.Hex("247CEC"), Theme.Hex("1C61B8"), Theme.Hex("144482") },
            FrameStyle.GameMenu => new[] { Theme.Hex("1D8185"), Theme.Hex("166265"), Theme.Hex("114C4F"), Theme.Hex("0C3638") },
            FrameStyle.GamePurple => new[] { Theme.Hex("C15BFF"), Theme.Hex("9245EF"), Theme.Hex("7236BA"), Theme.Hex("502683") },
            FrameStyle.GameGold => new[] { Theme.Hex("FFFF57"), Theme.Hex("F5C542"), Theme.Hex("BF9A33"), Theme.Hex("876C24") },
            FrameStyle.GameDisabled => new[] { Theme.Hex("9EBEC5"), Theme.Hex("789095"), Theme.Hex("5E7074"), Theme.Hex("424F52") },
            FrameStyle.SeatRed => new[] { Theme.Hex("FF4B46"), Theme.Hex("E53935"), Theme.Hex("B32C29"), Theme.Hex("7E1F1D") },
            FrameStyle.SeatGreen => new[] { Theme.Hex("58D35E"), Theme.Hex("43A047"), Theme.Hex("347D37"), Theme.Hex("255827") },
            FrameStyle.SeatYellow => new[] { Theme.Hex("FFFF46"), Theme.Hex("FDD835"), Theme.Hex("C5A829"), Theme.Hex("8B771D") },
            FrameStyle.SeatBlue => new[] { Theme.Hex("28B4FF"), Theme.Hex("1E88E5"), Theme.Hex("176AB3"), Theme.Hex("114B7E") },
            FrameStyle.PodiumGold => new[] { Theme.Hex("FFC530"), Theme.Hex("CF9524"), Theme.Hex("A1741C"), Theme.Hex("725214") },
            FrameStyle.PodiumSilver => new[] { Theme.Hex("ACBACE"), Theme.Hex("828D9C"), Theme.Hex("656E7A"), Theme.Hex("484E56") },
            FrameStyle.PodiumBronze => new[] { Theme.Hex("D77D42"), Theme.Hex("A35F32"), Theme.Hex("7F4A27"), Theme.Hex("5A341C") },
            FrameStyle.GameSheet => new[] { Theme.Hex("157475"), Theme.Hex("105859"), Theme.Hex("0C4545"), Theme.Hex("093031") },
            _ => null,
        };

        /// <summary>Top and bottom gradient colours of a preset.</summary>
        public static (Color top, Color bottom, float start) Colors(FrameStyle s) => s switch
        {
            FrameStyle.Teal => (Theme.Hex("0E4D4F"), Theme.Hex("063337"), 0.34f),
            FrameStyle.TealDeep => (Theme.Hex("063337"), Theme.Hex("021F28"), 0.34f),
            FrameStyle.Green => (Theme.Hex("3CC23C"), Theme.Hex("157515"), 0.34f),
            FrameStyle.Ivory => (Theme.Hex("FFF6E0"), Theme.Hex("EDCA90"), 0.34f),
            FrameStyle.Cream => (Theme.Hex("FFF6E0"), Theme.Hex("F1CA8C"), 0.34f),
            FrameStyle.Crimson => (Theme.Hex("C8102E"), Theme.Hex("8E0B21"), 0.34f),
            FrameStyle.Danger => (Theme.Hex("E8413B"), Theme.Hex("A8201C"), 0.34f),
            FrameStyle.Purple => (Theme.Hex("9B4DFF"), Theme.Hex("5E22C2"), 0.34f),
            FrameStyle.Blue => (Theme.Hex("2F8CFF"), Theme.Hex("1752C9"), 0.34f),
            FrameStyle.Disabled => (Theme.Hex("9DA5AA"), Theme.Hex("56636A"), 0.34f),
            FrameStyle.ModeYellow => (Theme.Hex("FFE25B"), Theme.Hex("EE8A00"), 0f),
            FrameStyle.ModeGreen => (Theme.Hex("6DD84D"), Theme.Hex("12812F"), 0f),
            FrameStyle.ModePurple => (Theme.Hex("BF80FF"), Theme.Hex("6225AD"), 0f),
            FrameStyle.ModeRed => (Theme.Hex("FF6A6A"), Theme.Hex("A3142C"), 0f),
            FrameStyle.Gold => (Theme.Hex("FFE08A"), Theme.Hex("E0A526"), 0.34f),
            FrameStyle.Ribbon => (Theme.Hex("E5273D"), Theme.Hex("890922"), 0.34f),
            FrameStyle.Badge => (Theme.Hex("FF4C38"), Theme.Hex("C8102E"), 0.34f),
            _ => (Theme.Hex("0E4D4F"), Theme.Hex("063337"), 0.34f),
        };

        /// <summary>Stop positions shared by every 4-stop Figma game preset.</summary>
        private static readonly float[] GameStopPositions = { 0f, 0.12f, 0.90f, 1f };

        private void ApplyStyle()
        {
            if (style == FrameStyle.Custom) return;
            var multi = Stops(style);
            if (multi != null)
            {
                // Figma game frames: no inner highlight, a light soft drop shadow.
                stops = multi;
                stopPositions = GameStopPositions;
                top = multi[0];
                bottom = multi[multi.Length - 1];
                highlight = false;
                shadowColor = new Color(0f, 0f, 0f, 0.34f);
                shadowOffset = new Vector2(0f, -6f);
                shadowSoftness = 7f;
                return;
            }
            // Figma lobby frames: white inner shadow on top, dark tight drop shadow.
            stops = new Color[0];
            stopPositions = new float[0];
            highlight = true;
            shadowColor = new Color(0f, 0.086f, 0.082f, 0.88f);
            shadowOffset = new Vector2(0f, -8f);
            shadowSoftness = 4f;
            var c = Colors(style);
            top = c.top;
            bottom = c.bottom;
            gradientStart = c.start;
        }

#if UNITY_EDITOR
        protected override void OnValidate()
        {
            ApplyStyle();
            base.OnValidate();
        }
#endif

        private Color GradientAt(float t)
        {
            // t: 0 at the top edge, 1 at the bottom edge.
            if (stops != null && stops.Length > 1 && stopPositions != null && stopPositions.Length == stops.Length)
            {
                t = Mathf.Clamp01(t);
                for (var k = 0; k < stops.Length - 1; k++)
                {
                    if (t > stopPositions[k + 1] && k < stops.Length - 2) continue;
                    var span = Mathf.Max(0.0001f, stopPositions[k + 1] - stopPositions[k]);
                    return Color.Lerp(stops[k], stops[k + 1], (t - stopPositions[k]) / span);
                }
            }
            if (stops != null && stops.Length > 1)
            {
                var f = Mathf.Clamp01(t) * (stops.Length - 1);
                var i = Mathf.Min(stops.Length - 2, Mathf.FloorToInt(f));
                return Color.Lerp(stops[i], stops[i + 1], f - i);
            }
            if (t <= gradientStart) return top;
            return Color.Lerp(top, bottom, (t - gradientStart) / Mathf.Max(0.0001f, 1f - gradientStart));
        }

        protected override void OnPopulateMesh(VertexHelper vh)
        {
            vh.Clear();
            var rect = GetPixelAdjustedRect();
            if (rect.width <= 0f || rect.height <= 0f) return;
            var r = Mathf.Clamp(radius, 0f, Mathf.Min(rect.width, rect.height) / 2f);
            var tint = color;

            if (shadow && shadowColor.a > 0f)
            {
                var sr = new Rect(rect.position + shadowOffset, rect.size);
                var feather = Mathf.Max(1f, shadowSoftness);
                BuildOutline(sr, r, -feather * 0.5f);
                var inner = new List<Vector2>(Outline);
                BuildOutline(sr, r, feather * 0.5f);
                FillPolygon(vh, inner, Mul(shadowColor, tint));
                Ring(vh, inner, Outline, Mul(shadowColor, tint), Mul(Clear(shadowColor), tint));
            }

            var sw = Mathf.Clamp(strokeWidth, 0f, r > 0 ? r : Mathf.Min(rect.width, rect.height) / 2f);
            if (sw > 0f && strokeColor.a > 0f)
            {
                BuildOutline(rect, r, 0f);
                var edge = new List<Vector2>(Outline);
                BuildOutline(rect, r, 1f);
                FillPolygon(vh, edge, Mul(strokeColor, tint));
                Ring(vh, edge, Outline, Mul(strokeColor, tint), Mul(Clear(strokeColor), tint));
            }

            var inset = new Rect(rect.x + sw, rect.y + sw, rect.width - sw * 2f, rect.height - sw * 2f);
            if (inset.width <= 0f || inset.height <= 0f) return;
            var ir = Mathf.Max(0f, r - sw);
            FillGradient(vh, inset, ir, tint, rect);

            // Soft edge between fill and stroke, or the outside when there is no stroke.
            BuildOutline(inset, ir, 0f);
            var fillEdge = new List<Vector2>(Outline);
            var fillNormals = new List<Vector2>(Normals);
            BuildOutline(inset, ir, 1f);
            RingGradient(vh, fillEdge, Outline, rect, tint);

            if (lip)
            {
                // Hard dark band along the bottom inside edge.
                BuildOutline(inset, ir, -8f);
                BandByNormal(vh, fillEdge, Outline, fillNormals, new Color(0.1f, 0.02f, 0.01f, 0.35f), tint, false);
            }

            if (highlight)
            {
                // Figma inner shadow (white 43%, y 5, blur 6): a thin glow from the outer edge,
                // over the stroke, gone about 9 px in. Alpha is lower than Figma's because the
                // project blends in linear space, which brightens white over dark colours.
                BuildOutline(rect, r, 0f);
                var outerEdge = new List<Vector2>(Outline);
                var outerNormals = new List<Vector2>(Normals);
                BuildOutline(rect, r, -9f);
                BandByNormal(vh, outerEdge, Outline, outerNormals, new Color(1f, 1f, 1f, 0.18f), tint, true);
            }
        }

        private static Color Clear(Color c) => new Color(c.r, c.g, c.b, 0f);

        private static Color Mul(Color a, Color b) => new Color(a.r * b.r, a.g * b.g, a.b * b.b, a.a * b.a);

        /// <summary>Rounded-rect outline, counter-clockwise, grown outward by <paramref name="grow"/>.</summary>
        private static void BuildOutline(Rect rect, float r, float grow)
        {
            Outline.Clear();
            Normals.Clear();
            var rr = Mathf.Max(0f, r + grow);
            var corners = new[]
            {
                new Vector2(rect.xMax - r, rect.yMin + r), // bottom right
                new Vector2(rect.xMax - r, rect.yMax - r), // top right
                new Vector2(rect.xMin + r, rect.yMax - r), // top left
                new Vector2(rect.xMin + r, rect.yMin + r), // bottom left
            };
            var startAngles = new[] { -90f, 0f, 90f, 180f };
            for (var c = 0; c < 4; c++)
            {
                for (var i = 0; i <= CornerSegments; i++)
                {
                    var a = (startAngles[c] + 90f * i / CornerSegments) * Mathf.Deg2Rad;
                    var n = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                    Outline.Add(corners[c] + n * rr);
                    Normals.Add(n);
                }
            }
        }

        private static void FillPolygon(VertexHelper vh, List<Vector2> poly, Color c)
        {
            var start = vh.currentVertCount;
            var center = Vector2.zero;
            foreach (var p in poly) center += p;
            center /= poly.Count;
            vh.AddVert(center, c, Vector4.zero);
            foreach (var p in poly) vh.AddVert(p, c, Vector4.zero);
            for (var i = 0; i < poly.Count; i++)
                vh.AddTriangle(start, start + 1 + i, start + 1 + (i + 1) % poly.Count);
        }

        private static void Ring(VertexHelper vh, List<Vector2> inner, List<Vector2> outer, Color ci, Color co)
        {
            var start = vh.currentVertCount;
            var n = inner.Count;
            for (var i = 0; i < n; i++)
            {
                vh.AddVert(inner[i], ci, Vector4.zero);
                vh.AddVert(outer[i], co, Vector4.zero);
            }
            for (var i = 0; i < n; i++)
            {
                var a = start + i * 2;
                var b = start + ((i + 1) % n) * 2;
                vh.AddTriangle(a, a + 1, b + 1);
                vh.AddTriangle(a, b + 1, b);
            }
        }

        private void RingGradient(VertexHelper vh, List<Vector2> inner, List<Vector2> outer, Rect frame, Color tint)
        {
            var start = vh.currentVertCount;
            var n = inner.Count;
            for (var i = 0; i < n; i++)
            {
                var c = Mul(GradientAt(1f - (inner[i].y - frame.yMin) / frame.height), tint);
                vh.AddVert(inner[i], c, Vector4.zero);
                vh.AddVert(outer[i], Clear(c), Vector4.zero);
            }
            for (var i = 0; i < n; i++)
            {
                var a = start + i * 2;
                var b = start + ((i + 1) % n) * 2;
                vh.AddTriangle(a, a + 1, b + 1);
                vh.AddTriangle(a, b + 1, b);
            }
        }

        /// <summary>A band inside the edge, strongest where the edge faces up (or down).</summary>
        private static void BandByNormal(VertexHelper vh, List<Vector2> edge, List<Vector2> inside, List<Vector2> normals, Color c, Color tint, bool up)
        {
            var start = vh.currentVertCount;
            var n = edge.Count;
            for (var i = 0; i < n; i++)
            {
                var w = up ? Mathf.Clamp01(normals[i].y) : Mathf.Clamp01(-normals[i].y);
                var ce = new Color(c.r, c.g, c.b, c.a * w);
                vh.AddVert(edge[i], Mul(ce, tint), Vector4.zero);
                vh.AddVert(inside[i], Mul(up ? Clear(ce) : ce, tint), Vector4.zero);
            }
            for (var i = 0; i < n; i++)
            {
                var a = start + i * 2;
                var b = start + ((i + 1) % n) * 2;
                vh.AddTriangle(a, a + 1, b + 1);
                vh.AddTriangle(a, b + 1, b);
            }
        }

        /// <summary>Fills the rounded rect in horizontal strips so the gradient is exact.</summary>
        private void FillGradient(VertexHelper vh, Rect rect, float r, Color tint, Rect frame)
        {
            var ys = new List<float>();
            for (var i = 0; i <= CornerSegments; i++)
            {
                var a = Mathf.PI / 2f * i / CornerSegments;
                ys.Add(rect.yMin + r - Mathf.Sin(a) * r);
                ys.Add(rect.yMax - r + Mathf.Sin(a) * r);
            }
            ys.Add(frame.yMax - gradientStart * frame.height);
            if (stops != null && stops.Length > 2)
                for (var k = 1; k < stops.Length - 1; k++)
                {
                    var pos = stopPositions != null && stopPositions.Length == stops.Length ? stopPositions[k] : k / (stops.Length - 1f);
                    ys.Add(frame.yMax - frame.height * pos);
                }
            ys.Sort();

            float HalfWidthAt(float y)
            {
                var dy = 0f;
                if (y < rect.yMin + r) dy = rect.yMin + r - y;
                else if (y > rect.yMax - r) dy = y - (rect.yMax - r);
                var inset = r - Mathf.Sqrt(Mathf.Max(0f, r * r - dy * dy));
                return rect.width / 2f - inset;
            }

            var cx = rect.center.x;
            float? prev = null;
            foreach (var raw in ys)
            {
                var y = Mathf.Clamp(raw, rect.yMin, rect.yMax);
                if (prev.HasValue && Mathf.Abs(y - prev.Value) < 0.01f) continue;
                if (prev.HasValue)
                {
                    var y0 = prev.Value;
                    var h0 = HalfWidthAt(y0);
                    var h1 = HalfWidthAt(y);
                    var c0 = Mul(GradientAt(1f - (y0 - frame.yMin) / frame.height), tint);
                    var c1 = Mul(GradientAt(1f - (y - frame.yMin) / frame.height), tint);
                    var s = vh.currentVertCount;
                    vh.AddVert(new Vector2(cx - h0, y0), c0, Vector4.zero);
                    vh.AddVert(new Vector2(cx + h0, y0), c0, Vector4.zero);
                    vh.AddVert(new Vector2(cx + h1, y), c1, Vector4.zero);
                    vh.AddVert(new Vector2(cx - h1, y), c1, Vector4.zero);
                    vh.AddTriangle(s, s + 1, s + 2);
                    vh.AddTriangle(s, s + 2, s + 3);
                }
                prev = y;
            }
        }
    }
}
