namespace RoyalLudo.Core
{
    /// <summary>
    /// Board constants and the mapping from a pawn's per-player step count to
    /// cells on the 15x15 grid.
    ///
    /// A pawn's position is its step count from its own start cell:
    ///   -1      in the yard
    ///   0..50   on the shared 52-cell track
    ///   51..55  in its coloured home lane
    ///   56      finished (in the centre)
    /// </summary>
    public static class LudoRules
    {
        public const int PawnsPerPlayer = 4;
        public const int TrackLength = 52;
        public const int Yard = -1;
        public const int LastTrackStep = 50;
        public const int HomeLaneFirstStep = 51;
        public const int FinishStep = 56;
        public const int SeatStride = 13;

        /// <summary>Track indices that are safe: the four start cells and the four stars.</summary>
        public static readonly int[] SafeTrackIndices = { 0, 8, 13, 21, 26, 34, 39, 47 };

        /// <summary>
        /// The shared track as (column,row) grid cells, row 0 at the top,
        /// starting on Red's start cell and running clockwise.
        /// </summary>
        public static readonly GridCell[] Track = BuildTrack();

        /// <summary>Home lane cells per colour, ordered from the track inwards.</summary>
        public static readonly GridCell[][] HomeLanes =
        {
            new[] { new GridCell(7, 13), new GridCell(7, 12), new GridCell(7, 11), new GridCell(7, 10), new GridCell(7, 9) },
            new[] { new GridCell(1, 7), new GridCell(2, 7), new GridCell(3, 7), new GridCell(4, 7), new GridCell(5, 7) },
            new[] { new GridCell(7, 1), new GridCell(7, 2), new GridCell(7, 3), new GridCell(7, 4), new GridCell(7, 5) },
            new[] { new GridCell(13, 7), new GridCell(12, 7), new GridCell(11, 7), new GridCell(10, 7), new GridCell(9, 7) },
        };

        public static int StartIndex(PlayerColor color) => (int)color * SeatStride;

        /// <summary>Track index for a step on the shared track, or -1 when the pawn is off it.</summary>
        public static int TrackIndex(PlayerColor color, int step)
        {
            if (step < 0 || step > LastTrackStep) return -1;
            return (StartIndex(color) + step) % TrackLength;
        }

        public static bool IsSafeTrackIndex(int trackIndex)
        {
            if (trackIndex < 0) return true;
            foreach (var s in SafeTrackIndices)
                if (s == trackIndex) return true;
            return false;
        }

        /// <summary>Grid cell for a pawn's step. Yard and finish have no single cell (returns Centre for finish).</summary>
        public static GridCell CellFor(PlayerColor color, int step)
        {
            if (step >= 0 && step <= LastTrackStep) return Track[TrackIndex(color, step)];
            if (step >= HomeLaneFirstStep && step < FinishStep) return HomeLanes[(int)color][step - HomeLaneFirstStep];
            return new GridCell(7, 7);
        }

        public static PlayerColor Partner(PlayerColor color) => (PlayerColor)(((int)color + 2) % 4);

        private static GridCell[] BuildTrack()
        {
            var t = new System.Collections.Generic.List<GridCell>(TrackLength);
            for (var r = 13; r >= 9; r--) t.Add(new GridCell(6, r));      // red arm, up
            for (var c = 5; c >= 0; c--) t.Add(new GridCell(c, 8));       // left arm, bottom row
            t.Add(new GridCell(0, 7));
            t.Add(new GridCell(0, 6));
            for (var c = 1; c <= 5; c++) t.Add(new GridCell(c, 6));       // left arm, top row
            for (var r = 5; r >= 0; r--) t.Add(new GridCell(6, r));       // top arm, up
            t.Add(new GridCell(7, 0));
            t.Add(new GridCell(8, 0));
            for (var r = 1; r <= 5; r++) t.Add(new GridCell(8, r));       // top arm, down
            for (var c = 9; c <= 14; c++) t.Add(new GridCell(c, 6));      // right arm, top row
            t.Add(new GridCell(14, 7));
            t.Add(new GridCell(14, 8));
            for (var c = 13; c >= 9; c--) t.Add(new GridCell(c, 8));      // right arm, bottom row
            for (var r = 9; r <= 14; r++) t.Add(new GridCell(8, r));      // bottom arm, down
            t.Add(new GridCell(7, 14));
            t.Add(new GridCell(6, 14));
            return t.ToArray();
        }
    }

    public readonly struct GridCell
    {
        public readonly int Col;
        public readonly int Row;

        public GridCell(int col, int row)
        {
            Col = col;
            Row = row;
        }

        public override string ToString() => $"({Col},{Row})";
    }
}
