using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using RoyalLudo.Core;

namespace RoyalLudo.Tests
{
    [TestFixture]
    public sealed class LudoGameTests
    {
        private const PlayerColor Red = PlayerColor.Red;
        private const PlayerColor Green = PlayerColor.Green;
        private const PlayerColor Yellow = PlayerColor.Yellow;
        private const PlayerColor Blue = PlayerColor.Blue;
        private const int SeedCount = 30;

        // ----- Board geometry -------------------------------------------------

        [Test]
        public void Track_HasFiftyTwoDistinctCells()
        {
            var track = LudoRules.Track;
            Assert.AreEqual(52, track.Length);
            var seen = new HashSet<(int, int)>();
            foreach (var cell in track)
                Assert.IsTrue(seen.Add((cell.Col, cell.Row)), "duplicate track cell " + cell);
        }

        [Test]
        public void Track_IsAClosedLoopOfNeighbouringCells()
        {
            var track = LudoRules.Track;
            var diagonalSteps = new List<int>();
            for (var i = 0; i < track.Length; i++)
            {
                var a = track[i];
                var next = (i + 1) % track.Length;
                var b = track[next];
                var dc = Math.Abs(a.Col - b.Col);
                var dr = Math.Abs(a.Row - b.Row);
                Assert.IsTrue(dc <= 1 && dr <= 1 && dc + dr > 0,
                    $"track cells {i} {a} and {next} {b} are not neighbours");
                if (dc + dr == 2) diagonalSteps.Add(i);
            }

            // The track cuts diagonally across the four board corners; every other step is orthogonal.
            CollectionAssert.AreEquivalent(new[] { 4, 17, 30, 43 }, diagonalSteps);
        }

        [Test]
        public void StartCells_SitOnExpectedTrackIndices()
        {
            Assert.AreEqual(0, LudoRules.StartIndex(Red));
            Assert.AreEqual(13, LudoRules.StartIndex(Green));
            Assert.AreEqual(26, LudoRules.StartIndex(Yellow));
            Assert.AreEqual(39, LudoRules.StartIndex(Blue));

            AssertCell(LudoRules.Track[0], 6, 13);
            AssertCell(LudoRules.CellFor(Red, 0), 6, 13);
            AssertCell(LudoRules.CellFor(Green, 0), 1, 6);
            AssertCell(LudoRules.CellFor(Yellow, 0), 8, 1);
            AssertCell(LudoRules.CellFor(Blue, 0), 13, 8);
        }

        [Test]
        public void SafeStar_OnTrackIndexEight_IsCell2_8()
        {
            Assert.IsTrue(LudoRules.IsSafeTrackIndex(8));
            AssertCell(LudoRules.Track[8], 2, 8);
        }

        [Test]
        public void CellFor_HomeLaneAndLastTrackStep()
        {
            AssertCell(LudoRules.CellFor(Red, 50), 7, 14);
            AssertCell(LudoRules.CellFor(Red, 51), 7, 13);
            AssertCell(LudoRules.CellFor(Red, 55), 7, 9);
            Assert.AreEqual(50, LudoRules.TrackIndex(Red, 50));
            Assert.AreEqual(-1, LudoRules.TrackIndex(Red, 51));
        }

        // ----- Classic movement rules ----------------------------------------

        [Test]
        public void Classic_YardPawnOnlyLeavesWithASix()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Assert.AreEqual(LudoRules.Yard, game.GetStep(Red, 0));

            for (var roll = 1; roll <= 5; roll++)
                Assert.IsFalse(game.CanMove(Red, 0, roll), "yard pawn should not move with " + roll);
            Assert.IsTrue(game.CanMove(Red, 0, 6));

            var outcome = Turn(game, Red, 6, 0);
            Assert.AreEqual(LudoRules.Yard, outcome.FromStep);
            Assert.AreEqual(0, outcome.ToStep);
            Assert.AreEqual(0, game.GetStep(Red, 0));
        }

