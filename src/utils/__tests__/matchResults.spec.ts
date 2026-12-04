import { convertDbMatchToData } from "../../components/views/history/convertDbMatchData";
import { DbMatch } from "../../types/dbTypes";
import { ResultSpec } from "../../types/greTypes";
import {
  countGameResults,
  cumulativeWinrates,
  currentMatchStreak,
  gameResultWinner,
  matchRecord,
  resultClass,
  resultColor,
} from "../matchResults";
import doHistoryFilter from "../tables/doHistoryFilter";

const win = { playerWins: 2, playerLosses: 1 };
const loss = { playerWins: 1, playerLosses: 2 };
const draw = { playerWins: 0, playerLosses: 0 };
const tie = { playerWins: 1, playerLosses: 1 };

it("counts draws separately without changing the win rate", () => {
  expect(matchRecord([win, draw, loss, tie])).toEqual({
    total: 4,
    wins: 1,
    losses: 1,
    draws: 2,
    decided: 2,
    winrate: 50,
  });
  expect(matchRecord([draw, tie]).winrate).toBe(0);
  expect(matchRecord([]).winrate).toBe(0);
});

it("keeps cumulative win rate flat across draws and preserves match indices", () => {
  expect(cumulativeWinrates([draw, win, draw, loss, tie])).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 100 },
    { x: 2, y: 100 },
    { x: 3, y: 50 },
    { x: 4, y: 50 },
  ]);
});

it.each([win, loss])(
  "a draw breaks both winning and losing streaks (%o)",
  (result) => {
    expect(currentMatchStreak([result, result, draw])).toEqual({
      length: 0,
      wins: false,
    });
    expect(currentMatchStreak([result, draw, result])).toEqual({
      length: 1,
      wins: result === win,
    });
    expect(currentMatchStreak([result, result])).toEqual({
      length: 2,
      wins: result === win,
    });
  }
);

it.each([0, 1, 2])(
  "ignores team id %i when Arena reports a draw",
  (winningTeamId) => {
    const result: ResultSpec = {
      scope: "MatchScope_Game",
      result: "ResultType_Draw",
      winningTeamId,
    };
    expect(gameResultWinner(result)).toBe(0);
    expect(countGameResults([result], 1, 2)).toEqual({
      playerWins: 0,
      opponentWins: 0,
      draws: 1,
    });
    expect(countGameResults([result], 2, 1)).toEqual({
      playerWins: 0,
      opponentWins: 0,
      draws: 1,
    });
  }
);

it("counts only game results, including draws in a decided match", () => {
  const results: ResultSpec[] = [
    {
      scope: "MatchScope_Game",
      result: "ResultType_WinLoss",
      winningTeamId: 1,
    },
    { scope: "MatchScope_Game", result: "ResultType_Draw" },
    {
      scope: "MatchScope_Game",
      result: "ResultType_WinLoss",
      winningTeamId: 2,
    },
    {
      scope: "MatchScope_Game",
      result: "ResultType_WinLoss",
      winningTeamId: 1,
    },
    {
      scope: "MatchScope_Match",
      result: "ResultType_WinLoss",
      winningTeamId: 1,
    },
  ];
  expect(countGameResults(results, 1, 2)).toEqual({
    playerWins: 2,
    opponentWins: 1,
    draws: 1,
  });
});

it("uses a neutral color and class for tied results", () => {
  expect(resultColor(0, 0)).toBe("var(--color-text-dark)");
  expect(resultClass(1, 1)).toBe("draw-result");
  expect(resultClass(1, 0)).toBe("green");
  expect(resultClass(0, 1)).toBe("red");
});

it("keeps drawn matches out of the history loss filter", () => {
  const matches = [win, loss, draw, tie].map((score) =>
    convertDbMatchToData({
      ...score,
      internalMatch: { player: { name: "Player", rank: "Gold" } },
    } as DbMatch)
  );
  expect(matches.map((m) => m.win)).toEqual([true, false, null, null]);
  const filter = (value: boolean) =>
    doHistoryFilter(matches, [
      {
        type: "inbool",
        id: "win",
        value: { type: "win", value, mode: "=", not: false },
      },
    ]);
  expect(filter(false)).toEqual([matches[1]]);
  expect(filter(true)).toEqual([matches[0]]);
  expect(doHistoryFilter(matches, [])).toHaveLength(4);
});
