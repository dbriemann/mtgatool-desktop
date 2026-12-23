import { ActionLogLine } from "../components/action-log-v2/types";
import { InternalMatch } from "../types/match";

export interface GameManaStats {
  /** One value per completed player turn, up to three. */
  earlyLandDrops: boolean[];
  firstDraws: (number | null)[];
}

export function actionLogLines(match: InternalMatch): ActionLogLine[] {
  const { actionLog: log } = match;
  return log && typeof log === "object" && Array.isArray(log.lines)
    ? log.lines
    : [];
}

interface LoggedGame extends GameManaStats {
  lastTurn: number;
  activeSeat: number;
  landPlayed: boolean;
  valid: boolean;
  winner?: number;
}

function newGame(): LoggedGame {
  return {
    earlyLandDrops: [],
    firstDraws: [],
    lastTurn: 0,
    activeSeat: 0,
    landPlayed: false,
    valid: true,
  };
}

/** Recover play/draw details from complete, structured action logs. A match
 * with ambiguous game boundaries is excluded rather than attributing one
 * game's land plays to a different game's result. */
export default function actionLogManaStats(
  match: InternalMatch
): Record<number, GameManaStats> {
  const lines = actionLogLines(match);
  if (!lines.length) return {};

  const { seat } = match.player;
  if (seat !== 1 && seat !== 2) return {};
  const games: LoggedGame[] = [];
  let game = newGame();

  lines.forEach((line) => {
    if (line.type === "WIN" || line.type === "GAME_DRAW") {
      games.push({ ...game, winner: line.type === "WIN" ? line.seat : 0 });
      game = newGame();
      return;
    }

    if (
      line.type === "TURN_INFO" &&
      line.subType === "BEGIN" &&
      line.turnNumber
    ) {
      const { turnNumber, activePlayer } = line;
      // Some old logs omit an intermission result, but restart at turn one.
      if (turnNumber === 1 && game.lastTurn > 1) {
        games.push(game);
        game = newGame();
      }
      // Ignore late events after an outcome marker until the next game starts.
      if (game.lastTurn === 0 && turnNumber !== 1) return;
      if (turnNumber === game.lastTurn) return;
      if (turnNumber !== game.lastTurn + 1 || !activePlayer) game.valid = false;
      if (game.activeSeat === seat && game.earlyLandDrops.length < 3) {
        game.earlyLandDrops.push(game.landPlayed);
      }
      game.lastTurn = turnNumber;
      game.activeSeat = activePlayer || 0;
      game.landPlayed = false;
    }

    if (
      line.type === "PLAY" &&
      line.seat === seat &&
      game.activeSeat === seat
    ) {
      game.landPlayed = true;
    }
    if (
      line.type === "DRAW" &&
      line.seat === seat &&
      game.lastTurn > 0 &&
      game.firstDraws.length < 5
    ) {
      game.firstDraws.push(line.grpId);
    }
  });
  if (game.lastTurn > 0) games.push(game);

  const recordedGames = Object.values(match.gameStats);
  if (
    Object.keys(match.gameStats).some((key, index) => Number(key) !== index) ||
    games.length !== recordedGames.length ||
    games.some(
      (g, index) =>
        !recordedGames[index] ||
        (g.winner !== undefined && g.winner !== recordedGames[index].winner)
    )
  ) {
    return {};
  }

  const result: Record<number, GameManaStats> = {};
  games.forEach((g, index) => {
    if (g.valid && g.lastTurn > 0) {
      result[index] = {
        earlyLandDrops: g.earlyLandDrops,
        firstDraws: g.firstDraws,
      };
    }
  });
  return result;
}
