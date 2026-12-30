import { PlayerColor } from './ludo-types';

/*
 * Board constants and the mapping from a pawn's per-player step count to
 * cells on the 15x15 grid.
 *
 * A pawn's position is its step count from its own start cell:
 *   -1      in the yard
 *   0..50   on the shared 52-cell track
 *   51..55  in its coloured home lane
 *   56      finished (in the centre)
 */
export const PAWNS = 4;
export const TRACK_LENGTH = 52;
export const YARD = -1;
export const LAST_TRACK_STEP = 50;
export const HOME_LANE_FIRST = 51;
export const FINISH = 56;
export const SEAT_STRIDE = 13;

/** Track indices that are safe: the four start cells and the four stars. */
const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];

export interface GridCell { col: number; row: number }

const cell = (col: number, row: number): GridCell => ({ col, row });

/** The shared track, row 0 at the top, starting on Red's start cell and running clockwise. */
export const TRACK: GridCell[] = buildTrack();

/** Home lane cells per colour, ordered from the track inwards. */
export const HOME_LANES: GridCell[][] = [
    [cell(7, 13), cell(7, 12), cell(7, 11), cell(7, 10), cell(7, 9)],
    [cell(1, 7), cell(2, 7), cell(3, 7), cell(4, 7), cell(5, 7)],
    [cell(7, 1), cell(7, 2), cell(7, 3), cell(7, 4), cell(7, 5)],
    [cell(13, 7), cell(12, 7), cell(11, 7), cell(10, 7), cell(9, 7)],
];

/** Track index for a step on the shared track, or -1 when the pawn is off it. */
export function trackIndex(color: PlayerColor, step: number): number {
    if (step < 0 || step > LAST_TRACK_STEP) return -1;
    return (color * SEAT_STRIDE + step) % TRACK_LENGTH;
}

export function isSafeTrackIndex(track: number): boolean {
    return track < 0 || SAFE.indexOf(track) >= 0;
}

/** Grid cell for a pawn's step. Yard and finish have no single cell (returns the centre). */
export function cellFor(color: PlayerColor, step: number): GridCell {
    if (step >= 0 && step <= LAST_TRACK_STEP) return TRACK[trackIndex(color, step)];
    if (step >= HOME_LANE_FIRST && step < FINISH) return HOME_LANES[color][step - HOME_LANE_FIRST];
    return cell(7, 7);
}

export function partner(color: PlayerColor): PlayerColor {
    return (color + 2) % 4;
}

function buildTrack(): GridCell[] {
    const t: GridCell[] = [];
    for (let r = 13; r >= 9; r--) t.push(cell(6, r));  // red arm, up
    for (let c = 5; c >= 0; c--) t.push(cell(c, 8));   // left arm, bottom row
    t.push(cell(0, 7), cell(0, 6));
    for (let c = 1; c <= 5; c++) t.push(cell(c, 6));   // left arm, top row
    for (let r = 5; r >= 0; r--) t.push(cell(6, r));   // top arm, up
    t.push(cell(7, 0), cell(8, 0));
    for (let r = 1; r <= 5; r++) t.push(cell(8, r));   // top arm, down
    for (let c = 9; c <= 14; c++) t.push(cell(c, 6));  // right arm, top row
    t.push(cell(14, 7), cell(14, 8));
    for (let c = 13; c >= 9; c--) t.push(cell(c, 8));  // right arm, bottom row
    for (let r = 9; r <= 14; r++) t.push(cell(8, r));  // bottom arm, down
    t.push(cell(7, 14), cell(6, 14));
    return t;
}
