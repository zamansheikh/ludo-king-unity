using System.Collections.Generic;
using UnityEngine;

namespace RoyalLudo.UI
{
    /// <summary>
    /// Loads art from Resources with a cache, and generates the procedural
    /// shapes the UI kit is built from (rounded rects, circles, glows). A
    /// missing art file logs once and falls back to a placeholder.
    /// </summary>
    public static class Sprites
    {
        private static readonly Dictionary<string, Sprite> Cache = new Dictionary<string, Sprite>();
        private static readonly HashSet<string> Missing = new HashSet<string>();

        public static IReadOnlyCollection<string> MissingArt => Missing;

        public static Sprite Get(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            if (Cache.TryGetValue(path, out var s)) return s;
            s = Resources.Load<Sprite>(path);
            if (s == null)
            {
                if (Missing.Add(path) && Application.isPlaying) Debug.LogWarning($"[Sprites] Missing art: {path} (placeholder used)");
                s = Placeholder;
            }
            Cache[path] = s;
            return s;
        }

        public static bool Exists(string path) => Get(path) != Placeholder;

        public static Sprite Icon(string name) => Get("Art/Icons/icon_" + name);
        public static Sprite Avatar(int index) => Get($"Art/Avatars/avatar_{Mathf.Clamp(index, 1, 24):00}");
        public static Sprite Frame(string id) => Get("Art/Avatars/" + (string.IsNullOrEmpty(id) ? "frame_gold" : id));

        // ── Procedural shapes ──────────────────────────────────────────────
        private static Sprite _rounded;
        private static Sprite _roundedSmall;
        private static Sprite _circle;
        private static Sprite _glow;
        private static Sprite _placeholder;
        private static Sprite _white;

        /// <summary>
        /// The shape sprites are saved as assets (Resources/Art/Generated, written by the
        /// editor's bake step) so prefabs can reference them. If an asset is missing they
        /// are generated in memory instead.
        /// </summary>
        public const string GeneratedFolder = "Art/Generated/";

        /// <summary>White rounded rect, 9-sliced, radius 36.</summary>
        public static Sprite Rounded => _rounded != null ? _rounded : (_rounded = LoadOr("ui_rounded", () => MakeRounded(128, 36)));

        /// <summary>White rounded rect, 9-sliced, radius 18.</summary>
        public static Sprite RoundedSmall => _roundedSmall != null ? _roundedSmall : (_roundedSmall = LoadOr("ui_rounded_small", () => MakeRounded(64, 18)));

        public static Sprite Circle => _circle != null ? _circle : (_circle = LoadOr("ui_circle", () => MakeCircle(128, false)));

        /// <summary>Soft radial glow, white centre fading to transparent.</summary>
        public static Sprite Glow => _glow != null ? _glow : (_glow = LoadOr("ui_glow", () => MakeCircle(128, true)));

        public static Sprite White => _white != null ? _white : (_white = LoadOr("ui_white", MakeWhite));

        public static Sprite Placeholder => _placeholder != null ? _placeholder : (_placeholder = LoadOr("ui_placeholder", MakePlaceholder));

        /// <summary>Forget loaded sprites (after the editor writes the shape assets).</summary>
        public static void ResetCache()
        {
            Cache.Clear();
            _rounded = _roundedSmall = _circle = _glow = _white = _placeholder = null;
        }

        private static Sprite LoadOr(string name, System.Func<Sprite> make)
        {
            var s = Resources.Load<Sprite>(GeneratedFolder + name);
            if (s != null) return s;
            s = make();
            s.name = name;
            return s;
        }

        /// <summary>Generated shape textures by asset name, for the editor to save as PNGs.</summary>
        public static System.Collections.Generic.IEnumerable<(string name, Texture2D texture, int border)> GenerateShapes()
        {
            yield return ("ui_rounded", MakeRounded(128, 36).texture, 38);
            yield return ("ui_rounded_small", MakeRounded(64, 18).texture, 20);
            yield return ("ui_circle", MakeCircle(128, false).texture, 0);
            yield return ("ui_glow", MakeCircle(128, true).texture, 0);
            yield return ("ui_white", MakeWhite().texture, 0);
            yield return ("ui_placeholder", MakePlaceholder().texture, 0);
        }

        private static Sprite MakeRounded(int size, int radius)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, name = "Rounded" };
            var px = new Color32[size * size];
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                var a = RoundedAlpha(x + 0.5f, y + 0.5f, size, radius);
                px[y * size + x] = new Color32(255, 255, 255, (byte)(a * 255));
            }
            tex.SetPixels32(px);
            tex.Apply(false, false);
            var b = radius + 2;
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(b, b, b, b));
        }

        private static float RoundedAlpha(float x, float y, int size, int r)
        {
            var cx = Mathf.Clamp(x, r, size - r);
            var cy = Mathf.Clamp(y, r, size - r);
            var d = Vector2.Distance(new Vector2(x, y), new Vector2(cx, cy));
            return Mathf.Clamp01(r - d + 0.5f);
        }

        private static Sprite MakeCircle(int size, bool soft)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, name = soft ? "Glow" : "Circle" };
            var px = new Color32[size * size];
            var c = size / 2f;
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                var d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(c, c));
                float a;
                if (soft)
                {
                    var t = Mathf.Clamp01(d / c);
                    a = Mathf.Pow(1f - t, 2f);
                }
                else
                {
                    a = Mathf.Clamp01(c - d + 0.5f);
                }
                px[y * size + x] = new Color32(255, 255, 255, (byte)(a * 255));
            }
            tex.SetPixels32(px);
            tex.Apply(false, false);
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
        }

        private static Sprite MakeWhite()
        {
            var tex = new Texture2D(4, 4, TextureFormat.RGBA32, false) { name = "White" };
            var px = new Color32[16];
            for (var i = 0; i < 16; i++) px[i] = new Color32(255, 255, 255, 255);
            tex.SetPixels32(px);
            tex.Apply(false, false);
            return Sprite.Create(tex, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f), 100f);
        }

        private static Sprite MakePlaceholder()
        {
            const int size = 64;
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { name = "Placeholder" };
            var px = new Color32[size * size];
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                var check = ((x / 8) + (y / 8)) % 2 == 0;
                var a = RoundedAlpha(x + 0.5f, y + 0.5f, size, 12);
                px[y * size + x] = check
                    ? new Color32(245, 197, 66, (byte)(a * 255))
                    : new Color32(14, 77, 79, (byte)(a * 255));
            }
            tex.SetPixels32(px);
            tex.Apply(false, false);
            return Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
        }

        /// <summary>Cut equal frames out of a horizontal strip sprite.</summary>
        public static Sprite[] SliceStrip(string path, int frames)
        {
            var strip = Get(path);
            if (strip == null || strip == Placeholder) return null;
            var r = strip.rect;
            var w = r.width / frames;
            var result = new Sprite[frames];
            for (var i = 0; i < frames; i++)
                result[i] = Sprite.Create(strip.texture, new Rect(r.x + i * w, r.y, w, r.height), new Vector2(0.5f, 0.5f), 100f);
            return result;
        }
    }
}
