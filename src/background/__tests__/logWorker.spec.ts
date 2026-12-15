import fs from "fs";

import postChannelMessage from "../../broadcastChannel/postChannelMessage";
import getLocalSetting from "../../utils/getLocalSetting";
import ArenaLogWatcher from "../arena-log-watcher";
import { setLiveLog } from "../logReadState";
import start from "../worker";

jest.mock("../../broadcastChannel/postChannelMessage", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../../utils/getLocalSetting", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../catchUpDraftFromMemory", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../findInProgressMatch", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../logEntrySwitch", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../../reader/readCards", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../../reader/readDecks", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("../arena-log-watcher", () => ({
  __esModule: true,
  default: { start: jest.fn() },
}));

it("cancels the startup memory refresh and resumes without replaying the log", () => {
  jest.useFakeTimers();
  const exists = jest.spyOn(fs, "existsSync").mockReturnValue(true);
  const settings = getLocalSetting as jest.MockedFunction<
    typeof getLocalSetting
  >;
  const watch = ArenaLogWatcher.start as jest.MockedFunction<
    typeof ArenaLogWatcher.start
  >;
  const stopWatching = jest.fn();
  settings.mockImplementation((key) =>
    key === "importLogHistory" ? "true" : "/Player.log"
  );
  watch.mockReturnValue(stopWatching);

  try {
    const stop = start();
    const [initial] = watch.mock.calls[0];
    expect(initial.skipInitialBackfill).toBe(false);
    initial.onFinish();
    stop?.();

    const stopResumed = start();
    const [resumed] = watch.mock.calls[1];
    expect(resumed.skipInitialBackfill).toBe(true);
    resumed.onFinish();
    jest.advanceTimersByTime(3000);

    expect(stopWatching).toHaveBeenCalledTimes(1);
    expect(postChannelMessage).not.toHaveBeenCalledWith({
      type: "DAEMON_GET_PLAYER_ID",
    });
    stopResumed?.();
  } finally {
    setLiveLog(false);
    exists.mockRestore();
    jest.useRealTimers();
  }
});
