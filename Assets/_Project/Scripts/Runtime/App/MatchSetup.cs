using System.Collections.Generic;
using System.Linq;
using RoyalLudo.Core;
using RoyalLudo.Net;

namespace RoyalLudo.App
{
    public enum MatchMode
    {
        VsComputer,
        Local,
        Online,
        Friends,
    }

    public enum SeatKind
    {
        /// <summary>Played on this device by a person.</summary>
        LocalHuman,
        /// <summary>Played on this device by the bot brain.</summary>
        Bot,
        /// <summary>Played elsewhere; moves arrive from the server.</summary>
        Remote,
    }

    public sealed class SeatSetup
    {
        public PlayerColor Color;
        public SeatKind Kind;
        public string Name;
        public int Avatar = 1;
        public string Frame = "frame_gold";
        public BotLevel BotLevel = BotLevel.Medium;
        public bool IsServerBot;
    }

    /// <summary>Everything needed to start a game screen.</summary>
    public sealed class MatchSetup
    {
        public MatchMode Mode;
        public GameVariant Variant = GameVariant.Classic;
        public List<SeatSetup> Seats = new List<SeatSetup>();
        public int Fee;
        /// <summary>Coins the winner gets.</summary>
        public int Prize;
        public int TurnSeconds;
        /// <summary>The colour drawn in the bottom-left corner (the local player's).</summary>
        public PlayerColor ViewColor = PlayerColor.Red;
        /// <summary>Online: the server's matchStart message (seats and starting state).</summary>
        public ServerMessage Start;

        public bool IsOnline => Mode == MatchMode.Online || Mode == MatchMode.Friends;

        public SeatSetup Seat(PlayerColor c) => Seats.FirstOrDefault(s => s.Color == c);

        public GameConfig ToConfig() => new GameConfig
        {
            Variant = Variant,
            Seats = Seats.Select(s => s.Color).ToArray(),
        };

        public static MatchSetup FromServer(ServerMessage start)
        {
            var setup = new MatchSetup
            {
                Mode = start.room ? MatchMode.Friends : MatchMode.Online,
                Variant = (GameVariant)start.variant,
                Fee = start.fee,
                Prize = start.prize,
                TurnSeconds = start.turnSeconds,
                ViewColor = (PlayerColor)start.you,
                Start = start,
            };
            foreach (var s in start.seats)
            {
                setup.Seats.Add(new SeatSetup
                {
                    Color = (PlayerColor)s.color,
                    Kind = s.color == start.you ? SeatKind.LocalHuman : SeatKind.Remote,
                    Name = s.name,
                    Avatar = s.avatar,
                    Frame = string.IsNullOrEmpty(s.frame) ? "frame_gold" : s.frame,
                    IsServerBot = s.bot,
                });
            }
            return setup;
        }
    }
}
