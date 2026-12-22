using System;
using RoyalLudo.App;
using RoyalLudo.Core;
using UnityEngine;

namespace RoyalLudo.Net
{
    /// <summary>
    /// The realtime connection to the game server. Owns one socket, says hello
    /// with the local profile, reconnects with back-off, and hands every
    /// server message to listeners on the main thread.
    /// </summary>
    public sealed class OnlineClient : MonoBehaviour
    {
        public static OnlineClient Instance { get; private set; }

        public event Action<ServerMessage> MessageReceived;
        public event Action<bool> ConnectionChanged;

        public bool IsReady { get; private set; }

        /// <summary>
        /// Match messages that arrived while no game screen was listening (the
        /// VS intro plays while the server already starts the first turn).
        /// </summary>
        public readonly System.Collections.Generic.Queue<ServerMessage> Backlog = new System.Collections.Generic.Queue<ServerMessage>();

        /// <summary>Set by the game screen while it consumes match messages itself.</summary>
        public bool InMatchScreen { get; set; }

        private static bool IsMatchMessage(string t) =>
            t == "turn" || t == "rolled" || t == "moved" || t == "emote" || t == "missed" || t == "seat" || t == "left" || t == "gameOver";
        public string PlayerId { get; private set; }

        /// <summary>The friends room we are waiting in, or null.</summary>
        public ServerMessage Room { get; private set; }

        /// <summary>Keep reconnecting after a drop (true while in a lobby, room or match).</summary>
        public bool StayConnected { get; set; }

        private LudoSocket _socket;
        private float _reconnectAt = -1f;
        private float _backoff = 1f;
        private float _pingAt;
        private Action _onReady;

        public static OnlineClient Create(Transform parent)
        {
            var go = new GameObject("OnlineClient");
            go.transform.SetParent(parent, false);
            return go.AddComponent<OnlineClient>();
        }

        private void Awake() => Instance = this;

        /// <summary>Connect if needed, then run <paramref name="onReady"/> once welcomed.</summary>
        public void EnsureConnected(Action onReady)
        {
            StayConnected = true;
            if (IsReady)
            {
                onReady?.Invoke();
                return;
            }
            _onReady += onReady;
            if (_socket == null) Open();
        }

        /// <summary>Forget what was going to run after connecting; keeps trying to connect.</summary>
        public void ClearPending() => _onReady = null;

        public void Disconnect()
        {
            StayConnected = false;
            _onReady = null;
            CloseSocket();
        }

        private void Open()
        {
            CloseSocket();
            _socket = new LudoSocket();
            var url = WebBridge.SocketUrl;
            Debug.Log($"[Online] Connecting {url}");
            _socket.Connect(url);
        }

        private void CloseSocket()
        {
            var wasReady = IsReady;
            IsReady = false;
            _socket?.Dispose();
            _socket = null;
            if (wasReady) ConnectionChanged?.Invoke(false);
        }

        private void Update()
        {
            if (_socket != null)
            {
                while (_socket != null && _socket.Poll(out var ev)) Handle(ev);
            }

            if (_socket == null && StayConnected && _reconnectAt > 0f && Time.unscaledTime >= _reconnectAt)
            {
                _reconnectAt = -1f;
                Open();
            }

            if (IsReady && Time.unscaledTime >= _pingAt)
            {
                _pingAt = Time.unscaledTime + 20f;
                SendRaw("{\"t\":\"ping\"}");
            }
        }

