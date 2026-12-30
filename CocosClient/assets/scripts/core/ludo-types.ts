/** Seat colours, in clockwise turn order around the board. */
export enum PlayerColor { Red = 0, Green = 1, Yellow = 2, Blue = 3 }

export enum GameVariant {
    /** All four pawns start in the yard; first to bring all four home wins. */
    Classic = 0,
    /** Pawns start on their start cell; first to bring two pawns home wins. */
    Quick = 1,
    /** 2v2, partners sit opposite. A team wins when both partners are home. */
    Team = 2,
}

export enum TurnPhase { Roll = 0, Move = 1, Over = 2 }

export enum BotLevel { Easy = 0, Medium = 1, Hard = 2 }

export interface GameConfig {
    variant: GameVariant;
    seats: PlayerColor[];
}

export function pawnsToWin(variant: GameVariant): number {
    return variant === GameVariant.Quick ? 2 : 4;
}

export function seatsFor(count: number, variant: GameVariant = GameVariant.Classic): PlayerColor[] {
    if (variant === GameVariant.Team) count = 4;
    if (count === 2) return [PlayerColor.Red, PlayerColor.Yellow];
    if (count === 3) return [PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow];
    return [PlayerColor.Red, PlayerColor.Green, PlayerColor.Yellow, PlayerColor.Blue];
}

export interface Capture {
    color: PlayerColor;
    pawn: number;
    fromStep: number;
}

export interface RollOutcome {
    player: PlayerColor;
    value: number;
    /** Third six in a row: the turn is forfeited. */
    turnLost: boolean;
    /** No pawn can use this roll. */
    noMoves: boolean;
    movable: number[];
    nextPlayer: PlayerColor;
    nextPhase: TurnPhase;
}

export interface MoveOutcome {
    player: PlayerColor;
    pawn: number;
    fromStep: number;
    toStep: number;
    captures: Capture[];
    reachedHome: boolean;
    extraTurn: boolean;
    playerFinished: boolean;
    gameOver: boolean;
    nextPlayer: PlayerColor;
}
