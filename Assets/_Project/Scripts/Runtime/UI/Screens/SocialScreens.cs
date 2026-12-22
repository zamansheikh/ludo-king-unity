using System;
using System.Collections.Generic;
using System.Linq;
using RoyalLudo.App;
using RoyalLudo.Net;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.UI.Screens
{
    /// <summary>Friends (Figma 11.5): search, requests, friends and people played with lately.</summary>
    public sealed class FriendListScreen : UiScreen
    {
        private const int PerPage = 5;
        private const float RefreshSeconds = 10f;

        private RectTransform _list;
        private FriendInfo[] _found;
        private string _query = "";
        private int _page;
        private float _t;
        private bool _late;

        public override void Build()
        {
            Widgets.Header(Root, Router, "Friends");
            var box = Ui.Frame(Root, FrameStyle.GameWhite, 30f, "Search").Place(100, 452, 880, 116);
            var input = Ui.Input(box.transform, "", 44, Search, "Field", 18);
            input.Place(40, 0, 800, 116);
            var ink = Theme.Hex("093639");
            input.Find("Text").GetComponent<Text>().color = ink;
            var hint = Ui.Label(box.transform, "Search friends", 44, ink, true, TextAnchor.MiddleCenter, "Hint").Stretch();
            input.GetComponent<InputField>().placeholder = hint;
            _list = Ui.Node(Root, "List").Place(0, 0, 1080, 1440);
            Refresh();
        }

        public override void OnShow()
        {
            FriendBook.Changed += Refresh;
            var client = OnlineClient.Instance;
            client.MessageReceived += OnMessage;
            client.EnsureConnected(client.RequestFriends);
        }

        public override void OnHide()
        {
            FriendBook.Changed -= Refresh;
            OnlineClient.Instance.MessageReceived -= OnMessage;
        }

        public override void Tick(float dt)
        {
            _t += dt;
            if (!_late && _t > 6f && !FriendBook.Loaded)
            {
                _late = true;
                Refresh();
            }
            if (_t < RefreshSeconds) return;
            _t = 0f;
            if (OnlineClient.Instance.IsReady) OnlineClient.Instance.RequestFriends();
        }

        private void Search(string text)
        {
            text = (text ?? "").Trim();
            _page = 0;
            _found = null;
            _query = text;
            if (text.Length == 0) Refresh();
            else if (text.Length < 2) Router.Toast("Type at least 2 letters.", 2f, ScreenRouter.ToastKind.Error);
            else OnlineClient.Instance.EnsureConnected(() => OnlineClient.Instance.SearchPlayers(text));
        }

        private void OnMessage(ServerMessage m)
        {
            if (m.t == "found")
            {
                _found = m.friends ?? new FriendInfo[0];
                Refresh();
            }
            else if (_found != null && m.t == "friends")
            {
                OnlineClient.Instance.SearchPlayers(_query);
            }
            else if (m.t == "error")
            {
                Router.Toast(m.message, 2.2f, ScreenRouter.ToastKind.Error);
            }
        }

        private void Refresh()
        {
            Ui.Clear(_list);
            var people = _found ?? FriendBook.People;
            if (people.Length == 0)
            {
                var (title, detail) = _found != null ? ("No players found", "Check the name and try again.")
                    : FriendBook.Loaded ? ("No friends yet", "Search for a player's name, or play online:\npeople you meet are suggested here.")
                    : _late ? ("Can't reach the server", "Friends appear here when you're online.") : ("Loading...", "");
                Ui.Label(_list, title, 56, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(90, 640, 900, 110);
                Ui.Image(_list, Sprites.Icon("friends"), null, "Icon").Place(388, 770, 304, 304);
                Ui.Label(_list, detail, 34, Theme.Ivory, false, TextAnchor.UpperCenter, "Detail").Place(110, 1110, 860, 120);
                return;
            }
            var pages = (people.Length + PerPage - 1) / PerPage;
            _page = Mathf.Clamp(_page, 0, pages - 1);
            var shown = people.Skip(_page * PerPage).Take(PerPage).ToArray();
            for (var i = 0; i < shown.Length; i++)
                FriendRow.Build(_list, Router, shown[i], i, 96, 598 + i * 146, person => Router.Show(() => new CreateRoomScreen(person.id), true));
            if (pages < 2) return;
            Ui.GameButton(_list, "\u2039", FrameStyle.GameMenu, () => Turn(-1, pages), 40).Place(380, 1318, 90, 58);
            Ui.Label(_list, $"{_page + 1} / {pages}", 30, Theme.Ivory, false, TextAnchor.MiddleCenter, "Page").Place(470, 1318, 140, 58);
            Ui.GameButton(_list, "\u203A", FrameStyle.GameMenu, () => Turn(1, pages), 40).Place(610, 1318, 90, 58);
        }

        private void Turn(int by, int pages)
        {
            _page = (_page + by + pages) % pages;
            Refresh();
        }
    }

    /// <summary>One person in a friends list: avatar, name, status and what can be done.</summary>
    internal static class FriendRow
    {
        public static void Build(Transform parent, ScreenRouter router, FriendInfo person, int index, float x, float y, Action<FriendInfo> invite, bool canRemove = true)
        {
            var row = Ui.Frame(parent, FrameStyle.GameTeal, 30f, "Person_" + index).Place(x, y, 888, 132);
            var t = row.transform;
            Ui.AvatarCircle(t, Sprites.Avatar(Mathf.Clamp(person.avatar, 1, 24)), "Avatar").Place(16, 12, 108, 108);
            var online = person.status is "online" or "playing";
            Ui.Image(t, Sprites.Circle, Theme.Hex("35B44A"), "OnlineDot").Place(94, 86, 32, 32).gameObject.SetActive(online);
            Ui.Label(t, $"{person.name}   Lv {person.level}", 36, Theme.Ivory, false, TextAnchor.MiddleLeft, "Name").Place(148, 8, 400, 71).Shrink(22);
            var status = person.status switch
            {
                "online" => "Online",
                "playing" => "In a game",
                "offline" => "Offline",
                "request" => "Wants to be friends",
                "sent" => "Request sent",
                _ => "Suggested",
            };
            Ui.Label(t, status, 30, Theme.GoldLight, false, TextAnchor.MiddleLeft, "Status").Place(148, 66, 400, 55);

            var client = OnlineClient.Instance;
            if (person.status == "online") Action("Invite", () => invite(person));
            else if (person.status is "request" or "suggested") Action(person.status == "request" ? "Accept" : "Add", () => client.AddFriend(person.id));

            // A small cross removes a friend, drops a suggestion, or turns down or takes back a request.
            if (!canRemove) return;
            var cross = Ui.Frame(t, Theme.Hex("AD1733"), Theme.Hex("AD1733"), 32f, "Remove").Place(566, 34, 64, 64);
            cross.raycastTarget = true;
            Ui.Label(cross.transform, "\u00D7", 48, Theme.Ivory, true, TextAnchor.MiddleCenter, "X").Stretch();
            cross.Tappable(() =>
            {
                if (FriendBook.IsFriend(person.id))
                    router.Confirm("Remove friend?", $"{person.name} leaves your friends list.", "Remove", "Keep", () => client.RemoveFriend(person.id), null, true);
                else client.RemoveFriend(person.id);
            });

            void Action(string label, Action onTap) =>
                Ui.GameButton(t, label, FrameStyle.GameGreen, onTap, 32, false).Place(650, 18, 218, 96);
        }
    }

    /// <summary>Friends who can be invited into the open room, from an empty seat.</summary>
    public static class InviteFriendsPopup
    {
        /// <param name="inRoom">Who already has a seat.</param>
        public static void Open(ScreenRouter router, MemberInfo[] inRoom)
        {
            var layer = router.OpenPopup("InviteFriends");
            Widgets.Sheet(layer, "Invite Friends", () => router.ClosePopup(layer));
            var friends = FriendBook.OnlineFriends.Where(f => inRoom.All(m => m.id != f.id)).Take(5).ToList();
            for (var i = 0; i < friends.Count; i++)
                FriendRow.Build(layer, router, friends[i], i, 96, 460 + i * 146, person =>
                {
                    router.ClosePopup(layer);
                    OnlineClient.Instance.InviteFriend(person.id);
                }, false);
            if (friends.Count > 0) return;
            Ui.Label(layer, "No friends online", 56, Theme.GoldLight, true, TextAnchor.MiddleCenter, "Title").Place(90, 520, 900, 110);
            Ui.Image(layer, Sprites.Icon("friends"), null, "Icon").Place(388, 660, 304, 304);
            Ui.Label(layer, "Share the room code to bring somebody in.", 36, Theme.Ivory, false, TextAnchor.MiddleCenter, "Detail").Place(90, 1000, 900, 80);
        }
    }
}
