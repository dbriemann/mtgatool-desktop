import { ResultSpec } from "../types/greTypes";
import { InternalMatch } from "../types/match";

export type MatchOutcome = "win" | "loss" | "draw";

export interface MatchScore {
  playerWins: number;
  playerLosses: number;
}

export function matchOutcome(wins: number, losses: number): MatchOutcome {
  if (wins > losses) return "win";
  if (wins < losses) return "loss";
  return "draw";
}

export function resultColor(wins: number, losses: number): string {
  const outcome = matchOutcome(wins, losses);
  if (outcome === "win") return "var(--color-g)";
  if (outcome === "loss") return "var(--color-r)";
  return "var(--color-text-dark)";
}

export function resultClass(wins: number, losses: number): string {
  const outcome = matchOutcome(wins, losses);
  if (outcome === "win") return "green";
  if (outcome === "loss") return "red";
  return "draw-result";
}

export function matchRecord(matches: MatchScore[]) {
  const wins = matches.filter((m) => m.playerWins > m.playerLosses).length;
  const losses = matches.filter((m) => m.playerWins < m.playerLosses).length;
  const decided = wins + losses;
  return {
    total: matches.length,
    wins,
    losses,
    draws: matches.length - decided,
    decided,
    winrate: decided ? (100 * wins) / decided : 0,
  };
}

// Input is in play order. A draw ends either kind of streak.
export function currentMatchStreak(matches: MatchScore[]) {
  let length = 0;
  let wins = false;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const outcome = matchOutcome(
      matches[i].playerWins,
      matches[i].playerLosses
    );
    if (outcome === "draw") break;
    const won = outcome === "win";
    if (length && won !== wins) break;
    wins = won;
    length += 1;
  }
  return { length, wins };
}

// Keep a point for each match so deck bands and season dividers stay aligned.
export function cumulativeWinrates(matches: MatchScore[]) {
  let wins = 0;
  let decided = 0;
  return matches.map((m, x) => {
    const outcome = matchOutcome(m.playerWins, m.playerLosses);
    if (outcome === "win") wins += 1;
    if (outcome !== "draw") decided += 1;
    return { x, y: decided ? (100 * wins) / decided : 0 };
  });
}

// Arena may attach a team id to a draw. The result type takes precedence.
export function gameResultWinner(result: ResultSpec): number {
  return result.result === "ResultType_Draw" ? 0 : result.winningTeamId || 0;
}

// Old recordings only tracked the starting seat for the match's first game.
export function gameOnThePlay(
  match: InternalMatch,
  index: number
): boolean | undefined {
  const game = match.gameStats[index];
  if (!game) return undefined;

  if (match.toolVersion >= 262400) {
    return game.onThePlay > 0
      ? game.onThePlay === match.player.seat
      : undefined;
  }
  if (index === 0) {
    return match.onThePlay > 0
      ? match.onThePlay === match.player.seat
      : undefined;
  }
  const previous = match.gameStats[index - 1];
  return previous && previous.winner > 0
    ? previous.winner !== match.player.seat
    : undefined;
}

export function countGameResults(
  results: ResultSpec[],
  playerSeat: number,
  opponentSeat: number
) {
  let playerWins = 0;
  let opponentWins = 0;
  let draws = 0;
  results.forEach((result) => {
    if (result.scope !== "MatchScope_Game") return;
    const winner = gameResultWinner(result);
    if (result.result === "ResultType_Draw") draws += 1;
    else if (winner === playerSeat) playerWins += 1;
    else if (winner === opponentSeat) opponentWins += 1;
  });
  return { playerWins, opponentWins, draws };
}
