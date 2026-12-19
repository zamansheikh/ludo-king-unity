using RoyalLudo.App;
using RoyalLudo.Core;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Play with Friends (Figma 2.5): create or join a private room.</summary>
    public sealed class FriendsScreen : UiScreen
    {
        public override void Build()
        {
            Widgets.Header(Root, Router, "Play with Friends");
            Card("Create", FrameStyle.GameBlue, "friends", "Create Room", 100, () => Router.Show(() => new CreateRoomScreen(), true));
            Card("Join", FrameStyle.GamePurple, "invite", "Join Room", 552, () => Router.Show(() => new JoinRoomScreen(), true));

            Widgets.Section(Root, "Friends online", 100, 886);
            // There is no friends list on the server yet, so this shows the Figma empty state
            // in miniature with a way to bring friends in.
            var strip = Ui.Frame(Root, FrameStyle.GameTeal, 30f, "FriendsOnline").Place(100, 966, 880, 360);
            Ui.Image(strip.transform, Sprites.Icon("add_friend"), null, "Icon").Place(40, 36, 154, 154);
            Ui.Label(strip.transform, "No friends online", 44, Theme.GoldLight, true, TextAnchor.MiddleLeft, "Title").Place(224, 50, 620, 64);
            Ui.Label(strip.transform, "Create a room and share its code.", 32, Theme.Ivory, false, TextAnchor.MiddleLeft, "Hint").Place(224, 118, 620, 60);
            Ui.GameButton(strip.transform, "Share Invite", FrameStyle.GameGreen, () =>
            {
                WebBridge.ShareRoom("");
                if (!WebBridge.IsEmbedded) Router.Toast("Create a room, then share its code.");
            }, 40).Place(40, 222, 800, 110);
        }

        private void Card(string name, FrameStyle style, string icon, string label, float x, System.Action onTap)
        {
            var card = Ui.Node(Root, "Card_" + name).Place(x, 474, 428, 358);
            Ui.Frame(card, style, 30f, "Face").Stretch().Tappable(onTap);
            Ui.Image(card, Sprites.Icon(icon), null, "Icon").Place(102, 14, 224, 224);
            Ui.Label(card, label, 50, Theme.Ivory, true, TextAnchor.MiddleCenter, "Label").Place(0, 244, 428, 78);
        }
    }

    /// <summary>Shared server plumbing for the create / join screens.</summary>
    public abstract class RoomRequestScreen : UiScreen
    {
        private bool _waiting;

        public override void OnShow() => OnlineClient.Instance.MessageReceived += OnMessage;
        public override void OnHide() => OnlineClient.Instance.MessageReceived -= OnMessage;

        protected void Send(System.Action request)
        {
            _waiting = true;
            OnlineClient.Instance.EnsureConnected(request);
            Tween.Delay(8f, () =>
            {
                if (!_waiting || Router.Current != this) return;
                _waiting = false;
                if (!OnlineClient.Instance.IsReady)
                {
                    OnlineClient.Instance.Disconnect();
                    Router.Info("Connection lost", null, "Retry", null, "wifi_off");
                }
            });
        }

        private void OnMessage(ServerMessage m)
        {
            if (m.t == "room")
            {
                _waiting = false;
                Router.Show(() => new RoomScreen(m), true);
            }
            else if (m.t == "error")
            {
                _waiting = false;
                switch (m.code)
                {
                    case "no_room":
                        Router.Info("Room not found", null, "Try Again", null, "lock");
                        break;
                    case "room_full":
                        Router.Info("Room is full", null, "Back to Lobby", () => Router.ShowHome(), "friends");
                        break;
                    case "no_coins":
                    case "bad_fee":
                        OnlineSetupScreen.NotEnoughCoins(Router, m.fee);
                        break;
                    default:
                        Router.Toast(m.message, 2.2f, ScreenRouter.ToastKind.Error);
                        break;
                }
            }
        }
    }

    /// <summary>Create Room (Figma 3.1): seats, entry fee and game mode.</summary>
    public sealed class CreateRoomScreen : RoomRequestScreen
    {
        private static readonly string[] Modes = { "Classic", "Quick", "Team" };
        private int _players = 4;
        private int _fee;
        private GameVariant _variant = GameVariant.Classic;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Create Room");
            Ui.Label(Root, "Players", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Players").Place(90, 452, 900, 72);
            var players = Widgets.Choice(Root, "Players", new[] { "2 Players", "3 Players", "4 Players" }, _players - 2, i => _players = i + 2, 100, 532, 880, 108, 12f, 35);
            Ui.Label(Root, "Entry fee", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Fee").Place(90, 662, 900, 72);
            var fees = OnlineSetupScreen.Fees;
            var labels = new string[fees.Length];
            for (var i = 0; i < fees.Length; i++) labels[i] = fees[i] == 0 ? "Free" : fees[i].ToString("N0");
            Widgets.Choice(Root, "Fee", labels, 0, i => _fee = fees[i], 100, 742, 880, 108, 12f, 30);
            Ui.Label(Root, "Game mode", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Mode").Place(90, 882, 900, 72);
            UiButton mode = null;
            mode = Ui.GameButton(Root, Modes[0] + "     ▾", FrameStyle.GameWhite, () =>
            {
                _variant = (GameVariant)(((int)_variant + 1) % Modes.Length);
                mode.Label.text = Modes[(int)_variant] + "     ▾";
                players.gameObject.SetActive(_variant != GameVariant.Team);
                if (_variant == GameVariant.Team) _players = 4;
            }, 44);
            mode.Place(100, 968, 880, 116);
            Ui.GameButton(Root, "Create Room", FrameStyle.GameGreen, Create, 44).Place(100, 1192, 880, 116);
        }

        private void Create()
        {
            if (Profile.Data.coins < _fee)
            {
                OnlineSetupScreen.NotEnoughCoins(Router, _fee);
                return;
            }
            var variant = _variant;
            var players = _players;
            var fee = _fee;
            Send(() => OnlineClient.Instance.CreateRoom(variant, players, fee));
        }
    }

    /// <summary>Join Room (Figma 3.3): six code tiles and an on-screen keypad.</summary>
    public sealed class JoinRoomScreen : RoomRequestScreen
    {
        private const string Keys = "1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        private readonly Text[] _tiles = new Text[6];
        private string _code = "";

        public override void Build()
        {
            Widgets.Header(Root, Router, "Join Room");
            for (var i = 0; i < 6; i++)
            {
                var tile = Ui.Frame(Root, FrameStyle.GameWhite, 30f, "Tile_" + i).Place(100 + i * 148.8f, 456, 137, 118);
                _tiles[i] = Ui.Label(tile.transform, "", 44, Theme.Hex("093639"), true, TextAnchor.MiddleCenter, "Char").Stretch();
            }
            Ui.Label(Root, "Room code", 36, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Caption").Place(90, 586, 900, 60);
            for (var k = 0; k < Keys.Length; k++)
            {
                var c = Keys[k];
                Ui.GameButton(Root, c.ToString(), FrameStyle.GameMenu, () => Type(c), 38, false)
                    .Place(98 + (k % 9) * 99f, 662 + (k / 9) * 108f, 96, 100);
            }
            Ui.GameButton(Root, "Join", FrameStyle.GameGreen, Join, 40).Place(100, 1172, 428, 120);
            Ui.GameButton(Root, "Delete", FrameStyle.GameWhite, () =>
            {
                if (_code.Length > 0) _code = _code.Substring(0, _code.Length - 1);
                Paint();
            }, 40).Place(552, 1172, 428, 120);
            Paint();
        }

        private void Type(char c)
        {
            if (_code.Length >= 6) return;
            _code += c;
            Paint();
            if (_code.Length == 6) Join();
        }

        private void Paint()
        {
            for (var i = 0; i < 6; i++) _tiles[i].text = i < _code.Length ? _code[i].ToString() : "";
        }

        private void Join()
        {
            if (_code.Length != 6)
            {
                Router.Toast("Room codes have 6 letters and numbers.", 2.2f, ScreenRouter.ToastKind.Error);
                return;
            }
            var code = _code;
            Send(() => OnlineClient.Instance.JoinRoom(code));
        }
    }

    /// <summary>Room (Figma 3.2 / 3.5): the code to share, who's in, and Start for the host.</summary>
    public sealed class RoomScreen : UiScreen
    {
        private ServerMessage _room;
        private RectTransform _seats;
        private UiButton _start;
        private Text _cancelLabel;

        public RoomScreen(ServerMessage room) => _room = room;

        private bool IsHost => OnlineClient.Instance != null && _room.hostId == OnlineClient.Instance.PlayerId;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Room Code", Leave);
            var plate = Ui.Frame(Root, FrameStyle.GameGold, 30f, "Code").Place(112, 454, 700, 132);
            Ui.Label(plate.transform, _room.code, 68, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            var copy = Ui.Image(Root, Sprites.Icon("copy"), null, "Copy").Place(834, 454, 132, 132);
            copy.Tappable(() =>
            {
                WebBridge.CopyToClipboard(_room.code);
                Router.Toast("Code copied", 2f, ScreenRouter.ToastKind.Success);
            });
            Ui.GameButton(Root, "Share Invite", FrameStyle.GameBlue, () =>
            {
                WebBridge.ShareRoom(_room.code);
                if (!WebBridge.IsEmbedded) Router.Toast("Invite sent", 2f, ScreenRouter.ToastKind.Success);
            }, 44).Place(100, 612, 880, 116);

            _seats = Ui.Node(Root, "Seats").Place(0, 0, 1080, 1440);
            _start = Ui.GameButton(Root, "Start Game", FrameStyle.GameGreen, () => OnlineClient.Instance.StartRoom(), 44);
            _start.Place(100, 1058, 880, 116);
            var cancel = Ui.GameButton(Root, "Cancel Room", FrameStyle.GameRed, Leave, 44);
            cancel.Place(100, 1204, 880, 116);
            _cancelLabel = cancel.Label;
            Refresh();
        }

        private void Refresh()
        {
            Ui.Clear(_seats);
            var colors = GameConfig.ForPlayers(_room.players, (GameVariant)_room.variant).Seats;
            var n = colors.Length;
            var left = 540f - (n * 220f - 56f) / 2f;
            for (var i = 0; i < n; i++)
            {
                var x = left + i * 220f;
                var cell = Ui.Node(_seats, "Seat_" + i).Place(x - 15, 748, 196, 270);
                var member = i < _room.members.Length ? _room.members[i] : null;
                var sprite = member != null ? Sprites.Avatar(member.avatar) : Sprites.Avatar(1 + i * 7 % 24);
                var ring = Ui.SeatAvatar(cell, colors[i], sprite).Place(15, 26, 164, 164);
                if (member == null) ring.gameObject.GetOrAdd<CanvasGroup>().alpha = 0.22f;
                Ui.Label(cell, member != null ? member.name : "Waiting...", 32, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name")
                    .Place(0, 206, 196, 58).resizeTextForBestFit = true;
                if (member != null && member.id == _room.hostId)
                    Ui.Image(cell, Sprites.Icon("crown"), null, "Host").Place(106, 0, 94, 94);
                if (member != null && IsHost && member.id != _room.hostId)
                {
                    var id = member.id;
                    var name = member.name;
                    var kick = Ui.Frame(cell, Theme.Hex("AD1733"), Theme.Hex("AD1733"), 32f, "Remove").Place(0, 20, 64, 64);
                    Ui.Label(kick.transform, "×", 48, Theme.Ivory, true, TextAnchor.MiddleCenter, "X").Stretch();
                    kick.Tappable(() => Router.Confirm("Remove guest?", $"{name} will leave the room.", "Remove", "Keep",
                        () => OnlineClient.Instance.KickGuest(id), null, true));
                }
            }
            var ready = _room.members.Length >= 2;
            _start.gameObject.SetActive(true);
            _start.Interactable = IsHost && ready;
            ((RoyalFrame)_start.Target).Style = IsHost && ready ? FrameStyle.GameGreen : FrameStyle.GameDisabled;
            _start.Label.text = IsHost ? (_room.members.Length >= n ? "Start Game" : ready ? "Start Game (bots fill)" : "Start Game") : "Waiting for host...";
            _start.GetComponent<CanvasGroup>().alpha = IsHost && ready ? 1f : 0.5f;
            _cancelLabel.text = IsHost ? "Cancel Room" : "Leave Room";
        }

        public override void OnShow() => OnlineClient.Instance.MessageReceived += OnMessage;
        public override void OnHide() => OnlineClient.Instance.MessageReceived -= OnMessage;

        public override bool OnBack()
        {
            Leave();
            return true;
        }

        private void Leave()
        {
            OnlineClient.Instance.LeaveRoom();
            Router.Back();
        }

        private void OnMessage(ServerMessage m)
        {
            switch (m.t)
            {
                case "room":
                    _room = m;
                    Refresh();
                    break;
                case "kicked":
                    Router.Back();
                    Router.Info("Removed from room", "The host removed you from the room.", "OK", null, "friends");
                    break;
                case "matchStart":
                    Profile.SetCoins(m.coins);
                    var setup = MatchSetup.FromServer(m, MatchMode.Friends);
                    Router.Show(() => new VsScreen(setup));
                    break;
                case "error":
                    Router.Toast(m.message, 2.2f, ScreenRouter.ToastKind.Error);
                    break;
            }
        }
    }
}
