using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI
{
    /// <summary>Vertical two-colour gradient applied through vertex colours.</summary>
    [RequireComponent(typeof(Graphic))]
    public sealed class UiGradient : BaseMeshEffect
    {
        public Color Top = Color.white;
        public Color Bottom = Color.gray;

        private static readonly List<UIVertex> Verts = new List<UIVertex>();

        public void Set(Color top, Color bottom)
        {
            Top = top;
            Bottom = bottom;
            if (graphic != null) graphic.SetVerticesDirty();
        }

        public override void ModifyMesh(VertexHelper vh)
        {
            if (!IsActive() || vh.currentVertCount == 0) return;
            Verts.Clear();
            vh.GetUIVertexStream(Verts);
            var min = float.MaxValue;
            var max = float.MinValue;
            foreach (var v in Verts)
            {
                if (v.position.y < min) min = v.position.y;
                if (v.position.y > max) max = v.position.y;
            }
            var h = Mathf.Max(0.001f, max - min);
            for (var i = 0; i < Verts.Count; i++)
            {
                var v = Verts[i];
                var t = (v.position.y - min) / h;
                var c = Color.Lerp(Bottom, Top, t);
                var baseColor = (Color)v.color;
                v.color = new Color(c.r * baseColor.r, c.g * baseColor.g, c.b * baseColor.b, c.a * baseColor.a);
                Verts[i] = v;
            }
            vh.Clear();
            vh.AddUIVertexTriangleStream(Verts);
        }
    }
}
