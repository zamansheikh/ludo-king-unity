using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
#if !UNITY_WEBGL || UNITY_EDITOR
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
#endif

namespace RoyalLudo.Net
{
    /// <summary>
    /// Text WebSocket that works in WebGL (through LudoSocket.jslib) and in the
    /// Editor / desktop (through ClientWebSocket). Events are queued and handed
    /// out on the main thread by <see cref="Poll"/>.
    /// </summary>
    public sealed class LudoSocket : IDisposable
    {
        public enum EventKind { Open, Message, Error, Close }

        public readonly struct SocketEvent
        {
            public readonly EventKind Kind;
            public readonly string Data;

            public SocketEvent(EventKind kind, string data)
            {
                Kind = kind;
                Data = data;
            }
        }

        public bool IsOpen { get; private set; }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] private static extern int LudoSocketOpen(string url);
        [DllImport("__Internal")] private static extern int LudoSocketSend(int id, string text);
        [DllImport("__Internal")] private static extern string LudoSocketPoll(int id);
        [DllImport("__Internal")] private static extern void LudoSocketClose(int id);

        private int _id;

        public void Connect(string url) => _id = LudoSocketOpen(url);

        public bool Send(string text) => _id != 0 && LudoSocketSend(_id, text) == 1;

        public bool Poll(out SocketEvent ev)
        {
            ev = default;
            if (_id == 0) return false;
            var raw = LudoSocketPoll(_id);
            if (string.IsNullOrEmpty(raw)) return false;
            var data = raw.Length > 2 ? raw.Substring(2) : string.Empty;
            switch (raw[0])
            {
                case 'o': IsOpen = true; ev = new SocketEvent(EventKind.Open, data); break;
                case 'm': ev = new SocketEvent(EventKind.Message, data); break;
                case 'e': ev = new SocketEvent(EventKind.Error, data); break;
                default: IsOpen = false; ev = new SocketEvent(EventKind.Close, data); break;
            }
            return true;
        }

        public void Dispose()
        {
            if (_id != 0) LudoSocketClose(_id);
            _id = 0;
            IsOpen = false;
        }
#else
        private readonly ConcurrentQueue<SocketEvent> _events = new ConcurrentQueue<SocketEvent>();
        private ClientWebSocket _ws;
        private CancellationTokenSource _cts;

        public void Connect(string url)
        {
            _cts = new CancellationTokenSource();
            _ws = new ClientWebSocket();
            _ = Run(new Uri(url), _ws, _cts.Token);
        }

        private async Task Run(Uri uri, ClientWebSocket ws, CancellationToken ct)
        {
            try
            {
                await ws.ConnectAsync(uri, ct);
                _events.Enqueue(new SocketEvent(EventKind.Open, string.Empty));
                var buffer = new byte[16 * 1024];
                var builder = new StringBuilder();
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
                    if (result.MessageType == WebSocketMessageType.Close) break;
                    builder.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));
                    if (!result.EndOfMessage) continue;
                    _events.Enqueue(new SocketEvent(EventKind.Message, builder.ToString()));
                    builder.Clear();
                }
            }
            catch (Exception e)
            {
                if (!ct.IsCancellationRequested) _events.Enqueue(new SocketEvent(EventKind.Error, e.Message));
            }
            _events.Enqueue(new SocketEvent(EventKind.Close, "1006"));
        }

        public bool Send(string text)
        {
            if (_ws == null || _ws.State != WebSocketState.Open) return false;
            var bytes = Encoding.UTF8.GetBytes(text);
            _ = _ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
            return true;
        }

        public bool Poll(out SocketEvent ev)
        {
            if (!_events.TryDequeue(out ev)) return false;
            if (ev.Kind == EventKind.Open) IsOpen = true;
            if (ev.Kind == EventKind.Close) IsOpen = false;
            return true;
        }

        public void Dispose()
        {
            IsOpen = false;
            try
            {
                _cts?.Cancel();
                _ws?.Abort();
                _ws?.Dispose();
            }
            catch
            {
                // Already closed.
            }
            _ws = null;
        }
#endif
    }
}
