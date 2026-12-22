using System;

namespace RoyalLudo.Net
{
    // JSON shapes of the realtime protocol (see docs/INTEGRATION.md).
    // JsonUtility fills only the fields a message carries, so one superset
    // class covers every server message.

    [Serializable]
    public sealed class SeatInfo
    {
        public int color;
        public string id;
        public string name;
        public int avatar;
        public string frame;
        /// <summary>0 for bots.</summary>
        public int level;
        public int winRate;
        public bool bot;
    }

    [Serializable]
    public sealed class MemberInfo
    {
        public string id;
        public string name;
        public int avatar;
        public string frame;
        public int level;
    }

    [Serializable]
    public sealed class FriendInfo
    {
        public string id;
        public string name;
        public int avatar;
        public int level;
        /// <summary>online, playing or offline for friends; request, sent or suggested for others.</summary>
        public string status;
    }

    [Serializable]
    public sealed class CaptureInfo
    {
        public int color;
        public int pawn;
        public int from;
    }

    [Serializable]
    public sealed class RewardInfo
    {
        public int color;
        public int coins;
    }

    [Serializable]
    public sealed class StateInfo
    {
        public int[] steps;
        public int current;
        public int phase;
        public int lastRoll;
        public int sixStreak;
        public int[] finished;
        public int[] left;
    }

    [Serializable]
    public sealed class ServerMessage
    {
        public string t;

        // welcome / gameOver
        public string playerId;
        public int coins;
        public int gems;
        public bool inMatch;

        // queued / room / matchStart
        public int variant;
        public int players;
        public int fee;
        public int waiting;
        public float fillSeconds;
        public string code;
        public string hostId;
        public MemberInfo[] members;

        public string matchId;
        public int pot;
        public int prize;
        public bool room;
        public bool resumed;
        public SeatInfo[] seats;
        public int you;
        public int turnSeconds;
        public StateInfo state;

        // turn / rolled / moved
        public int color;
        public int phase;
        public int[] movable;
        public int seconds;
        public int remaining;
        public int value;
        public bool turnLost;
        public bool noMoves;
        public int pawn;
        public int from;
        public int to;
        public CaptureInfo[] captures;
        public bool reachedHome;
        public bool extraTurn;
        public bool finished;
        public bool gameOver;

        // seat / missed / emote
        public bool bot;
        public bool connected;
        public int missed;
        public string id;

        // gameOver
        public int[] ranking;
        public RewardInfo[] rewards;

        // friends / found / invite
        public FriendInfo[] friends;
        public string name;

        // error
        public string message;
    }

    [Serializable]
    internal sealed class HelloMessage
    {
        public string t = "hello";
        public string token;
        public string deviceId;
        public string name;
        public int avatar;
        public string frame;
        public int level;
        public string country;
        public int coins;
    }

    [Serializable]
    internal sealed class PlayerMessage
    {
        public string t;
        public string id;
    }

    [Serializable]
    internal sealed class SearchMessage
    {
        public string t = "searchPlayers";
        public string text;
    }

    [Serializable]
    internal sealed class TableMessage
    {
        public string t;
        public string variant;
        public int players;
        public int fee;
    }

    [Serializable]
    internal sealed class CodeMessage
    {
        public string t = "joinRoom";
        public string code;
    }

    [Serializable]
    internal sealed class MoveMessage
    {
        public string t = "move";
        public int pawn;
    }

    [Serializable]
    internal sealed class EmoteMessage
    {
        public string t = "emote";
        public string id;
    }
}
