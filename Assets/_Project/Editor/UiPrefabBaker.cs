using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using RoyalLudo.App;
using RoyalLudo.Core;
using RoyalLudo.Net;
using RoyalLudo.UI;
using RoyalLudo.UI.Screens;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RoyalLudo.EditorTools
{
    /// <summary>
    /// Bakes every screen and popup into an editable prefab under
    /// Resources/Prefabs. Each screen's build code runs on top of its existing
    /// prefab, so re-baking after a code change keeps what you edited in the
    /// prefab (see <see cref="UiNode"/>) and only adds or updates the rest.
    /// </summary>
    public static class UiPrefabBaker
    {
        public const string PrefabRoot = "Assets/_Project/Resources/Prefabs";
        public const string GeneratedArt = "Assets/_Project/Resources/Art/Generated";

        [MenuItem("Royal Ludo/Bake UI Prefabs", priority = 20)]
        public static void BakeAll() => Bake(false);

        /// <summary>Bakes only screens and popups that have no prefab yet.</summary>
        public static void BakeMissing() => Bake(true);

        // ── Sample data the screens are baked with ─────────────────────────
        private static MatchSetup SampleSetup(MatchMode mode)
        {
            var setup = new MatchSetup { Mode = mode, Variant = GameVariant.Classic, ViewColor = PlayerColor.Red, Fee = 100, Prize = 360, TurnSeconds = 15 };
            setup.Seats.Add(new SeatSetup { Color = PlayerColor.Red, Kind = SeatKind.LocalHuman, Name = "Player", Avatar = 1, Frame = "frame_gold" });
            setup.Seats.Add(new SeatSetup { Color = PlayerColor.Green, Kind = SeatKind.Bot, Name = "Meera", BotLevel = BotLevel.Medium, Frame = "frame_emerald" });
            setup.Seats.Add(new SeatSetup { Color = PlayerColor.Yellow, Kind = SeatKind.Remote, Name = "Kabir", Avatar = 9, Frame = "frame_ruby" });
            setup.Seats.Add(new SeatSetup { Color = PlayerColor.Blue, Kind = SeatKind.Bot, Name = "Zara", BotLevel = BotLevel.Hard, Frame = "frame_sapphire" });
            return setup;
        }

        private static IEnumerable<(string name, Func<UiScreen> make)> Screens()
        {
            yield return (nameof(SplashScreen), () => new SplashScreen());
            yield return (nameof(LobbyScreen), () => new LobbyScreen());
            yield return (nameof(PlayOnlineScreen), () => new PlayOnlineScreen());
            yield return (nameof(OnlineSetupScreen), () => new OnlineSetupScreen());
            yield return (nameof(MatchmakingScreen), () => new MatchmakingScreen(GameVariant.Classic, 4, 100));
            yield return (nameof(VsScreen), () => new VsScreen(SampleSetup(MatchMode.Online)));
            yield return (nameof(BotSetupScreen), () => new BotSetupScreen());
            yield return (nameof(LocalSetupScreen), () => new LocalSetupScreen());
            yield return (nameof(FriendsScreen), () => new FriendsScreen());
            yield return (nameof(FriendListScreen), () => new FriendListScreen());
            yield return (nameof(CreateRoomScreen), () => new CreateRoomScreen());
            yield return (nameof(JoinRoomScreen), () => new JoinRoomScreen());
            yield return (nameof(RoomScreen), () => new RoomScreen(new ServerMessage
            {
                t = "room", code = "ROYAL7", players = 4, fee = 100, hostId = "host",
                members = new[]
                {
                    new RoyalLudo.Net.MemberInfo { id = "host", name = "Player", avatar = 1, frame = "frame_gold" },
                    new RoyalLudo.Net.MemberInfo { id = "p2", name = "Meera", avatar = 7, frame = "frame_ruby" },
                },
            }));
            yield return (nameof(GameScreen), () => new GameScreen(SampleSetup(MatchMode.Online)));
            yield return (nameof(ResultScreen), () => new ResultScreen(SampleSetup(MatchMode.Online),
                new List<PlayerColor> { PlayerColor.Red, PlayerColor.Yellow, PlayerColor.Green, PlayerColor.Blue },
                new Dictionary<PlayerColor, int> { { PlayerColor.Red, 260 }, { PlayerColor.Yellow, 90 } }, 150));
            yield return (nameof(ShopScreen), () => new ShopScreen());
            yield return (nameof(BundlesScreen), () => new BundlesScreen());
            yield return (nameof(CoinsScreen), () => new CoinsScreen());
            yield return (nameof(ProfileScreen), () => new ProfileScreen());
            yield return (nameof(LeaderboardScreen), () => new LeaderboardScreen());
            yield return (nameof(EventsScreen), () => new EventsScreen());
            yield return (nameof(SettingsScreen), () => new SettingsScreen());
            yield return (nameof(LanguageScreen), () => new LanguageScreen());
            yield return (nameof(HowToPlayPagesScreen), () => new HowToPlayPagesScreen());
            yield return (nameof(ChooseAvatarScreen), () => new ChooseAvatarScreen());
            yield return (nameof(MatchHistoryScreen), () => new MatchHistoryScreen());
            yield return (nameof(AchievementsScreen), () => new AchievementsScreen());
            yield return (nameof(CollectionScreen), () => new CollectionScreen());
            yield return (nameof(SpecialEventScreen), () => new SpecialEventScreen());
        }

        private static IEnumerable<(string name, Action<ScreenRouter> open)> Popups()
        {
            yield return ("Confirm", r => r.Confirm("Leave Game?", "Your progress in this game will be lost.", "Leave", "Stay", null));
            yield return ("Info", r => r.Info("Offline", "Can't reach the game server right now.", "OK", null, "wifi_off"));
            yield return ("Daily", DailyRewardPopup.Open);
            yield return ("Welcome", WelcomePopup.Open);
            yield return ("Notifications", NotificationsPopup.Open);
            yield return ("LobbyMenu", LobbyMenu.Open);
            yield return ("HowToPlay", HowToPlayScreen.OpenPopup);
            yield return ("Menu", r =>
            {
                var game = new GameScreen(SampleSetup(MatchMode.VsComputer));
                r.BuildForBake(game);
                typeof(GameScreen).GetMethod("OpenMenu", BindingFlags.Instance | BindingFlags.NonPublic)?.Invoke(game, null);
            });
        }

        // ── Bake ───────────────────────────────────────────────────────────
        private static void Bake(bool onlyMissing)
        {
            EnsureShapeSprites();
            Directory.CreateDirectory(PrefabRoot + "/Screens");
            Directory.CreateDirectory(PrefabRoot + "/Popups");

            var preview = EditorSceneManager.NewPreviewScene();
            var stage = GameBootstrap.SetupCanvas();
            SceneManager.MoveGameObjectToScene(stage.root.gameObject, preview);
            var router = stage.gameObject.AddComponent<ScreenRouter>();
            router.Init(stage);

            var baked = 0;
            var failed = new List<string>();
            try
            {
                foreach (var (name, make) in Screens())
                {
                    var path = $"{PrefabRoot}/Screens/{name}.prefab";
                    if (onlyMissing && File.Exists(path)) continue;
                    try
                    {
                        var root = router.BuildForBake(make());
                        Save(root, path);
                        baked++;
                    }
                    catch (Exception e)
                    {
                        failed.Add(name);
                        Debug.LogException(e);
                    }
                    Clean(router);
                }

                foreach (var (name, open) in Popups())
                {
                    var path = $"{PrefabRoot}/Popups/{name}.prefab";
                    if (onlyMissing && File.Exists(path)) continue;
                    try
                    {
                        open(router);
                        var layer = router.PopupLayer.Cast<Transform>().LastOrDefault(t => t.name == name) as RectTransform;
                        if (layer == null) throw new InvalidOperationException($"Popup {name} did not open");
                        Save(layer, path);
                        baked++;
                    }
                    catch (Exception e)
                    {
                        failed.Add(name);
                        Debug.LogException(e);
                    }
                    Clean(router);
                }
            }
            finally
            {
                EditorSceneManager.ClosePreviewScene(preview);
                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh();
            }

            Debug.Log($"[UiPrefabBaker] Baked {baked} UI prefabs into {PrefabRoot}." +
                      (failed.Count > 0 ? $" Failed: {string.Join(", ", failed)}" : ""));
        }

        private static void Save(RectTransform root, string path)
        {
            UiNode.FlushSweeps();
            UiNode.Sweep(root);
            var cg = root.GetComponent<CanvasGroup>();
            if (cg != null) cg.alpha = 1f;
            PrefabUtility.SaveAsPrefabAsset(root.gameObject, path);
        }

        private static void Clean(ScreenRouter router)
        {
            UiNode.FlushSweeps();
            foreach (var layer in new[] { router.ScreenLayer, router.PopupLayer, router.ToastLayer })
                for (var i = layer.childCount - 1; i >= 0; i--)
                    UnityEngine.Object.DestroyImmediate(layer.GetChild(i).gameObject);
        }

        // ── Shape sprites as assets ────────────────────────────────────────
        /// <summary>Writes the generated rounded-rect, circle and glow sprites as PNGs so prefabs can use them.</summary>
        public static void EnsureShapeSprites()
        {
            Directory.CreateDirectory(GeneratedArt);
            var created = false;
            foreach (var (name, texture, border) in Sprites.GenerateShapes())
            {
                var path = $"{GeneratedArt}/{name}.png";
                if (File.Exists(path)) continue;
                File.WriteAllBytes(path, texture.EncodeToPNG());
                AssetDatabase.ImportAsset(path);
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.mipmapEnabled = false;
                importer.alphaIsTransparency = true;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.textureCompression = TextureImporterCompression.Uncompressed;
                importer.spriteBorder = new Vector4(border, border, border, border);
                var settings = new TextureImporterSettings();
                importer.ReadTextureSettings(settings);
                settings.spriteMeshType = SpriteMeshType.FullRect;
                importer.SetTextureSettings(settings);
                importer.SaveAndReimport();
                created = true;
            }
            if (created) Sprites.ResetCache();
        }
    }
}