        private void Handle(LudoSocket.SocketEvent ev)
        {
            switch (ev.Kind)
            {
                case LudoSocket.EventKind.Open:
                    _backoff = 1f;
                    SendHello();
                    break;
                case LudoSocket.EventKind.Message:
                    ServerMessage msg;
                    try { msg = JsonUtility.FromJson<ServerMessage>(ev.Data); }
                    catch (Exception e)
                    {
                        Debug.LogWarning($"[Online] Bad message: {e.Message}");
                        return;
                    }
                    if (msg == null || string.IsNullOrEmpty(msg.t)) return;
                    if (msg.t == "welcome")
                    {
                        // A repeated hello on an open socket is answered too, but nothing reconnected.
                        var fresh = !IsReady;
                        PlayerId = msg.playerId;
                        IsReady = true;
                        _pingAt = Time.unscaledTime + 20f;
                        if (WebBridge.HasSession) Profile.SetCoins(msg.coins);
                        if (fresh) ConnectionChanged?.Invoke(true);
                        var ready = _onReady;
                        _onReady = null;
                        ready?.Invoke();
                    }
                    if (msg.t == "room") Room = msg;
                    else if (msg.t == "kicked" || msg.t == "matchStart") Room = null;
                    if (!InMatchScreen)
                    {
                        if (msg.t == "matchStart") Backlog.Clear();
                        else if (IsMatchMessage(msg.t)) Backlog.Enqueue(msg);
                    }
                    if (msg.t != "pong") MessageReceived?.Invoke(msg);
                    break;
                case LudoSocket.EventKind.Error:
                    Debug.LogWarning($"[Online] {ev.Data}");
                    break;
                case LudoSocket.EventKind.Close:
                    CloseSocket();
                    if (StayConnected)
                    {
                        _reconnectAt = Time.unscaledTime + _backoff;
                        _backoff = Mathf.Min(_backoff * 2f, 8f);
                    }
                    break;
            }
        }

        private void SendHello()
        {
            var d = Profile.Data;
            var hello = new HelloMessage
            {
                token = WebBridge.Token,
                deviceId = d.deviceId,
                name = d.name,
                avatar = d.avatar,
                frame = d.frame,
                level = Profile.Level,
                country = WebBridge.GetParam("country"),
                coins = d.coins,
            };
            SendRaw(JsonUtility.ToJson(hello));
        }

        private void SendRaw(string json)
        {
            if (_socket == null || !_socket.Send(json)) Debug.LogWarning("[Online] Send failed (not connected).");
        }

        private static string VariantName(GameVariant v) =>
            v == GameVariant.Quick ? "quick" : v == GameVariant.Team ? "team" : "classic";

        // The socket stays open between games, so hello again first: the name, level
        // and coins may have changed since we connected.
        public void Queue(GameVariant variant, int players, int fee)
        {
            SendHello();
            SendRaw(JsonUtility.ToJson(new TableMessage { t = "queue", variant = VariantName(variant), players = players, fee = fee }));
        }

        public void CancelQueue() => SendRaw("{\"t\":\"cancel\"}");

        public void CreateRoom(GameVariant variant, int players, int fee)
        {
            SendHello();
            SendRaw(JsonUtility.ToJson(new TableMessage { t = "createRoom", variant = VariantName(variant), players = players, fee = fee }));
        }

        public void JoinRoom(string code)
        {
            SendHello();
            SendRaw(JsonUtility.ToJson(new CodeMessage { code = code }));
        }

        public void StartRoom() => SendRaw("{\"t\":\"startRoom\"}");
        public void LeaveRoom()
        {
            Room = null;
            SendRaw("{\"t\":\"leaveRoom\"}");
        }

        // Friends
        public void RequestFriends() => SendRaw("{\"t\":\"friends\"}");
        public void SearchPlayers(string text) => SendRaw(JsonUtility.ToJson(new SearchMessage { text = text }));
        public void AddFriend(string id) => SendAbout("addFriend", id);
        public void RemoveFriend(string id) => SendAbout("removeFriend", id);
        /// <summary>Invites a friend into the room we are waiting in.</summary>
        public void InviteFriend(string id) => SendAbout("inviteFriend", id);
        /// <summary>Reports a player at our table.</summary>
        public void Report(string id) => SendAbout("report", id);

        private void SendAbout(string type, string id) => SendRaw(JsonUtility.ToJson(new PlayerMessage { t = type, id = id }));

        /// <summary>Host only: remove a guest from the room.</summary>
        public void KickGuest(string playerId) => SendAbout("kickGuest", playerId);
        public void Roll() => SendRaw("{\"t\":\"roll\"}");
        public void Move(int pawn) => SendRaw(JsonUtility.ToJson(new MoveMessage { pawn = pawn }));
        public void Emote(string id) => SendRaw(JsonUtility.ToJson(new EmoteMessage { id = id }));
        public void LeaveMatch()
        {
            SendRaw("{\"t\":\"leave\"}");
            Profile.SetActiveMatch("");
        }

        /// <summary>Take our seat back from the bot that covered missed turns.</summary>
        public void TakeSeatBack() => SendRaw("{\"t\":\"back\"}");

        private void OnDestroy() => CloseSocket();
    }
}
