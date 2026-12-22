using System.IO;
using System.Linq;
using RoyalLudo.App;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RoyalLudo.EditorTools
{
    /// <summary>
    /// One-click project configuration and WebGL build. Also runnable from the
    /// command line:
    ///   Unity -batchmode -quit -projectPath . -executeMethod RoyalLudo.EditorTools.ProjectSetup.ConfigureAll
    ///   Unity -batchmode -quit -projectPath . -executeMethod RoyalLudo.EditorTools.ProjectSetup.BuildWebGL
    /// </summary>
    public static class ProjectSetup
    {
        public const string ScenePath = "Assets/_Project/Scenes/Main.unity";
        public const string ArtRoot = "Assets/_Project/Resources/Art";
        public const string BuildPath = "Builds/WebGL";
        public const string TemplateName = "PROJECT:RoyalLudo";

        [MenuItem("Royal Ludo/Configure Project")]
        public static void ConfigureAll()
        {
            ConfigureArt();
            UiPrefabBaker.BakeMissing();
            EnsureMainScene();
            ConfigurePlayer();
            AssetDatabase.SaveAssets();
            Debug.Log("[ProjectSetup] Project configured.");
        }

        private const string SkinFolder = "/UI/Skins/";
        private static readonly string[] MipFolders = { "/Icons/", "/Avatars/", "/Emotes/", "/Effects/", "/Pawns/", "/Dice/", SkinFolder };

        /// <summary>TextMeshPro font assets for the Figma fonts, next to their TTF files.</summary>
        [MenuItem("Royal Ludo/Build Font Assets")]
        public static void BuildFontAssets()
        {
            foreach (var name in new[] { "Fredoka-SemiBold", "LilitaOne-Regular" })
            {
                var path = $"Assets/_Project/Resources/Fonts/{name} SDF.asset";
                if (File.Exists(path)) continue;
                var font = AssetDatabase.LoadAssetAtPath<Font>($"Assets/_Project/Resources/Fonts/{name}.ttf");
                var asset = TMPro.TMP_FontAsset.CreateFontAsset(font, 90, 9, UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, 1024, 1024,
                    TMPro.AtlasPopulationMode.Dynamic, true);
                asset.name = name + " SDF";
                AssetDatabase.CreateAsset(asset, path);
                asset.atlasTexture.name = name + " Atlas";
                AssetDatabase.AddObjectToAsset(asset.atlasTexture, asset);
                asset.material.name = name + " Material";
                AssetDatabase.AddObjectToAsset(asset.material, asset);
                EditorUtility.SetDirty(asset);
            }
            // Figma label shadow (0,3 blur 3, black 25%) as a TMP underlay.
            const string shadowPath = "Assets/_Project/Resources/Fonts/Fredoka-SemiBold SDF Shadow.mat";
            if (!File.Exists(shadowPath))
            {
                var body = AssetDatabase.LoadAssetAtPath<TMPro.TMP_FontAsset>("Assets/_Project/Resources/Fonts/Fredoka-SemiBold SDF.asset");
                var shadow = new Material(body.material) { name = "Fredoka-SemiBold SDF Shadow" };
                shadow.EnableKeyword("UNDERLAY_ON");
                shadow.SetColor("_UnderlayColor", new Color(0f, 0f, 0f, 0.25f));
                shadow.SetFloat("_UnderlayOffsetX", 0f);
                shadow.SetFloat("_UnderlayOffsetY", -0.75f);
                shadow.SetFloat("_UnderlaySoftness", 0.35f);
                AssetDatabase.CreateAsset(shadow, shadowPath);
            }
            AssetDatabase.SaveAssets();
            Debug.Log("[ProjectSetup] Font assets ready.");
        }

        [MenuItem("Royal Ludo/Configure Art Imports")]
        public static void ConfigureArt()
        {
            var guids = AssetDatabase.FindAssets("t:Texture2D", new[] { ArtRoot });
            var changed = 0;
            AssetDatabase.StartAssetEditing();
            try
            {
                foreach (var guid in guids)
                {
                    var path = AssetDatabase.GUIDToAssetPath(guid);
                    var importer = AssetImporter.GetAtPath(path) as TextureImporter;
                    if (importer == null) continue;
                    var name = Path.GetFileNameWithoutExtension(path);
                    var border = BorderFor(name);
                    var isBackground = path.Contains("/Backgrounds/") || name == "loading_hero";
                    var compression = path.Contains("/Generated/") ? TextureImporterCompression.Uncompressed : TextureImporterCompression.CompressedHQ;
                    // Art drawn well below its source size needs mipmaps, or it aliases.
                    var mips = MipFolders.Any(f => path.Contains(f));
                    // Figma component skins are exported at 2x: 200 pixels per unit draws them at design size.
                    var ppu = path.Contains(SkinFolder) ? 200f : 100f;

                    var dirty = importer.textureType != TextureImporterType.Sprite
                                || importer.spriteImportMode != SpriteImportMode.Single
                                || importer.mipmapEnabled != mips
                                || !Mathf.Approximately(importer.spritePixelsPerUnit, ppu)
                                || importer.spriteBorder != border
                                || importer.textureCompression != compression
                                || importer.maxTextureSize != (isBackground ? 2048 : 1024);
                    if (!dirty) continue;

                    importer.textureType = TextureImporterType.Sprite;
                    importer.spriteImportMode = SpriteImportMode.Single;
                    importer.mipmapEnabled = mips;
                    importer.spritePixelsPerUnit = ppu;
                    importer.mipmapFilter = TextureImporterMipFilter.KaiserFilter;
                    importer.alphaIsTransparency = true;
                    importer.wrapMode = TextureWrapMode.Clamp;
                    importer.filterMode = FilterMode.Bilinear;
                    importer.spriteBorder = border;
                    importer.textureCompression = compression;
                    importer.maxTextureSize = isBackground ? 2048 : 1024;
                    var settings = new TextureImporterSettings();
                    importer.ReadTextureSettings(settings);
                    settings.spriteMeshType = SpriteMeshType.FullRect;
                    importer.SetTextureSettings(settings);
                    importer.SaveAndReimport();
                    changed++;
                }
            }
            finally
            {
                AssetDatabase.StopAssetEditing();
            }
            Debug.Log($"[ProjectSetup] Art imports checked: {guids.Length}, updated: {changed}.");
        }

        /// <summary>9-slice borders for the stretchable panels (left, bottom, right, top).</summary>
        private static Vector4 BorderFor(string name)
        {
            switch (name)
            {
                case "panel_teal":
                case "panel_card":
                case "popup_confirm":
                case "popup_info":
                    return new Vector4(56, 56, 56, 56);
                case "ui_rounded":
                    return new Vector4(38, 38, 38, 38);
                case "ui_rounded_small":
                    return new Vector4(20, 20, 20, 20);
                case "loading_bar_track":
                    return new Vector4(18, 17, 18, 17);
                case "loading_bar_fill":
                    return new Vector4(24, 23, 24, 23);
                // Figma component skins: 2x exports, 100 px wide plus 4 px shadow each side.
                // Only the middle column stretches, so the vertical gradient stays exact.
                case "lobby_bar":
                case "lobby_nav":
                case "lobby_chip":
                case "mode_yellow":
                case "mode_green":
                case "mode_purple":
                case "mode_red":
                    return new Vector4(104, 0, 104, 0);
                default:
                    return Vector4.zero;
            }
        }

        /// <summary>Creates the Main scene if it does not exist yet. Never overwrites your edits.</summary>
        public static void EnsureMainScene()
        {
            if (!File.Exists(ScenePath)) RebuildMainScene();
            if (!EditorBuildSettings.scenes.Any(s => s.path == ScenePath))
                EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        }

        /// <summary>
        /// Recreates the Main scene: camera, EventSystem, Canvas and Stage (with the
        /// screen router and its layers), the services, the bootstrap, and a preview
        /// of the lobby prefab so the layout is visible in the Scene view.
        /// </summary>
        [MenuItem("Royal Ludo/Rebuild Main Scene", priority = 40)]
        public static void RebuildMainScene()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ScenePath));
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            var camGo = new GameObject("Main Camera") { tag = "MainCamera" };
            var cam = camGo.AddComponent<Camera>();
            cam.orthographic = true;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0, 0, 0, 0);
            camGo.transform.position = new Vector3(0, 0, -10);

            var es = new GameObject("EventSystem");
            es.AddComponent<UnityEngine.EventSystems.EventSystem>();
            es.AddComponent<UnityEngine.InputSystem.UI.InputSystemUIInputModule>();

            var stage = GameBootstrap.SetupCanvas();
            var router = stage.gameObject.AddComponent<RoyalLudo.UI.ScreenRouter>();
            router.Init(stage);

            var services = new GameObject("Services");
            new GameObject("Audio").AddComponent<RoyalLudo.Audio.AudioManager>().transform.SetParent(services.transform, false);
            new GameObject("OnlineClient").AddComponent<RoyalLudo.Net.OnlineClient>().transform.SetParent(services.transform, false);
            new GameObject("ApiClient").AddComponent<RoyalLudo.Net.ApiClient>().transform.SetParent(services.transform, false);

            var boot = new GameObject("Game").AddComponent<GameBootstrap>();
            boot.Wire(stage.GetComponentInParent<UnityEngine.UI.CanvasScaler>(), stage, router);

            // Preview only: the game clears the Screens layer when it starts.
            var lobby = AssetDatabase.LoadAssetAtPath<GameObject>(UiPrefabBaker.PrefabRoot + "/Screens/LobbyScreen.prefab");
            if (lobby != null)
            {
                var preview = (GameObject)PrefabUtility.InstantiatePrefab(lobby, router.ScreenLayer);
                preview.name = "LobbyScreen (preview)";
            }

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };

            // The template's sample scene is replaced by Main.
            if (AssetDatabase.IsValidFolder("Assets/Scenes")) AssetDatabase.DeleteAsset("Assets/Scenes");
        }

        [MenuItem("Royal Ludo/Configure Player Settings")]
        public static void ConfigurePlayer()
        {
            PlayerSettings.companyName = "Zimo";
            PlayerSettings.productName = "Royal Ludo";
            PlayerSettings.bundleVersion = "1.0.0";
            PlayerSettings.defaultWebScreenWidth = 540;
            PlayerSettings.defaultWebScreenHeight = 720;
            PlayerSettings.runInBackground = true;
            // The canvas must carry alpha so the host app shows through letterboxing.
            PlayerSettings.preserveFramebufferAlpha = true;
            PlayerSettings.WebGL.template = TemplateName;
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
            PlayerSettings.WebGL.decompressionFallback = true;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
            PlayerSettings.WebGL.dataCaching = true;
            PlayerSettings.SetManagedStrippingLevel(UnityEditor.Build.NamedBuildTarget.WebGL, ManagedStrippingLevel.Low);
            PlayerSettings.SplashScreen.show = false;
        }

        [MenuItem("Royal Ludo/Build WebGL")]
        public static void BuildWebGL()
        {
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
                EditorUserBuildSettings.SwitchActiveBuildTarget(BuildTargetGroup.WebGL, BuildTarget.WebGL);
            ConfigureAll();

            var options = new BuildPlayerOptions
            {
                scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray(),
                locationPathName = BuildPath,
                target = BuildTarget.WebGL,
                options = BuildOptions.None,
            };
            var report = BuildPipeline.BuildPlayer(options);
            var summary = report.summary;
            Debug.Log($"[ProjectSetup] Build {summary.result}: {summary.totalSize / (1024 * 1024)} MB, {summary.totalErrors} errors, {summary.totalTime}.");
            if (Application.isBatchMode && summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }
}
