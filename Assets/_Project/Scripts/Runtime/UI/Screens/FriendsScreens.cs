using System.Linq;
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
        private RectTransform _online;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Play with Friends");
            Card("Create", FrameStyle.GameBlue, "friends", "Create Room", 100, () => Router.Show(() => new CreateRoomScreen(), true));
            Card("Join", FrameStyle.GamePurple, "invite", "Join Room", 552, () => Router.Show(() => new JoinRoomScreen(), true));

            Widgets.Section(Root, "Friends online", 100, 886);
            _online = Ui.Node(Root, "Online").Place(0, 0, 1080, 1440);
            Refresh();
        }

        public override void OnShow()
        {
            FriendBook.Changed += Refresh;
            var client = OnlineClient.Instance;
            client.EnsureConnected(client.RequestFriends);
        }

        public override void OnHide() => FriendBook.Changed -= Refresh;

        /// <summary>Up to four friends to invite, or a way to find some.</summary>
        private void Refresh()
        {
            Ui.Clear(_online);
            var friends = FriendBook.OnlineFriends.Take(4).ToList();
            for (var i = 0; i < friends.Count; i++)
            {
                var friend = friends[i];
                var x = 100 + i * 224;
                Ui.AvatarCircle(_online, Sprites.Avatar(Mathf.Clamp(friend.avatar, 1, 24)), "Avatar_" + i).Place(x + 34, 978, 140, 140);
                Ui.Frame(_online, Theme.Hex("35B44A"), Theme.Hex("35B44A"), 20f, "Dot_" + i, 3f).Place(x + 136, 1086, 40, 40);
                Ui.Label(_online, friend.name, 36, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name_" + i).Place(x, 1134, 208, 60).Shrink(22);
                Ui.GameButton(_online, "Invite", FrameStyle.GameGreen, () => Router.Show(() => new CreateRoomScreen(friend.id), true), 38, false)
                    .Place(x, 1210, 208, 104);
            }
            if (friends.Count > 0) return;
            var strip = Ui.Frame(_online, FrameStyle.GameTeal, 30f, "Nobody").Place(100, 966, 880, 360);
            Ui.Image(strip.transform, Sprites.Icon("add_friend"), null, "Icon").Place(40, 36, 154, 154);
            Ui.Label(strip.transform, "No friends online", 44, Theme.GoldLight, true, TextAnchor.MiddleLeft, "Title").Place(224, 50, 620, 64);
            Ui.Label(strip.transform, "Create a room and share its code.", 32, Theme.Ivory, false, TextAnchor.MiddleLeft, "Hint").Place(224, 118, 620, 60);
            Ui.GameButton(strip.transform, "Add friend", FrameStyle.GameGreen, () => Router.Show(() => new FriendListScreen(), true), 40).Place(40, 222, 800, 110);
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
        private System.Action _request;

        public override void OnShow() => OnlineClient.Instance.MessageReceived += OnMessage;
        public override void OnHide() => OnlineClient.Instance.MessageReceived -= OnMessage;

        protected void Send(System.Action request)
        {
            _waiting = true;
            _request = request;
            OnlineClient.Instance.EnsureConnected(request);
            Tween.Delay(8f, () =>
            {
                if (!_waiting || Router.Current != this) return;
                _waiting = false;
                if (!OnlineClient.Instance.IsReady)
                {
                    OnlineClient.Instance.ClearPending();
                    Router.Info("Connection lost", null, "Retry", () => Send(_request), "wifi_off");
                }
            });
        }

        /// <summary>A friend to invite as soon as the room exists.</summary>
        protected virtual string InviteOnOpen => null;

        protected virtual void RoomNotFound() => Router.Info("Room not found", null, "Try Again", null, "lock");

        private void OnMessage(ServerMessage m)
        {
            if (m.t == "room")
            {
                _waiting = false;
                var guest = InviteOnOpen;
                Router.Show(() => new RoomScreen(m, guest), true);
            }
            else if (m.t == "error")
            {
                _waiting = false;
                switch (m.code)
                {
                    case "no_room":
                        RoomNotFound();
                        break;
                    case "room_full":
                        Router.Info("Room is full", null, "Back to Lobby", () => Router.ShowHome(), "friends");
                        break;
                    case "no_coins":
                    case "bad_fee":
                        OnlineSetupScreen.NotEnoughCoins(Router, m.fee);
                        break;
                    case "bad_token": // the session dialog is already open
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
        // Remembered while the game runs, so coming back shows the last choice.
        private static int _players = 4;
        private static int _fee;
        private static GameVariant _variant = GameVariant.Classic;
        private readonly string _guest;

        public CreateRoomScreen(string guest = null) => _guest = guest;

        protected override string InviteOnOpen => _guest;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Create Room");
            Ui.Label(Root, "Players", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Players").Place(90, 452, 900, 72);
            var players = Widgets.Choice(Root, "Players", new[] { "2 Players", "3 Players", "4 Players" }, _players - 2, i => _players = i + 2, 100, 532, 880, 108, 12f, 35);
            // Team is always four seats: say so instead of offering a choice.
            var teams = Ui.GameButton(Root, "2 vs 2", FrameStyle.GameGreen, null, 35, false).Place(100, 532, 880, 108);
            void ShowPlayers()
            {
                players.gameObject.SetActive(_variant != GameVariant.Team);
                teams.gameObject.SetActive(_variant == GameVariant.Team);
            }
            ShowPlayers();
            Ui.Label(Root, "Entry fee", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Fee").Place(90, 662, 900, 72);
            var fees = OnlineSetupScreen.Fees;
            var labels = new string[fees.Length];
            for (var i = 0; i < fees.Length; i++) labels[i] = fees[i] == 0 ? "Free" : fees[i].ToString("N0");
            Widgets.Choice(Root, "Fee", labels, System.Array.IndexOf(fees, _fee), i => _fee = fees[i], 100, 742, 880, 108, 12f, 30);
            Ui.Label(Root, "Game mode", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Section_Mode").Place(90, 882, 900, 72);
            UiButton mode = null;
            mode = Ui.GameButton(Root, Modes[(int)_variant], FrameStyle.GameWhite, () =>
            {
                _variant = (GameVariant)(((int)_variant + 1) % Modes.Length);
                mode.Label.text = Modes[(int)_variant];
                mode.DropArrow(880);
                ShowPlayers();
            }, 44);
            mode.Place(100, 968, 880, 116);
            mode.DropArrow(880);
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
            var players = variant == GameVariant.Team ? 4 : _players;
            var fee = _fee;
            Send(() => OnlineClient.Instance.CreateRoom(variant, players, fee));
        }
    }

    /// <summary>Join Room (Figma 3.3): six code tiles and an on-screen keypad.</summary>
    public sealed class JoinRoomScreen : RoomRequestScreen
    {
        private const string Keys = "1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        private readonly Text[] _tiles = new Text[6];
        private readonly RoomInvite _invite;
        private Text _caption;
        private string _code = "";

        /// <param name="invite">A friend's invitation to join with right away.</param>
        public JoinRoomScreen(RoomInvite invite = null) => _invite = invite;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Join Room");
            for (var i = 0; i < 6; i++)
            {
                var tile = Ui.Frame(Root, FrameStyle.GameWhite, 30f, "Tile_" + i).Place(100 + i * 148.8f, 456, 137, 118);
                _tiles[i] = Ui.Label(tile.transform, "", 44, Theme.Hex("093639"), true, TextAnchor.MiddleCenter, "Char").Stretch();
            }
            _caption = Ui.Label(Root, "Room code", 36, Theme.GoldLight, false, TextAnchor.MiddleCenter, "Caption").Place(90, 586, 900, 60);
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

        public override void OnShow()
        {
            base.OnShow();
            if (_invite == null || _invite.Used) return;
            FriendBook.Take(_invite);
            _code = _invite.Code;
            Paint();
            Join();
        }

        /// <summary>Figma 3.3b: said right under the code.</summary>
        protected override void RoomNotFound()
        {
            _caption.text = "Room not found";
            _caption.color = Theme.Hex("FF9A8B");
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
            _caption.text = "Room code";
            _caption.color = Theme.GoldLight;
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

    /// <summary>
    /// A friends room: the code to share while seats are free (Figma 3.2), then
    /// "Room Ready" with everyone's card once it is full (Figma 3.5).
    /// </summary>
    public sealed class RoomScreen : UiScreen
    {
        private ServerMessage _room;
        private readonly string _guest;
        private RectTransform _view;
        private Text _title;
        private bool _dropped;

        /// <param name="guest">A friend to invite once the room is open.</param>
        public RoomScreen(ServerMessage room, string guest = null)
        {
            _room = room;
            _guest = guest;
        }

        private bool IsHost => OnlineClient.Instance != null && _room.hostId == OnlineClient.Instance.PlayerId;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Room Code", Leave);
            _title = Root.Find("TitlePlate/Title").GetComponent<Text>();
            _view = Ui.Node(Root, "View").Place(0, 0, 1080, 1440);
            Refresh();
        }

        private void Refresh()
        {
            Ui.Clear(_view);
            var seats = GameConfig.ForPlayers(_room.players, (GameVariant)_room.variant).Seats;
            var full = _room.members.Length >= seats.Length;
            _title.text = full ? "Room Ready" : "Room Code";
            if (full) BuildReady(seats);
            else BuildWaiting(seats);
        }

        // ── Waiting for players (Figma 3.2) ────────────────────────────────
        private void BuildWaiting(PlayerColor[] colors)
        {
            var plate = Ui.Frame(_view, FrameStyle.GameGold, 30f, "Code").Place(112, 454, 700, 132);
            Ui.Label(plate.transform, _room.code, 68, Theme.Ivory, true, TextAnchor.MiddleCenter, "Text").Stretch();
            Ui.Image(_view, Sprites.Icon("copy"), null, "Copy").Place(834, 454, 132, 132).Tappable(() =>
            {
                WebBridge.CopyToClipboard(_room.code);
                Router.Toast("Code copied", 2f, ScreenRouter.ToastKind.Success);
            });
            Ui.GameButton(_view, "Share Invite", FrameStyle.GameBlue, () =>
            {
                WebBridge.ShareRoom(_room.code);
                if (WebBridge.IsEmbedded) return;
                WebBridge.CopyToClipboard(_room.code);
                Router.Toast("Code copied. Send it to a friend!", 2f, ScreenRouter.ToastKind.Success);
            }, 44).Place(100, 612, 880, 116);

            var n = colors.Length;
            var left = 540f - (n * 220f - 56f) / 2f;
            for (var i = 0; i < n; i++)
            {
                var cell = Ui.Node(_view, "Seat_" + i).Place(left + i * 220f - 15, 748, 196, 270);
                var member = i < _room.members.Length ? _room.members[i] : null;
                var ring = Ui.SeatAvatar(cell, colors[i], Sprites.Avatar(member?.avatar ?? 1 + i * 7 % 24)).Place(15, 26, 164, 164);
                ring.gameObject.GetOrAdd<CanvasGroup>().alpha = member == null ? 0.22f : 1f;
                Ui.Label(cell, member != null ? member.name : "Waiting...", 32, Theme.Ivory, false, TextAnchor.MiddleCenter, "Name")
                    .Place(0, 206, 196, 58).Shrink(20);
                if (member == null)
                {
                    // An empty seat is also the way to invite a friend.
                    Ui.Image(cell, Sprites.Icon("add_friend"), null, "Add").Place(57, 68, 80, 80);
                    Ui.Rect(cell, Color.clear, "Hit").Stretch().Tappable(() => InviteFriendsPopup.Open(Router, _room.members));
                }
                else if (member.id == _room.hostId)
                {
                    Ui.Image(cell, Sprites.Icon("crown"), null, "Host").Place(106, 0, 94, 94);
                }
                else if (IsHost)
                {
                    RemoveButton(cell, member, 0, 20);
                }
            }

            var ready = IsHost && _room.members.Length >= 2;
            var start = Ui.GameButton(_view, !IsHost ? "Waiting for host..." : ready ? "Start Game (bots fill)" : "Start Game",
                ready ? FrameStyle.GameGreen : FrameStyle.GameDisabled, () =>
                {
                    if (ready) OnlineClient.Instance.StartRoom();
                }, 44);
            start.Place(100, 1058, 880, 116);
            start.gameObject.GetOrAdd<CanvasGroup>().alpha = ready ? 1f : 0.5f;
            Ui.GameButton(_view, IsHost ? "Cancel Room" : "Leave Room", FrameStyle.GameRed, Leave, 44).Place(100, 1204, 880, 116);
        }

        // ── Everyone is here (Figma 3.5) ───────────────────────────────────
        private void BuildReady(PlayerColor[] colors)
        {
            for (var i = 0; i < colors.Length; i++)
            {
                var member = _room.members[i];
                var x = i % 2 == 0 ? 108 : 554;
                var y = colors.Length == 2 ? 622 : 462 + i / 2 * 326;
                var card = Ui.Frame(_view, Ui.SeatStyle(colors[i]), 30f, "Card_" + i).Place(x, y, 418, 284).transform;
                Ui.SeatAvatar(card, colors[i], Sprites.Avatar(member.avatar)).Place(128, 18, 162, 162);
                Ui.Image(card, Sprites.Icon("check"), null, "Check").Place(316, 16, 84, 84);
                var ink = colors[i] == PlayerColor.Yellow ? Theme.Hex("093639") : Theme.Ivory;
                Ui.Label(card, member.level > 0 ? $"{member.name}  \u2022  Lv {member.level}" : member.name, 37, ink, false, TextAnchor.MiddleCenter, "Name")
                    .Place(8, 190, 402, 76).Shrink(22);
                if (member.id == _room.hostId) Ui.Image(card, Sprites.Icon("crown"), null, "Host").Place(18, 16, 90, 90);
                else if (IsHost) RemoveButton(card, member, 14, 14);
            }
            Ui.Label(_view, "All players are ready!", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "Ready").Place(90, 1076, 900, 72);
            if (IsHost) Ui.GameButton(_view, "Start Game", FrameStyle.GameGreen, () => OnlineClient.Instance.StartRoom(), 44).Place(100, 1194, 880, 116);
            else Ui.Label(_view, "Waiting for host...", 44, Theme.Ivory, true, TextAnchor.MiddleCenter, "WaitingForHost").Place(90, 1206, 900, 72);
        }

        private void RemoveButton(Transform parent, MemberInfo member, float x, float y)
        {
            var kick = Ui.Frame(parent, Theme.Hex("AD1733"), Theme.Hex("AD1733"), 32f, "Remove").Place(x, y, 64, 64);
            kick.raycastTarget = true;
            Ui.Label(kick.transform, "\u00D7", 48, Theme.Ivory, true, TextAnchor.MiddleCenter, "X").Stretch();
            kick.Tappable(() => AskToRemove(member));
        }

        /// <summary>Figma 3.5e: the guest's face, Cancel and Remove.</summary>
        private void AskToRemove(MemberInfo member)
        {
            var layer = Router.OpenPopup("RemoveGuest", false);
            var panel = Ui.Frame(layer, FrameStyle.GameTeal, 48f, "Panel").Place(72, 356, 936, 740);
            panel.raycastTarget = true;
            Tween.Pop(panel.transform);
            var p = panel.transform;
            Ui.AvatarCircle(p, Sprites.Avatar(member.avatar), "Avatar").Place(344, 36, 248, 248);
            Ui.Label(p, $"Remove {member.name} from the room?", 48, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(20, 312, 896, 96).Shrink(30);
            Ui.GameButton(p, "Cancel", FrameStyle.GameMenu, () => Router.ClosePopup(layer), 46).Place(76, 542, 380, 120);
            Ui.GameButton(p, "Remove", FrameStyle.GameRed, () =>
            {
                Router.ClosePopup(layer);
                OnlineClient.Instance.KickGuest(member.id);
            }, 46).Place(480, 542, 380, 120);
        }

        public override void OnShow()
        {
            var client = OnlineClient.Instance;
            client.MessageReceived += OnMessage;
            client.ConnectionChanged += OnConnection;
            if (client.Room == null)
            {
                // Removed, or the room closed, while another page was open.
                Router.Toast("You are no longer in the room.");
                Router.Back();
            }
            else if (client.Room != _room)
            {
                _room = client.Room;
                Refresh();
            }
            else if (_guest != null)
            {
                client.InviteFriend(_guest);
            }
        }

        public override void OnHide()
        {
            OnlineClient.Instance.MessageReceived -= OnMessage;
            OnlineClient.Instance.ConnectionChanged -= OnConnection;
        }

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

        /// <summary>The server frees our seat when the connection drops, so take one again.</summary>
        private void OnConnection(bool connected)
        {
            if (connected && _dropped) OnlineClient.Instance.JoinRoom(_room.code);
            else if (!connected) Router.Toast("Reconnecting...", 2.4f, ScreenRouter.ToastKind.Error);
            _dropped = !connected;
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
                case "error" when m.code is "no_room" or "room_full":
                    OnlineClient.Instance.LeaveRoom();
                    Router.Back();
                    Router.Info(m.code == "no_room" ? "Room closed" : "Room is full", null, "OK", null, "friends");
                    break;
                case "error" when m.code != "bad_token":
                    Router.Toast(m.message, 2.2f, ScreenRouter.ToastKind.Error);
                    break;
            }
        }
    }
}
