using RoyalLudo.Audio;
using RoyalLudo.Net;
using RoyalLudo.UI;
using RoyalLudo.UI.Screens;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.UI;
using UnityEngine.UI;

namespace RoyalLudo.App
{
    /// <summary>
    /// Scene entry point. The Main scene holds the camera, EventSystem, Canvas,
    /// Stage (with its ScreenRouter) and the services as real objects you can
    /// inspect; anything missing is created here so the game still boots from an
    /// empty scene. Screens themselves are prefabs (Resources/Prefabs/Screens).
    ///
    /// The game is a 1080x1440 stage anchored to the bottom of the canvas:
    /// in the Flutter host the WebGL canvas is sized to that aspect, so the
    /// stage fills it exactly; anywhere else it letterboxes.
    /// </summary>
    public sealed class GameBootstrap : MonoBehaviour
    {
        [SerializeField] private CanvasScaler scaler;
        [SerializeField] private RectTransform stage;
        [SerializeField] private ScreenRouter router;
        private OnlineClient _online;

        private void Awake()
        {
            Application.targetFrameRate = 60;
            // Dev switch: ?speed=4 runs the game faster for soak tests.
            if (float.TryParse(WebBridge.GetParam("speed"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var speed))
                Time.timeScale = Mathf.Clamp(speed, 0.25f, 8f);
            Profile.Load();

            SetupCamera();
            SetupEventSystem();
            if (stage == null) stage = SetupCanvas();
            if (scaler == null) scaler = stage.GetComponentInParent<CanvasScaler>();
            FitStage();

            if (FindAnyObjectByType<AudioManager>() == null) AudioManager.Create(transform);
            _online = FindAnyObjectByType<OnlineClient>();
            if (_online == null) _online = OnlineClient.Create(transform);
            if (FindAnyObjectByType<ApiClient>() == null) ApiClient.Create(transform);

            if (router == null) router = stage.gameObject.GetOrAdd<ScreenRouter>();
            router.Init(stage);
            // Screen prefabs dropped into the scene for previewing are not part of the game.
            for (var i = router.ScreenLayer.childCount - 1; i >= 0; i--) Destroy(router.ScreenLayer.GetChild(i).gameObject);
            _online.MessageReceived += OnServerMessage;
            router.Show(() => new SplashScreen());
        }

        private void OnDestroy()
        {
            if (_online != null) _online.MessageReceived -= OnServerMessage;
        }

        /// <summary>
        /// Enters online matches from whichever screen is open, so a player who
        /// restarted the game lands back at the table they were playing at.
        /// </summary>
        private void OnServerMessage(ServerMessage m)
        {
            var playing = router.Current is GameScreen game && game.IsOnline;
            FriendBook.Handle(m, router);
            switch (m.t)
            {
                case "matchStart":
                    Profile.SetActiveMatch(m.matchId);
                    Profile.SetCoins(m.coins);
                    if (router.Current is GameScreen) break;
                    var setup = MatchSetup.FromServer(m);
                    if (m.resumed)
                    {
                        router.Show(() => new GameScreen(setup));
                        break;
                    }
                    if (setup.Mode == MatchMode.Online) AudioManager.Play(Sfx.Coins);
                    router.Show(() => new VsScreen(setup));
                    break;
                case "gameOver":
                    Profile.SetActiveMatch("");
                    break;
                case "error" when m.code == "bad_token":
                    _online.Disconnect();
                    router.CloseAllPopups();
                    router.Info("Session expired", "Please reopen the game", "OK", WebBridge.RequestClose, "profile");
                    break;
                case "welcome":
                    if (m.inMatch || string.IsNullOrEmpty(Profile.Data.activeMatch)) break;
                    Profile.SetActiveMatch("");
                    if (router.Current is LobbyScreen) router.CloseAllPopups();
                    if (playing || router.Current is VsScreen) router.ShowHome();
                    router.Toast("Your match ended while you were away.");
                    break;
            }
        }

        private static void SetupCamera()
        {
            var cam = Camera.main;
            if (cam == null)
            {
                var go = new GameObject("Main Camera") { tag = "MainCamera" };
                cam = go.AddComponent<Camera>();
            }
            // Transparent clear so the host app shows through any letterbox.
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0f, 0f, 0f, 0f);
            cam.orthographic = true;
        }

        private static void SetupEventSystem()
        {
            if (FindAnyObjectByType<EventSystem>() != null) return;
            var go = new GameObject("EventSystem");
            go.AddComponent<EventSystem>();
            go.AddComponent<InputSystemUIInputModule>();
        }

        /// <summary>Canvas + bottom-anchored 1080x1440 Stage. Also used by the editor to build the Main scene.</summary>
        public static RectTransform SetupCanvas()
        {
            var go = new GameObject("Canvas", typeof(RectTransform));
            go.layer = 5;
            var canvas = go.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.pixelPerfect = false;
            var cs = go.AddComponent<CanvasScaler>();
            cs.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            cs.referenceResolution = new Vector2(Theme.StageWidth, Theme.StageHeight);
            cs.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            go.AddComponent<GraphicRaycaster>();

            var st = Ui.Node(go.transform, "Stage");
            st.anchorMin = st.anchorMax = new Vector2(0.5f, 0f);
            st.pivot = new Vector2(0.5f, 0f);
            st.sizeDelta = new Vector2(Theme.StageWidth, Theme.StageHeight);
            st.anchoredPosition = Vector2.zero;
            st.gameObject.AddComponent<RectMask2D>();
            return st;
        }

#if UNITY_EDITOR
        /// <summary>Lets the editor's scene builder wire the references.</summary>
        public void Wire(CanvasScaler canvasScaler, RectTransform stageRoot, ScreenRouter screenRouter)
        {
            scaler = canvasScaler;
            stage = stageRoot;
            router = screenRouter;
        }
#endif

        private void FitStage()
        {
            // Match whichever side is the limiting one so the whole stage fits.
            var screenAspect = Screen.height / (float)Mathf.Max(1, Screen.width);
            var stageAspect = Theme.StageHeight / Theme.StageWidth;
            if (scaler != null) scaler.matchWidthOrHeight = screenAspect > stageAspect ? 0f : 1f;
        }

        private void Update()
        {
            FitStage();
            var kb = Keyboard.current;
            if (kb != null && kb.escapeKey.wasPressedThisFrame) router.HandleBack();
        }
    }
}
