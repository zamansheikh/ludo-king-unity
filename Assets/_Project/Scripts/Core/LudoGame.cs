using System;
using System.Collections.Generic;
using System.Linq;

namespace RoyalLudo.Core
{
    /// <summary>
    /// Authoritative Ludo rules state machine. Deterministic: given the same
    /// config and the same sequence of rolls and moves it always reaches the
    /// same state, so the online client can mirror the server by replaying
    /// the server's events. GameServer/src/ludoEngine.js is a line-for-line
    /// port and must stay in step with this file.
    /// </summary>
    public sealed class LudoGame
    {
        private readonly int[][] _steps = new int[4][];
        private readonly bool[] _active = new bool[4];
        private readonly bool[] _left = new bool[4];
        private readonly List<PlayerColor> _leftOrder = new List<PlayerColor>();
        private readonly List<PlayerColor> _finished = new List<PlayerColor>();
        private readonly List<PlayerColor> _ranking = new List<PlayerColor>();

        public GameConfig Config { get; }
        public PlayerColor Current { get; private set; }
        public TurnPhase Phase { get; private set; }
        public int LastRoll { get; private set; }
        public int SixStreak { get; private set; }
        public int TurnNumber { get; private set; }

        /// <summary>Players in the order they completed, winners first.</summary>
        public IReadOnlyList<PlayerColor> Finished => _finished;

        /// <summary>Final standings; filled when the game is over.</summary>
        public IReadOnlyList<PlayerColor> Ranking => _ranking;

        public IReadOnlyList<PlayerColor> Seats { get; }

        public bool IsOver => Phase == TurnPhase.Over;

        public LudoGame(GameConfig config)
        {
            Config = config ?? throw new ArgumentNullException(nameof(config));
            Seats = config.Seats.Distinct().OrderBy(c => (int)c).ToArray();
            if (Seats.Count < 2) throw new ArgumentException("Need at least two seats.");
            if (config.Variant == GameVariant.Team && Seats.Count != 4)
                throw new ArgumentException("Team mode needs four seats.");

            var startStep = config.Variant == GameVariant.Quick ? 0 : LudoRules.Yard;
            for (var c = 0; c < 4; c++)
            {
                _steps[c] = new int[LudoRules.PawnsPerPlayer];
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++) _steps[c][p] = startStep;
            }
            foreach (var s in Seats) _active[(int)s] = true;

            Current = Seats[0];
            Phase = TurnPhase.Roll;
        }

        public bool IsSeated(PlayerColor color) => _active[(int)color];
        public bool HasLeft(PlayerColor color) => _left[(int)color];
        public bool HasFinished(PlayerColor color) => _finished.Contains(color);

        public int GetStep(PlayerColor color, int pawn) => _steps[(int)color][pawn];

        public int[] GetSteps(PlayerColor color) => (int[])_steps[(int)color].Clone();

        public int PawnsHome(PlayerColor color) => _steps[(int)color].Count(s => s == LudoRules.FinishStep);

        /// <summary>Sum of steps, used to rank unfinished players.</summary>
        public int Progress(PlayerColor color) => _steps[(int)color].Sum(s => Math.Max(0, s + 1));

        public bool AreTeammates(PlayerColor a, PlayerColor b)
        {
            if (a == b) return true;
            return Config.Variant == GameVariant.Team && LudoRules.Partner(a) == b;
        }

        public bool CanMove(PlayerColor color, int pawn, int roll)
        {
            var step = _steps[(int)color][pawn];
            if (step == LudoRules.FinishStep) return false;
            if (step == LudoRules.Yard) return roll == 6;
            return step + roll <= LudoRules.FinishStep;
        }

        public int TargetStep(PlayerColor color, int pawn, int roll)
        {
            var step = _steps[(int)color][pawn];
            return step == LudoRules.Yard ? 0 : step + roll;
        }

        public List<int> MovablePawns(PlayerColor color, int roll)
        {
            var list = new List<int>(4);
            for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                if (CanMove(color, p, roll)) list.Add(p);
            return list;
        }