        [Test]
        public void Classic_NonSixWithAllPawnsInYard_PassesTheTurn()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Assert.AreEqual(Red, game.Current);

            var outcome = game.Roll(3);

            Assert.IsTrue(outcome.NoMoves);
            Assert.AreEqual(Yellow, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
            Assert.AreEqual(Yellow, outcome.NextPlayer);
            Assert.AreEqual(1, game.TurnNumber);
        }

        [Test]
        public void Classic_SixWithNoLegalMove_KeepsTheTurn()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));

            var stuck = DriveRedToStuckSix(game);

            Assert.IsNotNull(stuck, "never reached a six with no legal move");
            Assert.IsTrue(stuck.NoMoves);
            Assert.IsFalse(stuck.TurnLost);
            Assert.AreEqual(Red, stuck.Player);
            Assert.AreEqual(Red, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
        }

        [Test]
        public void Classic_ThreeSixesInARow_LoseTheTurn()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);
            Assert.AreEqual(Red, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);

            Turn(game, Red, 6, 0);
            Assert.AreEqual(Red, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);

            var outcome = game.Roll(6);

            Assert.IsTrue(outcome.TurnLost);
            Assert.AreEqual(Yellow, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
            Assert.AreEqual(Yellow, outcome.NextPlayer);
            Assert.AreEqual(6, game.GetStep(Red, 0), "third six must not move a pawn");
        }

        [Test]
        public void Classic_SixGivesExtraTurn_NonSixWithoutCapturePassesTurn()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);
            Assert.AreEqual(Red, game.Current, "a six should keep the turn after moving");
            Assert.AreEqual(TurnPhase.Roll, game.Phase);

            var move = Turn(game, Red, 2, 0);

            Assert.AreEqual(2, move.ToStep);
            Assert.AreEqual(0, move.Captures.Count);
            Assert.IsFalse(move.ExtraTurn);
            Assert.AreEqual(Yellow, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
        }

        // ----- Captures and safe cells ---------------------------------------

        [Test]
        public void Classic_CaptureSendsYellowPawnToYardAndGivesExtraTurn()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);     // Red p0 enters, step 0
            Turn(game, Red, 6, 0);     // step 6
            Turn(game, Red, 5, 0);     // step 11, turn passes
            Turn(game, Yellow, 6, 0);  // Yellow p0 enters, step 0 (track 26), extra turn
            Turn(game, Yellow, 1, 0);  // Yellow p0 to step 1 (track 27), turn passes
            Turn(game, Red, 6, 0);     // step 17, extra turn
            Turn(game, Red, 6, 0);     // step 23, extra turn

            var capture = Turn(game, Red, 4, 0); // step 27 = track 27

            Assert.AreEqual(27, capture.ToStep);
            Assert.AreEqual(1, capture.Captures.Count);
            Assert.AreEqual(Yellow, capture.Captures[0].Color);
            Assert.AreEqual(0, capture.Captures[0].Pawn);
            Assert.AreEqual(1, capture.Captures[0].FromStep);
            Assert.AreEqual(LudoRules.Yard, game.GetStep(Yellow, 0));
            Assert.IsTrue(capture.ExtraTurn);
            Assert.AreEqual(Red, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
        }

        [Test]
        public void Classic_NoCaptureOnSafeCell()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);     // Red p0 step 0
            Turn(game, Red, 6, 0);     // step 6
            Turn(game, Red, 5, 0);     // step 11, turn passes
            Turn(game, Yellow, 6, 0);  // Yellow p0 enters at step 0 (track 26, safe), extra turn
            Turn(game, Yellow, 6, 1);  // Yellow p1 enters at step 0, extra turn

            var lost = game.Roll(6);   // third six: Yellow loses the turn, both pawns stay on the safe start
            Assert.IsTrue(lost.TurnLost);
            Assert.AreEqual(Red, game.Current);

            Turn(game, Red, 6, 0);     // step 17, extra turn
            Turn(game, Red, 6, 0);     // step 23, extra turn

            var landing = Turn(game, Red, 3, 0); // step 26 = track 26, safe

            Assert.AreEqual(26, landing.ToStep);
            Assert.AreEqual(0, landing.Captures.Count);
            Assert.AreEqual(0, game.GetStep(Yellow, 0));
            Assert.AreEqual(0, game.GetStep(Yellow, 1));
            Assert.IsFalse(landing.ExtraTurn);
            Assert.AreEqual(Yellow, game.Current);
        }

        // ----- Finishing -----------------------------------------------------

        [Test]
        public void Classic_ExactRollNeededToFinish()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);     // 0, extra
            Turn(game, Red, 6, 0);     // 6, extra
            Turn(game, Red, 5, 0);     // 11, pass
            Turn(game, Yellow, 1);     // Yellow has no legal move, pass
            Turn(game, Red, 6, 0);     // 17, extra
            Turn(game, Red, 6, 0);     // 23, extra
            Turn(game, Red, 4, 0);     // 27, pass
            Turn(game, Yellow, 1);
            Turn(game, Red, 6, 0);     // 33, extra
            Turn(game, Red, 6, 0);     // 39, extra
            Turn(game, Red, 5, 0);     // 44, pass
            Turn(game, Yellow, 1);
            Turn(game, Red, 6, 0);     // 50, extra
            Turn(game, Red, 3, 0);     // 53, pass
            Turn(game, Yellow, 1);

            Assert.AreEqual(53, game.GetStep(Red, 0));
            Assert.IsFalse(game.CanMove(Red, 0, 4), "53 + 4 overshoots the finish");
            Assert.IsTrue(game.CanMove(Red, 0, 3));

            var blocked = game.Roll(4);
            Assert.IsTrue(blocked.NoMoves);
            Assert.AreEqual(Yellow, game.Current);
            Turn(game, Yellow, 1);

            var finish = Turn(game, Red, 3, 0);

            Assert.AreEqual(56, finish.ToStep);
            Assert.IsTrue(finish.ReachedHome);
            Assert.IsTrue(finish.ExtraTurn);
            Assert.AreEqual(1, game.PawnsHome(Red));
            Assert.AreEqual(Red, game.Current);
            Assert.AreEqual(TurnPhase.Roll, game.Phase);
        }

        // ----- Quick variant -------------------------------------------------

        [Test]
        public void Quick_PawnsStartAtStepZero()
        {
            var game = new LudoGame(GameConfig.ForPlayers(4, GameVariant.Quick));
            foreach (var seat in game.Seats)
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                    Assert.AreEqual(0, game.GetStep(seat, p), $"{seat} pawn {p}");
        }

        [Test]
        public void Quick_SimulatedGamesEndWhenAPlayerHasTwoPawnsHome()
        {
            var config = GameConfig.ForPlayers(4, GameVariant.Quick);
            for (var seed = 1; seed <= SeedCount; seed++)
            {
                var game = BotBrain.Simulate(config, new System.Random(seed));
                Assert.IsTrue(game.IsOver, $"seed {seed}: game did not finish");
                Assert.AreEqual(4, game.Ranking.Count, $"seed {seed}");
                Assert.GreaterOrEqual(game.PawnsHome(game.Ranking[0]), 2, $"seed {seed}: winner");
            }
        }

        // ----- Simulations ---------------------------------------------------

        [TestCase(2)]
        [TestCase(3)]
        [TestCase(4)]
        public void Classic_SimulatedGamesFinishAndRankEverySeatOnce(int players)
        {
            var config = GameConfig.ForPlayers(players, GameVariant.Classic);
            for (var seed = 1; seed <= SeedCount; seed++)
            {
                var game = BotBrain.Simulate(config, new System.Random(seed));
                Assert.IsTrue(game.IsOver, $"{players} players, seed {seed}: game did not finish");
                CollectionAssert.AreEquivalent(game.Seats, game.Ranking, $"{players} players, seed {seed}");
                Assert.AreEqual(LudoRules.PawnsPerPlayer, game.PawnsHome(game.Ranking[0]),
                    $"{players} players, seed {seed}: winner should have all pawns home");
            }
        }

        [Test]
        public void Team_SimulatedGamesFinishAndRankEverySeatOnce()
        {
            var config = GameConfig.ForPlayers(4, GameVariant.Team);
            for (var seed = 1; seed <= SeedCount; seed++)
            {
                var game = BotBrain.Simulate(config, new System.Random(seed));
                Assert.IsTrue(game.IsOver, $"team seed {seed}: game did not finish");
                CollectionAssert.AreEquivalent(game.Seats, game.Ranking, $"team seed {seed}");
            }
        }

        [Test]
        public void Team_PartnersNeverCaptureEachOther()
        {
            var config = GameConfig.ForPlayers(4, GameVariant.Team);
            Assert.IsTrue(new LudoGame(config).AreTeammates(Red, Yellow));
            Assert.IsTrue(new LudoGame(config).AreTeammates(Green, Blue));
            Assert.IsFalse(new LudoGame(config).AreTeammates(Red, Green));

            for (var seed = 1; seed <= SeedCount; seed++)
            {
                var moves = new List<MoveOutcome>();
                var game = PlayBotGame(config, seed, moves);
                foreach (var move in moves)
                    foreach (var capture in move.Captures)
                    {
                        Assert.IsFalse(game.AreTeammates(move.Player, capture.Color),
                            $"seed {seed}: {move.Player} captured teammate {capture.Color}");
                        Assert.AreNotEqual(LudoRules.Partner(move.Player), capture.Color, $"seed {seed}");
                    }
            }
        }

        [Test]
        public void Team_RankingStartsWithAPartnerPair()
        {
            var config = GameConfig.ForPlayers(4, GameVariant.Team);
            for (var seed = 1; seed <= SeedCount; seed++)
            {
                var game = BotBrain.Simulate(config, new System.Random(seed));
                Assert.IsTrue(game.AreTeammates(game.Ranking[0], game.Ranking[1]),
                    $"seed {seed}: first two in ranking are not partners");
            }
        }

        // ----- Forfeit and misuse --------------------------------------------

        [Test]
        public void Forfeit_InTwoPlayerGame_EndsGameWithOpponentRankedFirst()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));

            game.Forfeit(Yellow);

            Assert.IsTrue(game.IsOver);
            Assert.IsTrue(game.HasLeft(Yellow));
            Assert.AreEqual(Red, game.Ranking[0]);
            Assert.AreEqual(Yellow, game.Ranking[1]);
        }

        [Test]
        public void Forfeit_AfterFinishing_KeepsThePlaceAndRanksOnce()
        {
            var game = new LudoGame(GameConfig.ForPlayers(3));
            var steps = new int[16];
            for (var i = 0; i < steps.Length; i++) steps[i] = LudoRules.Yard;
            for (var p = 0; p < 4; p++) steps[(int)Red * 4 + p] = LudoRules.FinishStep;
            var others = game.Seats.Where(c => c != Red).ToList();
            game.Restore(steps, others[0], TurnPhase.Roll, 0, 0, new[] { Red }, new PlayerColor[0]);

            game.Forfeit(Red);
            Assert.IsFalse(game.IsOver);
            game.Forfeit(others[0]);

            Assert.IsTrue(game.IsOver);
            CollectionAssert.AreEqual(new[] { Red, others[1], others[0] }, game.Ranking);
        }

        [Test]
        public void Forfeit_FirstToQuitRanksLast()
        {
            var game = new LudoGame(GameConfig.ForPlayers(4));

            game.Forfeit(Red);
            game.Forfeit(Blue);
            game.Forfeit(Green);

            Assert.IsTrue(game.IsOver);
            CollectionAssert.AreEqual(new[] { Yellow, Green, Blue, Red }, game.Ranking);
        }

        [Test]
        public void Move_WithPawnThatCannotMove_Throws()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            Turn(game, Red, 6, 0);    // Red p0 at step 0, extra turn
            game.Roll(2);             // only pawn 0 can use a 2

            Assert.Throws<InvalidOperationException>(() => game.Move(1));
        }

        [Test]
        public void Roll_DuringMovePhase_Throws()
        {
            var game = new LudoGame(GameConfig.ForPlayers(2));
            game.Roll(6);
            Assert.AreEqual(TurnPhase.Move, game.Phase);

            Assert.Throws<InvalidOperationException>(() => game.Roll(3));
        }

        // ----- Helpers -------------------------------------------------------

        private static void AssertCell(GridCell cell, int col, int row)
        {
            Assert.AreEqual(col, cell.Col, "column of " + cell);
            Assert.AreEqual(row, cell.Row, "row of " + cell);
        }

        /// <summary>
        /// Rolls for <paramref name="who"/>, asserting it is their turn to roll. If the
        /// roll leaves a move to make, moves <paramref name="pawn"/>. Returns null when
        /// no move was made.
        /// </summary>
        private static MoveOutcome Turn(LudoGame game, PlayerColor who, int roll, int pawn = -1)
        {
            Assert.AreEqual(who, game.Current, "wrong player to roll");
            Assert.AreEqual(TurnPhase.Roll, game.Phase, "expected a roll");
            game.Roll(roll);
            if (game.Phase != TurnPhase.Move) return null;
            return game.Move(pawn);
        }

        /// <summary>
        /// Plays Red only (Yellow always passes by rolling a one from the yard) until
        /// Red rolls a six that no pawn can use. Returns that roll, or null if it never happens.
        /// Rolls six only while the streak is below two, so the turn is never lost here.
        /// </summary>
        private static RollOutcome DriveRedToStuckSix(LudoGame game)
        {
            for (var i = 0; i < 5000 && !game.IsOver; i++)
            {
                if (game.Phase == TurnPhase.Move)
                {
                    game.Move(PickRedPawn(game));
                    continue;
                }

                if (game.Current == Yellow)
                {
                    game.Roll(1);
                    continue;
                }

                var allAdvanced = true;
                var anyInYard = false;
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                {
                    var step = game.GetStep(Red, p);
                    if (step == LudoRules.Yard) anyInYard = true;
                    if (step != LudoRules.FinishStep && step < LudoRules.HomeLaneFirstStep) allAdvanced = false;
                }

                var roll = game.SixStreak < 2 && (allAdvanced || anyInYard) ? 6 : 1;
                var outcome = game.Roll(roll);
                if (roll == 6 && outcome.NoMoves) return outcome;
            }
            return null;
        }

        private static int PickRedPawn(LudoGame game)
        {
            var movable = game.CurrentMovable();
            if (game.LastRoll == 6)
            {
                foreach (var p in movable)
                    if (game.GetStep(Red, p) == LudoRules.Yard) return p;
            }

            var best = movable[0];
            foreach (var p in movable)
                if (game.GetStep(Red, p) > game.GetStep(Red, best)) best = p;
            return best;
        }

        private static LudoGame PlayBotGame(GameConfig config, int seed, List<MoveOutcome> moves)
        {
            var rng = new System.Random(seed);
            var game = new LudoGame(config);
            for (var i = 0; i < 5000 && !game.IsOver; i++)
            {
                if (game.Phase == TurnPhase.Roll) game.Roll(rng.Next(1, 7));
                else moves.Add(game.Move(BotBrain.ChooseMove(game, BotLevel.Hard, rng)));
            }
            return game;
        }
    }
}
