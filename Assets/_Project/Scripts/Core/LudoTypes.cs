using System;
using System.Collections.Generic;

namespace RoyalLudo.Core
{
    /// <summary>Seat colours, in clockwise turn order around the board.</summary>
    public enum PlayerColor
    {
        Red = 0,
        Green = 1,
        Yellow = 2,
        Blue = 3,
    }

    public enum GameVariant
    {
        /// <summary>All four pawns start in the yard; first to bring all four home wins.</summary>
        Classic = 0,
        /// <summary>Pawns start on their start cell; first to bring two pawns home wins.</summary>
        Quick = 1,
        /// <summary>2v2, partners sit opposite. A team wins when both partners are home.</summary>
        Team = 2,
    }

    public enum TurnPhase
    {
        Roll = 0,
        Move = 1,
        Over = 2,
    }

    public enum BotLevel
    {
        Easy = 0,
        Medium = 1,
        Hard = 2,
    }

    [Serializable]
    public sealed class GameConfig
    {
        public GameVariant Variant = GameVariant.Classic;
        public PlayerColor[] Seats = { PlayerColor.Red, PlayerColor.Yellow };

        public int PawnsToWin => Variant == GameVariant.Quick ? 2 : LudoRules.PawnsPerPlayer;

        public static GameConfig ForPlayers(int count, GameVariant variant = GameVariant.Classic)
        {
            if (variant == GameVariant.Team) count = 4;
            var seats = count switch
            {
                2 => new[] { PlayerColor.Red, PlayerColor.Yellow },
                3 => new[] { PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow },
                _ => new[] { PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow, PlayerColor.Blue },
            };
            return new GameConfig { Variant = variant, Seats = seats };
        }
    }

    public readonly struct Capture
    {
        public readonly PlayerColor Color;
        public readonly int Pawn;
        public readonly int FromStep;

        public Capture(PlayerColor color, int pawn, int fromStep)
        {
            Color = color;
            Pawn = pawn;
            FromStep = fromStep;
        }
    }

    public sealed class RollOutcome
    {
        public PlayerColor Player;
        public int Value;
        /// <summary>Third six in a row: the turn is forfeited.</summary>
        public bool TurnLost;
        /// <summary>No pawn can use this roll.</summary>
        public bool NoMoves;
        public List<int> Movable = new List<int>();
        public PlayerColor NextPlayer;
        public TurnPhase NextPhase;
    }

    public sealed class MoveOutcome
    {
        public PlayerColor Player;
        public int Pawn;
        public int FromStep;
        public int ToStep;
        public List<Capture> Captures = new List<Capture>();
        public bool ReachedHome;
        public bool ExtraTurn;
        public bool PlayerFinished;
        public bool GameOver;
        public PlayerColor NextPlayer;
    }
}
