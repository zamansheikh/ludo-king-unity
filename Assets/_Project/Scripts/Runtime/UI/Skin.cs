using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>
    /// Figma-exported component art and TextMeshPro text.
    ///
    /// Skins live in Resources/Art/UI/Skins as 2x exports of the Royal 3D components
    /// (stroke, inner glow and drop shadow baked in). Each one is 100 design px wide and
    /// only its middle column stretches, so the vertical gradient matches Figma exactly
    /// at any width. Use a skin at the height it was exported for.
    /// </summary>
    public static class Skin
    {
        // The Royal 3D drop shadow reaches 4 px past each side and 12 px below.
        private const float ShadowSide = 4f;
        private const float ShadowBelow = 12f;

        private static TMP_FontAsset _body;
        private static Material _bodyShadow;

        public static TMP_FontAsset BodyFont => _body != null ? _body : (_body = Resources.Load<TMP_FontAsset>("Fonts/Fredoka-SemiBold SDF"));

        /// <summary>Fredoka with the Figma label shadow (0,3 blur 3, black 25%).</summary>
        public static Material BodyShadow => _bodyShadow != null ? _bodyShadow : (_bodyShadow = Resources.Load<Material>("Fonts/Fredoka-SemiBold SDF Shadow"));

        /// <summary>
        /// A skin filling its parent, which should be placed at the component's Figma
        /// bounds; the baked shadow hangs outside them as it does in Figma.
        /// </summary>
        public static Image Frame(Transform parent, string skin, string name = "Skin")
        {
            var img = Ui.Image(parent, Sprites.Get("Art/UI/Skins/" + skin), null, name);
            img.rectTransform.SetRect(rt =>
            {
                rt.anchorMin = Vector2.zero;
                rt.anchorMax = Vector2.one;
                rt.pivot = new Vector2(0.5f, 0.5f);
                rt.offsetMin = new Vector2(-ShadowSide, -ShadowBelow);
                rt.offsetMax = new Vector2(ShadowSide, 0f);
            });
            return img;
        }

        /// <summary>Single-line Fredoka SemiBold text, sized like Figma (font size = em height).</summary>
        public static TextMeshProUGUI Text(Transform parent, string text, float size, Color color,
            TextAlignmentOptions align = TextAlignmentOptions.Center, string name = "Label", bool shadow = false)
        {
            var rt = Ui.Node(parent, name);
            RemoveLegacy(rt.gameObject);
            var t = rt.gameObject.GetOrAdd<TextMeshProUGUI>();
            UiNode.Merge(t, "tmp", () => UiNode.F(t.font) + "," + UiNode.F(t.fontSize) + "," + t.alignment + "," + UiNode.F(t.fontSharedMaterial), () =>
            {
                t.font = BodyFont;
                if (shadow && BodyShadow != null) t.fontSharedMaterial = BodyShadow;
                t.fontSize = size;
                t.alignment = align;
                t.textWrappingMode = TextWrappingModes.NoWrap;
                t.overflowMode = TextOverflowModes.Overflow;
                t.richText = true;
            });
            UiNode.Merge(t, "text", () => t.text, () => t.text = text);
            t.SetColor(color);
            t.raycastTarget = false;
            return t;
        }

        /// <summary>Shrinks the text to fit its box, down to <paramref name="min"/>.</summary>
        public static TextMeshProUGUI Fit(this TextMeshProUGUI t, float min)
        {
            t.enableAutoSizing = true;
            t.fontSizeMin = min;
            t.fontSizeMax = t.fontSize;
            return t;
        }

        // A node adopted from an older prefab may still carry the uGUI Text it used to have.
        private static void RemoveLegacy(GameObject go)
        {
            foreach (var effect in go.GetComponents<BaseMeshEffect>()) Object.DestroyImmediate(effect);
            var legacy = go.GetComponent<UnityEngine.UI.Text>();
            if (legacy != null) Object.DestroyImmediate(legacy);
        }
    }
}
