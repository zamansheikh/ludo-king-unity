using System;
using System.Collections.Generic;
using System.Linq;
using RoyalLudo.Net;
using RoyalLudo.UI;
using UnityEngine;

namespace RoyalLudo.App
{
    /// <summary>An invitation into a friend's room, waiting in the bell list.</summary>
    public sealed class RoomInvite
    {
        public string Code;
        public string FromId;
        public string From;
        public float Until;
        /// <summary>Set when the player joins with it, so going back never joins again.</summary>
        public bool Used;
    }

    /// <summary>The player's friends, friend requests and room invites, as last sent by the server.</summary>
    public static class FriendBook
    {
        private const float InviteSeconds = 300f;

        private static readonly List<RoomInvite> _invites = new List<RoomInvite>();

        public static event Action Changed;

        /// <summary>False until the server has sent the list once.</summary>
        public static bool Loaded { get; private set; }

        /// <summary>Requests, friends (online first), then suggestions.</summary>
        public static FriendInfo[] People { get; private set; } = new FriendInfo[0];

        public static IEnumerable<FriendInfo> Requests => People.Where(p => p.status == "request");
        public static IEnumerable<FriendInfo> OnlineFriends => People.Where(p => p.status == "online");
        public static IEnumerable<RoomInvite> Invites => _invites.Where(i => !i.Used && i.Until > Time.unscaledTime);
        public static int WaitingCount => Requests.Count() + Invites.Count();

        public static string StatusOf(string id) => People.FirstOrDefault(p => p.id == id)?.status ?? "";

        public static bool IsFriend(string id) => StatusOf(id) is "online" or "playing" or "offline";

        public static void Take(RoomInvite invite)
        {
            invite.Used = true;
            Changed?.Invoke();
        }

        /// <summary>Keeps the lists up to date and announces news, whichever screen is open.</summary>
        public static void Handle(ServerMessage m, ScreenRouter router)
        {
            switch (m.t)
            {
                case "friends":
                    Loaded = true;
                    People = m.friends ?? new FriendInfo[0];
                    Changed?.Invoke();
                    break;
                case "invite":
                    _invites.RemoveAll(i => i.FromId == m.id || i.Used || i.Until <= Time.unscaledTime);
                    _invites.Insert(0, new RoomInvite { Code = m.code, FromId = m.id, From = m.name, Until = Time.unscaledTime + InviteSeconds });
                    Changed?.Invoke();
                    router.Toast($"{m.name} invited you to a room", 3f);
                    break;
                case "friendRequest":
                    router.Toast($"{m.name} wants to be friends", 2.6f);
                    break;
                case "requestSent":
                    router.Toast("Friend request sent", 2f, ScreenRouter.ToastKind.Success);
                    break;
                case "friendAdded":
                    router.Toast($"You and {m.name} are friends", 2.4f, ScreenRouter.ToastKind.Success);
                    break;
                case "inviteSent":
                    router.Toast("Invite sent", 2f, ScreenRouter.ToastKind.Success);
                    break;
                case "reported":
                    router.Toast("Thanks, we'll take a look.", 2f, ScreenRouter.ToastKind.Success);
                    break;
            }
        }
    }
}
