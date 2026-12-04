import GREMessage from "../greToClientInterpreter";
import globalStore from "../store";
import { resetCurrentMatch } from "../store/currentMatchStore";

jest.mock("../../broadcastChannel/postChannelMessage", () => ({
  __esModule: true,
  default: jest.fn(),
}));

beforeEach(() => {
  resetCurrentMatch();
  globalStore.currentActionLog.lines = [];
  globalStore.currentMatch.gameInfo.results = [
    { scope: "MatchScope_Game", result: "ResultType_Draw" },
  ];
});

it.each([0, 1, 2])(
  "records Arena draws with team id %i without declaring a winner",
  (winningTeamId) => {
    GREMessage({
      systemSeatIds: [1, 2],
      type: "GREMessageType_IntermissionReq",
      intermissionReq: {
        options: [],
        result: { result: "ResultType_Draw", winningTeamId },
      },
    });
    expect(globalStore.currentMatch.gameWinner).toBe(0);
    expect(globalStore.currentMatch.matchGameStats[0].winner).toBe(0);
    expect(globalStore.currentActionLog.lines).toEqual([
      expect.objectContaining({ type: "GAME_DRAW", seat: 0 }),
    ]);
  }
);
