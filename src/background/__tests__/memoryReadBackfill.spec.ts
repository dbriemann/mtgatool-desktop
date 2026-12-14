import postChannelMessage from "../../broadcastChannel/postChannelMessage";
import LogEntry from "../../types/logDecoder";
import logEntrySwitch from "../logEntrySwitch";
import { setLiveLog } from "../logReadState";

jest.mock("../../broadcastChannel/postChannelMessage");
jest.mock("../../data/logCapture", () => ({ isEntryWanted: () => false }));
jest.mock("../onLabel", () => ({
  InStartHook: jest.requireActual("../onLabel/InStartHook").default,
}));

const send = postChannelMessage as jest.MockedFunction<
  typeof postChannelMessage
>;

function replayLoginEntries() {
  (["==>", "<=="] as const).forEach((arrow) => {
    logEntrySwitch({
      label: "GraphGetGraphState",
      arrow,
      json: {},
    } as LogEntry);
    logEntrySwitch({
      label: "StartHook",
      arrow,
      json: { InventoryInfo: { Gold: 100 } },
    } as LogEntry);
  });
}

afterEach(() => {
  setLiveLog(false);
  send.mockClear();
});

it("imports inventory without requesting live memory for historical log entries", () => {
  replayLoginEntries();

  expect(send.mock.calls).toEqual([
    [
      {
        type: "PLAYER_INVENTORY",
        refreshCollection: false,
        value: { Gold: 100 },
      },
    ],
  ]);
});

it("requests account and collection memory once per live response", () => {
  setLiveLog(true);
  replayLoginEntries();

  expect(send.mock.calls.map(([message]) => message)).toEqual([
    { type: "DAEMON_GET_PLAYER_ID" },
    { type: "PLAYER_INVENTORY", refreshCollection: true, value: { Gold: 100 } },
  ]);
});
