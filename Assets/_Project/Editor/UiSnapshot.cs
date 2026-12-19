using System.IO;
using RoyalLudo.UI;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.EditorTools
{
    /// <summary>
    /// Renders UI prefabs to PNG at the stage size (1080x1440), so screens can be
    /// compared with the design without entering Play mode.
    /// </summary>
    public static class UiSnapshot
    {
        private const int Layer = 31;

        [MenuItem("Royal Ludo/Snapshot UI Prefabs", priority = 21)]
        public static void SnapshotAll()
        {
            var dir = Path.GetFullPath("Temp/UiSnapshots");
            Directory.CreateDirectory(dir);
            foreach (var guid in AssetDatabase.FindAssets("t:Prefab", new[] { UiPrefabBaker.PrefabRoot }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                Render(path, Path.Combine(dir, Path.GetFileNameWithoutExtension(path) + ".png"));
            }
            Debug.Log($"[UiSnapshot] Wrote snapshots to {dir}");
        }

        /// <summary>Renders one prefab to a PNG file. Returns false if it could not be loaded.</summary>
        public static bool Render(string prefabPath, string outFile, float scale = 0.5f)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
            if (prefab == null) return false;

            var w = Mathf.RoundToInt(Theme.StageWidth * scale);
            var h = Mathf.RoundToInt(Theme.StageHeight * scale);
            var rt = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };

            var camGo = new GameObject("SnapshotCamera") { hideFlags = HideFlags.HideAndDontSave };
            var cam = camGo.AddComponent<Camera>();
            cam.orthographic = true;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.1f, 0.1f, 0.12f, 1f);
            cam.cullingMask = 1 << Layer;
            cam.targetTexture = rt;
            cam.transform.position = new Vector3(0, 0, -100);

            var canvasGo = new GameObject("SnapshotCanvas", typeof(RectTransform)) { hideFlags = HideFlags.HideAndDontSave };
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceCamera;
            canvas.worldCamera = cam;
            canvas.planeDistance = 10;
            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(Theme.StageWidth, Theme.StageHeight);
            scaler.matchWidthOrHeight = 0.5f;

            var instance = (GameObject)Object.Instantiate(prefab, canvasGo.transform, false);
            foreach (var t in instance.GetComponentsInChildren<Transform>(true)) t.gameObject.layer = Layer;
            canvasGo.layer = Layer;
            var cg = instance.GetComponent<CanvasGroup>();
            if (cg != null) cg.alpha = 1f;

            Canvas.ForceUpdateCanvases();
            cam.Render();
            Canvas.ForceUpdateCanvases();
            cam.Render();

            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;
            File.WriteAllBytes(outFile, tex.EncodeToPNG());

            Object.DestroyImmediate(tex);
            Object.DestroyImmediate(canvasGo);
            Object.DestroyImmediate(camGo);
            rt.Release();
            Object.DestroyImmediate(rt);
            return true;
        }
    }
}