        /// <summary>Movable pawns for the current roll (empty outside the Move phase).</summary>
        public List<int> CurrentMovable() =>
            Phase == TurnPhase.Move ? MovablePawns(Current, LastRoll) : new List<int>();

        public RollOutcome Roll(int value)
        {
            if (Phase != TurnPhase.Roll) throw new InvalidOperationException($"Cannot roll during {Phase}.");
            if (value < 1 || value > 6) throw new ArgumentOutOfRangeException(nameof(value));

            var outcome = new RollOutcome { Player = Current, Value = value };
            LastRoll = value;
            SixStreak = value == 6 ? SixStreak + 1 : 0;

            if (SixStreak >= 3)
            {
                outcome.TurnLost = true;
                AdvanceTurn();
            }
            else
            {
                outcome.Movable = MovablePawns(Current, value);
                if (outcome.Movable.Count == 0)
                {
                    outcome.NoMoves = true;
                    // A six still earns another roll even when nothing can use it.
                    if (value == 6) Phase = TurnPhase.Roll;
                    else AdvanceTurn();
                }
                else
                {
                    Phase = TurnPhase.Move;
                }
            }

            outcome.NextPlayer = Current;
            outcome.NextPhase = Phase;
            return outcome;
        }

        public MoveOutcome Move(int pawn)
        {
            if (Phase != TurnPhase.Move) throw new InvalidOperationException($"Cannot move during {Phase}.");
            if (pawn < 0 || pawn >= LudoRules.PawnsPerPlayer) throw new ArgumentOutOfRangeException(nameof(pawn));
            if (!CanMove(Current, pawn, LastRoll)) throw new InvalidOperationException($"Pawn {pawn} cannot move {LastRoll}.");

            var color = Current;
            var from = _steps[(int)color][pawn];
            var to = TargetStep(color, pawn, LastRoll);
            _steps[(int)color][pawn] = to;

            var outcome = new MoveOutcome { Player = color, Pawn = pawn, FromStep = from, ToStep = to };

            var track = LudoRules.TrackIndex(color, to);
            if (track >= 0 && !LudoRules.IsSafeTrackIndex(track))
            {
                foreach (var other in Seats)
                {
                    if (AreTeammates(color, other) || _left[(int)other]) continue;
                    for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                    {
                        var s = _steps[(int)other][p];
                        if (LudoRules.TrackIndex(other, s) != track) continue;
                        outcome.Captures.Add(new Capture(other, p, s));
                        _steps[(int)other][p] = LudoRules.Yard;
                    }
                }
            }

            outcome.ReachedHome = to == LudoRules.FinishStep;
            outcome.ExtraTurn = LastRoll == 6 || outcome.Captures.Count > 0 || outcome.ReachedHome;

            if (outcome.ReachedHome && PawnsHome(color) >= Config.PawnsToWin && !_finished.Contains(color))
            {
                _finished.Add(color);
                outcome.PlayerFinished = true;
            }

            if (CheckGameOver())
            {
                outcome.GameOver = true;
                outcome.ExtraTurn = false;
            }
            else if (outcome.PlayerFinished || !outcome.ExtraTurn)
            {
                outcome.ExtraTurn = false;
                AdvanceTurn();
            }
            else
            {
                Phase = TurnPhase.Roll;
            }

            outcome.NextPlayer = Current;
            return outcome;
        }

        /// <summary>A player quit or was removed. Their pawns leave the board.</summary>
        public void Forfeit(PlayerColor color)
        {
            if (!_active[(int)color] || _left[(int)color] || IsOver) return;
            if (_finished.Contains(color)) return; // already placed: leaving changes nothing
            _left[(int)color] = true;
            _leftOrder.Add(color);
            for (var p = 0; p < LudoRules.PawnsPerPlayer; p++) _steps[(int)color][p] = LudoRules.Yard;

            if (CheckGameOver()) return;
            if (Current == color) AdvanceTurn();
        }

