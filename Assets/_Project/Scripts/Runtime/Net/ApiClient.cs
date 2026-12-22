using System;
using System.Collections;
using RoyalLudo.App;
using UnityEngine;
using UnityEngine.Networking;

namespace RoyalLudo.Net
{
    [Serializable]
    public sealed class LeaderboardEntry
    {
        public int rank;
        public string name;
        public int avatar;
        public int wins;
        public int coins;
        public bool you;
    }

    [Serializable]
    public sealed class LeaderboardResponse
    {
        public LeaderboardEntry[] entries;
        /// <summary>The player's own place; rank 0 when they have no win in the period.</summary>
        public LeaderboardEntry me;
    }

    [Serializable]
    internal sealed class ExtendResponse
    {
        public string token;
        public ExtendData data;

        public string Fresh => !string.IsNullOrEmpty(data?.token) ? data.token : token;
    }

    [Serializable]
    internal sealed class ExtendData
    {
        public string token;
    }

    /// <summary>
    /// REST calls to the games backend. Keeps the launch session alive by
    /// swapping the token for a fresh one before it expires.
    /// </summary>
    public sealed class ApiClient : MonoBehaviour
    {
        public static ApiClient Instance { get; private set; }

        private const float ExtendEverySeconds = 10f * 60f;

        public static ApiClient Create(Transform parent)
        {
            var go = new GameObject("ApiClient");
            go.transform.SetParent(parent, false);
            return go.AddComponent<ApiClient>();
        }

        private void Awake() => Instance = this;

        private void Start()
        {
            if (WebBridge.HasSession) StartCoroutine(ExtendLoop());
        }

        private IEnumerator ExtendLoop()
        {
            while (true)
            {
                yield return new WaitForSecondsRealtime(ExtendEverySeconds);
                using var req = new UnityWebRequest(WebBridge.ApiBase + "/games/session/extend", "POST");
                req.downloadHandler = new DownloadHandlerBuffer();
                req.uploadHandler = new UploadHandlerRaw(new byte[0]);
                Authorize(req);
                yield return Send(req);
                if (req.result != UnityWebRequest.Result.Success) continue;
                ExtendResponse res = null;
                try { res = JsonUtility.FromJson<ExtendResponse>(req.downloadHandler.text); }
                catch { /* malformed: keep the current token */ }
                if (!string.IsNullOrEmpty(res?.Fresh)) WebBridge.SetToken(res.Fresh);
            }
        }

        /// <summary>Period: daily, weekly or all. Scope: friends, country or global. Hands back null when the server can't be reached.</summary>
        public void GetLeaderboard(string period, string scope, Action<LeaderboardResponse> done) => StartCoroutine(GetLeaderboardRoutine(period, scope, done));

        private IEnumerator GetLeaderboardRoutine(string period, string scope, Action<LeaderboardResponse> done)
        {
            using var req = UnityWebRequest.Get(WebBridge.ApiBase + "/ludo/leaderboard?period=" + period + "&scope=" + scope);
            req.timeout = 6;
            Authorize(req);
            if (!WebBridge.HasSession) req.SetRequestHeader("X-Device-Id", Profile.Data.deviceId);
            yield return Send(req);
            if (req.result != UnityWebRequest.Result.Success)
            {
                done?.Invoke(null);
                yield break;
            }
            LeaderboardResponse res = null;
            try { res = JsonUtility.FromJson<LeaderboardResponse>(req.downloadHandler.text); }
            catch { /* malformed */ }
            done?.Invoke(res);
        }

        /// <summary>
        /// Sends a request; one that Unity refuses to send (plain http to another machine is
        /// blocked by the player settings) counts as failed instead of ending the coroutine.
        /// </summary>
        private static AsyncOperation Send(UnityWebRequest req)
        {
            try { return req.SendWebRequest(); }
            catch (InvalidOperationException e)
            {
                Debug.LogWarning($"[Api] {req.url}: {e.Message}");
                return null;
            }
        }

        private static void Authorize(UnityWebRequest req)
        {
            if (WebBridge.HasSession) req.SetRequestHeader("Authorization", "Bearer " + WebBridge.Token);
        }
    }
}
