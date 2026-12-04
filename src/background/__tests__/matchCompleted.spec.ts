import postChannelMessage from "../../broadcastChannel/postChannelMessage";
import { ResultSpec } from "../../types/greTypes";
import handler from "../onLabel/MatchGameRoomStateChangedEvent";
import globalStore from "../store";
import { resetCurrentMatch } from "../store/currentMatchStore";

jest.mock("../../broadcastChannel/postChannelMessage", () => ({
  __esModule: true,
  default: jest.fn(),
}));

function game(winningTeamId: number): ResultSpec {
  return {
    scope: "MatchScope_Game",
    result: "ResultType_WinLoss",
    winningTeamId,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetCurrentMatch();
  Object.assign(globalStore.currentMatch, {
    matchId: "completed-match",
    eventId: "Traditional_Ladder",
    playerSeat: 2,
    oppSeat: 1,
    opponent: { cardsUsed: [] },
  });
  globalStore.currentMatch.gameInfo.matchWinCondition =
    "MatchWinCondition_Best2of3";
  globalStore.currentActionLog.lines = [];
});

it.each([
  ["win", game(2), 2, 1, 0],
  ["loss", game(1), 1, 2, 0],
  [
    "draw",
    { scope: "MatchScope_Game", result: "ResultType_Draw", winningTeamId: 2 },
    1,
    1,
    1,
  ],
] as const)(
  "saves the final %s when MatchCompleted precedes the last GRE update",
  async (_label, finalGame, playerWins, opponentWins, draws) => {
    // The real log reports MatchCompleted while GRE still has a 1:1 score.
    // The final GRE GameOver message comes three log lines later.
    const previousResults = [game(2), game(1)];
    globalStore.currentMatch.gameInfo.results = previousResults;
    const results = [...previousResults, finalGame];

    await handler({
      json: {
        matchGameRoomStateChangedEvent: {
          gameRoomInfo: {
            stateType: "MatchGameRoomStateType_MatchCompleted",
            gameRoomConfig: { matchId: "completed-match" },
            finalMatchResult: {
              matchId: "completed-match",
              resultList: [
                ...results,
                {
                  scope: "MatchScope_Match",
                  result: "ResultType_WinLoss",
                  winningTeamId: finalGame.winningTeamId,
                },
              ],
            },
          },
        },
      },
    } as never);

    expect(postChannelMessage).toHaveBeenCalledWith({
      type: "GAME_STATS",
      value: expect.objectContaining({
        id: "completed-match",
        bestOf: 3,
        player: expect.objectContaining({ wins: playerWins }),
        opponent: expect.objectContaining({ wins: opponentWins }),
        draws,
      }),
    });
  }
);
