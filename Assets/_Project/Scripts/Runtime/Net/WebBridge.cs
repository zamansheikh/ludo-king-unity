using System.Runtime.InteropServices;
using UnityEngine;

namespace RoyalLudo.Net
{
    /// <summary>
    /// Talks to the Flutter WebView host. Reads the launch params the host puts
    /// on the page URL (token, api, ws) and posts <c>{ "type": ... }</c> messages
    /// back through the <c>ZimoGameBridge</c> channel. Outside WebGL every call
    /// falls back to local development defaults.
    /// </summary>
    public static class WebBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] private static extern string ZimoGetUrlParam(string name);
        [DllImport("__Internal")] private static extern string ZimoGetPageOrigin();
        [DllImport("__Internal")] private static extern void ZimoPostMessage(string json);
        [DllImport("__Internal")] private static extern void ZimoCopyToClipboard(string text);
        [DllImport("__Internal")] private static extern void ZimoVibrate(int ms);
#endif

        public static string EditorApiBase = "http://127.0.0.1:5002/api/v1";
        public static string EditorSocketUrl = "ws://127.0.0.1:5002/ws";
        public static string EditorToken = "";

        private static string _extendedToken;

        public static string GetParam(string name)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { return ZimoGetUrlParam(name) ?? string.Empty; }
            catch { return string.Empty; }
#else
            return string.Empty;
#endif
        }

        private static string PageOrigin
        {
            get
            {
#if UNITY_WEBGL && !UNITY_EDITOR
                try { return ZimoGetPageOrigin() ?? string.Empty; }
                catch { return string.Empty; }
#else
                return string.Empty;
#endif
            }
        }

        /// <summary>REST base, e.g. https://games.example.com/api/v1.</summary>
        public static string ApiBase
        {
            get
            {
                var p = GetParam("api");
                if (!string.IsNullOrEmpty(p)) return p.TrimEnd('/');
                var origin = PageOrigin;
                return string.IsNullOrEmpty(origin) ? EditorApiBase : origin + "/api/v1";
            }
        }

        /// <summary>Realtime endpoint. Defaults to /ws on the page's own host.</summary>
        public static string SocketUrl
        {
            get
            {
                var p = GetParam("ws");
                if (!string.IsNullOrEmpty(p)) return p;
                var origin = PageOrigin;
                if (string.IsNullOrEmpty(origin)) return EditorSocketUrl;
                return origin.Replace("https://", "wss://").Replace("http://", "ws://") + "/ws";
            }
        }

        public static string Token
        {
            get
            {
                if (!string.IsNullOrEmpty(_extendedToken)) return _extendedToken;
                var p = GetParam("token");
                return string.IsNullOrEmpty(p) ? EditorToken : p;
            }
        }

        public static void SetToken(string token) =>
            _extendedToken = string.IsNullOrEmpty(token) ? null : token.Trim();

        public static bool HasSession => !string.IsNullOrEmpty(Token);

        /// <summary>True when running inside the Flutter host.</summary>
        public static bool IsEmbedded => HasSession || !string.IsNullOrEmpty(GetParam("host"));

        public static void PostJson(string json)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { ZimoPostMessage(json); } catch { /* not embedded */ }
#else
            Debug.Log($"[WebBridge] {json}");
#endif
        }

        public static void Post(string type) => PostJson("{\"type\":\"" + type + "\"}");

        public static void RequestClose() => Post("close");

        /// <summary>Ask the host to open its wallet / recharge screen.</summary>
        public static void RequestRecharge() => Post("recharge");

        /// <summary>Ask the host to share an invite through the phone's share sheet; an empty code is a general invite.</summary>
        public static void ShareRoom(string code)
        {
            var text = string.IsNullOrEmpty(code) ? "Come and play Royal Ludo with me!" : "Join my Royal Ludo table! Room code: " + code;
            PostJson("{\"type\":\"share\",\"text\":\"" + text + "\",\"code\":\"" + code + "\"}");
        }

        public static void CopyToClipboard(string text)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { ZimoCopyToClipboard(text); } catch { }
#else
            GUIUtility.systemCopyBuffer = text;
#endif
        }

        public static void Vibrate(int ms)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { ZimoVibrate(ms); } catch { }
#endif
        }
    }
}
