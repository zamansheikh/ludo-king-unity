using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

namespace RoyalLudo.Net
{
    [Serializable]
    public sealed class LeaderboardEntry
    {
        public int rank;
        public string name;
        public int wins;
        public int coins;
    }

    [Serializable]
    public sealed class LeaderboardResponse
    {
        public LeaderboardEntry[] entries;
    }

    [Serializable]
    internal sealed class ExtendResponse
    {
        public string token;
        public int expiresIn;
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
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success) continue;
                var res = JsonUtility.FromJson<ExtendResponse>(req.downloadHandler.text);
                if (res != null && !string.IsNullOrEmpty(res.token)) WebBridge.SetToken(res.token);
            }
        }

        public void GetLeaderboard(Action<LeaderboardEntry[]> done) => StartCoroutine(GetLeaderboardRoutine(done));

        private IEnumerator GetLeaderboardRoutine(Action<LeaderboardEntry[]> done)
        {
            using var req = UnityWebRequest.Get(WebBridge.ApiBase + "/ludo/leaderboard");
            req.timeout = 6;
            Authorize(req);
            yield return req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success)
            {
                done?.Invoke(null);
                yield break;
            }
            LeaderboardResponse res = null;
            try { res = JsonUtility.FromJson<LeaderboardResponse>(req.downloadHandler.text); }
            catch { /* malformed */ }
            done?.Invoke(res?.entries);
        }

        private static void Authorize(UnityWebRequest req)
        {
            if (WebBridge.HasSession) req.SetRequestHeader("Authorization", "Bearer " + WebBridge.Token);
        }
    }
}
