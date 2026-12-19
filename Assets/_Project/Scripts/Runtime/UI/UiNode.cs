using System;
using System.Collections.Generic;
using UnityEngine;

namespace RoyalLudo.UI
{
    /// <summary>
    /// Links a UI object in a screen prefab to the code that builds it.
    ///
    /// Screens are built by code (see <see cref="Ui"/>), and each screen is also
    /// baked into a prefab you can edit in the Unity editor. When a screen opens,
    /// its prefab is instantiated and the same build code runs again: instead of
    /// creating objects, it adopts the matching ones from the prefab by
    /// <see cref="Key"/> (the object's original name plus its index).
    ///
    /// For every property the code sets (layout, sprite, colour, text, font),
    /// the value last written by code is remembered here. When the prefab's
    /// value still matches it, code keeps control, so live values such as coin
    /// counts and avatars update. When you have changed it in the editor, your
    /// value wins and code leaves that property alone.
    ///
    /// Objects you add to a prefab yourself have no UiNode and are never
    /// touched. Objects the code no longer asks for are hidden at runtime.
    /// </summary>
    [DisallowMultipleComponent]
    [AddComponentMenu("Royal Ludo/UI Node")]
    public sealed class UiNode : MonoBehaviour
    {
        [SerializeField, Tooltip("Original name#index the build code looks this object up by. Renaming the object is safe.")]
        private string key;

        [SerializeField, HideInInspector] private List<string> props = new List<string>();
        [SerializeField, HideInInspector] private List<string> values = new List<string>();

        [NonSerialized] private bool _claimed;
        [NonSerialized] private bool _sweptHidden;
        [NonSerialized] private Dictionary<string, int> _counters;
        [NonSerialized] private HashSet<string> _checked;
        [NonSerialized] private HashSet<string> _locked;

        private static readonly List<Transform> PendingSweeps = new List<Transform>();

        public string Key => key;
        public bool Claimed => _claimed;

        /// <summary>The node on <paramref name="c"/>'s object, added if missing.</summary>
        public static UiNode Of(Component c)
        {
            var n = c.GetComponent<UiNode>();
            return n != null ? n : c.gameObject.AddComponent<UiNode>();
        }

        internal void Init(string nodeKey) => key = nodeKey;

        /// <summary>Next index for a child named <paramref name="name"/> in the current build pass.</summary>
        internal int NextIndex(string name)
        {
            _counters ??= new Dictionary<string, int>();
            _counters.TryGetValue(name, out var i);
            _counters[name] = i + 1;
            return i;
        }

        /// <summary>Marks this node as used by the current build pass.</summary>
        internal void Claim()
        {
            _claimed = true;
            _counters?.Clear();
            if (_sweptHidden)
            {
                _sweptHidden = false;
                gameObject.SetActive(true);
            }
        }

        /// <summary>Starts a new build pass below this node: every descendant can be adopted again.</summary>
        internal void BeginPass()
        {
            _counters?.Clear();
            foreach (var n in GetComponentsInChildren<UiNode>(true))
            {
                if (n == this) continue;
                n._claimed = false;
                n._counters?.Clear();
            }
        }

        // ── Property merge ─────────────────────────────────────────────────
        /// <summary>
        /// Writes a property unless it was changed in the editor. <paramref name="read"/>
        /// returns the property's current value as a comparable string.
        /// </summary>
        public static bool Merge(Component c, string prop, Func<string> read, Action write)
        {
            var n = Of(c);
            n._checked ??= new HashSet<string>();
            n._locked ??= new HashSet<string>();
            if (n._checked.Add(prop))
            {
                var i = n.props.IndexOf(prop);
                if (i >= 0 && n.values[i] != read()) n._locked.Add(prop);
            }
            if (n._locked.Contains(prop)) return false;
            write();
            n.Store(prop, read());
            return true;
        }

        private void Store(string prop, string value)
        {
            var i = props.IndexOf(prop);
            if (i >= 0) values[i] = value;
            else
            {
                props.Add(prop);
                values.Add(value);
            }
        }

        /// <summary>Forget the editor overrides so the next bake writes code values again.</summary>
        [ContextMenu("Reset To Code Values")]
        private void ResetToCode()
        {
            props.Clear();
            values.Clear();
        }

        // ── Sweeping unused nodes ──────────────────────────────────────────
        /// <summary>Hide (play mode) or delete (bake) baked nodes the last build pass did not use.</summary>
        public static void Sweep(Transform root)
        {
            if (root == null) return;
            foreach (var n in root.GetComponentsInChildren<UiNode>(true))
            {
                if (n == null || n.transform == root || n._claimed || string.IsNullOrEmpty(n.key)) continue;
                if (Application.isPlaying)
                {
                    if (!n.gameObject.activeSelf) continue;
                    n._sweptHidden = true;
                    n.gameObject.SetActive(false);
                }
                else
                {
                    DestroyImmediate(n.gameObject);
                }
            }
        }

        internal static void ScheduleSweep(Transform root)
        {
            if (!PendingSweeps.Contains(root)) PendingSweeps.Add(root);
        }

        /// <summary>Runs the sweeps scheduled this frame. Called by the router after building.</summary>
        public static void FlushSweeps()
        {
            if (PendingSweeps.Count == 0) return;
            var list = PendingSweeps.ToArray();
            PendingSweeps.Clear();
            foreach (var t in list) Sweep(t);
        }

        // ── Value formatting ───────────────────────────────────────────────
        internal static string F(float v) => Mathf.Round(v * 100f).ToString(System.Globalization.CultureInfo.InvariantCulture);
        internal static string F(Vector2 v) => F(v.x) + "," + F(v.y);
        internal static string F(Color c) => F(c.r) + "," + F(c.g) + "," + F(c.b) + "," + F(c.a);
        internal static string F(UnityEngine.Object o) => o != null ? o.name : "-";

        internal static string RectOf(RectTransform rt) =>
            F(rt.anchorMin) + "|" + F(rt.anchorMax) + "|" + F(rt.pivot) + "|" + F(rt.anchoredPosition) + "|" + F(rt.sizeDelta);
    }
}