        /// <summary>
        /// Overwrite the position with a server snapshot (reconnect / resync).
        /// <paramref name="flatSteps"/> holds 16 steps, colour-major.
        /// </summary>
        public void Restore(int[] flatSteps, PlayerColor current, TurnPhase phase, int lastRoll, int sixStreak,
            IEnumerable<PlayerColor> finished, IEnumerable<PlayerColor> left)
        {
            if (flatSteps == null || flatSteps.Length != 16) throw new ArgumentException("Need 16 steps.");
            for (var c = 0; c < 4; c++)
            for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                _steps[c][p] = flatSteps[c * 4 + p];
            _finished.Clear();
            if (finished != null) _finished.AddRange(finished);
            for (var c = 0; c < 4; c++) _left[c] = false;
            _leftOrder.Clear();
            if (left != null) _leftOrder.AddRange(left);
            foreach (var l in _leftOrder) _left[(int)l] = true;
            Current = current;
            LastRoll = lastRoll;
            SixStreak = sixStreak;
            Phase = phase == TurnPhase.Over ? TurnPhase.Roll : phase;
            if (phase == TurnPhase.Over) FinishRanking();
        }

        /// <summary>End now and rank everyone still playing by progress.</summary>
        public void EndEarly()
        {
            if (IsOver) return;
            FinishRanking();
        }

        private bool StillPlaying(PlayerColor c) => !_left[(int)c] && !_finished.Contains(c);

        private bool CheckGameOver()
        {
            if (IsOver) return true;
            var playing = Seats.Where(StillPlaying).ToList();

            bool over;
            switch (Config.Variant)
            {
                case GameVariant.Quick:
                    over = _finished.Count >= 1 || playing.Count <= 1;
                    break;
                case GameVariant.Team:
                    over = Seats.Any(c => TeamDone(c)) || TeamsStanding() <= 1;
                    break;
                default:
                    over = playing.Count <= 1;
                    break;
            }

            if (over) FinishRanking();
            return over;
        }

        private bool TeamDone(PlayerColor c) =>
            _finished.Contains(c) && _finished.Contains(LudoRules.Partner(c));

        private int TeamsStanding()
        {
            var redTeam = !(_left[0] && _left[2]);
            var greenTeam = !(_left[1] && _left[3]);
            return (redTeam ? 1 : 0) + (greenTeam ? 1 : 0);
        }

        private void FinishRanking()
        {
            _ranking.Clear();
            if (Config.Variant == GameVariant.Team)
            {
                var winner = Seats.FirstOrDefault(TeamDone);
                if (!TeamDone(winner))
                {
                    // Decide by standing teams, then combined progress.
                    var redScore = TeamScore(PlayerColor.Red);
                    var greenScore = TeamScore(PlayerColor.Green);
                    winner = redScore >= greenScore ? PlayerColor.Red : PlayerColor.Green;
                }
                _ranking.Add(winner);
                _ranking.Add(LudoRules.Partner(winner));
                var loser = (PlayerColor)(((int)winner + 1) % 4);
                _ranking.Add(loser);
                _ranking.Add(LudoRules.Partner(loser));
            }
            else
            {
                _ranking.AddRange(_finished);
                _ranking.AddRange(Seats
                    .Where(c => !_finished.Contains(c) && !_left[(int)c])
                    .OrderByDescending(Progress)
                    .ThenBy(c => (int)c));
                _ranking.AddRange(Enumerable.Reverse(_leftOrder)); // first to quit is last
            }
            Phase = TurnPhase.Over;
        }

        private int TeamScore(PlayerColor c)
        {
            var partner = LudoRules.Partner(c);
            var standing = (_left[(int)c] ? 0 : 1) + (_left[(int)partner] ? 0 : 1);
            return standing * 10000 + Progress(c) + Progress(partner);
        }

        private void AdvanceTurn()
        {
            SixStreak = 0;
            TurnNumber++;
            var idx = IndexOfSeat(Current);
            for (var i = 1; i <= Seats.Count; i++)
            {
                var next = Seats[(idx + i) % Seats.Count];
                if (StillPlaying(next))
                {
                    Current = next;
                    Phase = TurnPhase.Roll;
                    return;
                }
            }
            FinishRanking();
        }

        private int IndexOfSeat(PlayerColor c)
        {
            for (var i = 0; i < Seats.Count; i++)
                if (Seats[i] == c) return i;
            return 0;
        }
    }
}
