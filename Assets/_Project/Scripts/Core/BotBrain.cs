using System;
using System.Collections.Generic;

namespace RoyalLudo.Core
{
    /// <summary>
    /// Chooses a pawn for a computer player. Hard plays the best scored move,
    /// Medium adds noise, Easy is mostly random. Also used online to play for
    /// players who time out or disconnect.
    /// </summary>
    public static class BotBrain
    {
        public static int ChooseMove(LudoGame game, BotLevel level, Random rng)
        {
            var movable = game.CurrentMovable();
            if (movable.Count == 0) return -1;
            if (movable.Count == 1) return movable[0];

            if (level == BotLevel.Easy && rng.NextDouble() < 0.6)
                return movable[rng.Next(movable.Count)];

            var best = movable[0];
            var bestScore = double.MinValue;
            foreach (var pawn in movable)
            {
                var score = Score(game, game.Current, pawn, game.LastRoll);
                if (level == BotLevel.Medium) score += rng.NextDouble() * 30.0;
                if (level == BotLevel.Easy) score += rng.NextDouble() * 60.0;
                if (score > bestScore)
                {
                    bestScore = score;
                    best = pawn;
                }
            }
            return best;
        }

        public static double Score(LudoGame game, PlayerColor color, int pawn, int roll)
        {
            var from = game.GetStep(color, pawn);
            var to = game.TargetStep(color, pawn, roll);
            double score = to * 0.4;

            if (from == LudoRules.Yard) score += 55;
            if (to == LudoRules.FinishStep) score += 75;
            else if (to >= LudoRules.HomeLaneFirstStep) score += 38;

            var toTrack = LudoRules.TrackIndex(color, to);
            if (toTrack >= 0)
            {
                if (LudoRules.IsSafeTrackIndex(toTrack))
                {
                    score += 22;
                }
                else
                {
                    var victims = CountVictims(game, color, toTrack);
                    score += victims.count * 95 + victims.progress * 0.5;
                    if (victims.count == 0)
                    {
                        var threat = ThreatAt(game, color, toTrack);
                        score -= threat * (18 + to * 0.6);
                    }
                }
            }

            var fromTrack = LudoRules.TrackIndex(color, from);
            if (fromTrack >= 0 && !LudoRules.IsSafeTrackIndex(fromTrack))
            {
                var threat = ThreatAt(game, color, fromTrack);
                score += threat * (14 + from * 0.5);
            }

            return score;
        }

        private static (int count, int progress) CountVictims(LudoGame game, PlayerColor color, int track)
        {
            var count = 0;
            var progress = 0;
            foreach (var other in game.Seats)
            {
                if (game.AreTeammates(color, other) || game.HasLeft(other)) continue;
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                {
                    var s = game.GetStep(other, p);
                    if (LudoRules.TrackIndex(other, s) != track) continue;
                    count++;
                    progress += s;
                }
            }
            return (count, progress);
        }

        /// <summary>How many enemy pawns could land on <paramref name="track"/> with one roll.</summary>
        public static int ThreatAt(LudoGame game, PlayerColor color, int track)
        {
            var threats = 0;
            foreach (var other in game.Seats)
            {
                if (game.AreTeammates(color, other) || game.HasLeft(other) || game.HasFinished(other)) continue;
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                {
                    var s = game.GetStep(other, p);
                    var t = LudoRules.TrackIndex(other, s);
                    if (t < 0) continue;
                    var d = (track - t + LudoRules.TrackLength) % LudoRules.TrackLength;
                    if (d >= 1 && d <= 6 && s + d <= LudoRules.LastTrackStep) threats++;
                }
            }
            return threats;
        }

        /// <summary>Plays one full game between bots. Used by tests and balancing.</summary>
        public static LudoGame Simulate(GameConfig config, Random rng, BotLevel level = BotLevel.Hard, int maxTurns = 5000)
        {
            var game = new LudoGame(config);
            for (var i = 0; i < maxTurns && !game.IsOver; i++)
            {
                if (game.Phase == TurnPhase.Roll) game.Roll(rng.Next(1, 7));
                else if (game.Phase == TurnPhase.Move) game.Move(ChooseMove(game, level, rng));
            }
            return game;
        }
    }
}
