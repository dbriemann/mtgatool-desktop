import { existsSync } from "fs";

import postChannelMessage from "../broadcastChannel/postChannelMessage";
import readCards from "../reader/readCards";
import readDecks from "../reader/readDecks";
import getLocalSetting from "../utils/getLocalSetting";
import ArenaLogWatcher from "./arena-log-watcher";
import catchUpDraftFromMemory from "./catchUpDraftFromMemory";
import findInProgressMatch from "./findInProgressMatch";
import logEntrySwitch from "./logEntrySwitch";
import { isLiveLog, setLiveLog } from "./logReadState";

/**
 * Whether the watcher has run once in this session. The mid-match rewind below
 * is a startup concern; a later start is someone resuming, not the app opening.
 */
let hasStartedBefore = false;

export default function start(): undefined | (() => void) {
  const path = getLocalSetting("logPath");
  if (!existsSync(path)) {
    postChannelMessage({
      type: "LOG_READ_FINISHED",
    });
    postChannelMessage({
      type: "POPUP",
      text: "Player log not found! please check your settings.",
      duration: 15000,
    });
    return undefined;
  }

  const starting = !hasStartedBefore;
  const skipInitialBackfill =
    !starting || getLocalSetting("importLogHistory") !== "true";

  // Opening the tracker during a game would otherwise join the match halfway
  // and save it with no decklists and a 0-0 scoreline. Start from that match's
  // beginning instead; null when nothing is being played, which is the usual
  // case and leaves startup exactly as it was.
  //
  // Only when the tracker itself starts, which is what this is for. The watcher
  // is also restarted by hand from the settings page, and doing it again there
  // would replay the match from its beginning every press — megabytes of log,
  // re-read for no reason, because nothing about the game changed.
  const inProgress =
    skipInitialBackfill && starting ? findInProgressMatch(path) : null;
  hasStartedBefore = true;

  setLiveLog(inProgress !== null);
  if (inProgress !== null) {
    // Everything about to be replayed belongs to the match being played right
    // now, so the handlers that read live game memory — the opponent's rank
    // above all — are reading the very match they are being asked about. The
    // flag exists to stop those reads during a *historical* catch-up, where
    // they would answer about the wrong game; here it would only throw away
    // the rank that made the match look broken in the first place.
    console.log(`[log] match in progress, replaying it from ${inProgress}`);
  }

  let stopped = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const stopWatching = ArenaLogWatcher.start({
    path,
    // Keep each chunk comfortably below the decoder's buffer limit.
    chunkSize: 4 * 1024 * 1024,
    // Forward-only by default: skip replaying the whole Player.log on startup
    // (rank is gone from the log anyway, and matches are already in the DB /
    // restored from cloud). Users can opt into a full import in Data settings.
    skipInitialBackfill,
    initialPosition: inProgress ?? undefined,
    onLogEntry: (entry) => {
      logEntrySwitch(entry);
      // This was spammy for no reason
      postChannelMessage({
        type: "LOG_MESSAGE_RECV",
        value: { ...entry, json: {} },
      });
    },
    onError: console.error,
    onFinish: () => {
      const initialCatchUp = starting && !isLiveLog();
      setLiveLog(true);
      if (initialCatchUp) {
        // Refresh current memory once after catch-up. Native reads scan the
        // process table on Linux, so run the background reads sequentially.
        refreshTimer = global.setTimeout(async () => {
          postChannelMessage({ type: "DAEMON_GET_PLAYER_ID" });
          await readDecks();
          if (!stopped) await readCards();
          if (!stopped) await catchUpDraftFromMemory().catch(() => undefined);
        }, 3000);
      }
      postChannelMessage({
        type: "LOG_READ_FINISHED",
      });
    },
  });

  return () => {
    stopped = true;
    if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    stopWatching();
  };
}
