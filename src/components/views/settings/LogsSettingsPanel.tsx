import { useCallback, useEffect, useState } from "react";
import { useDispatch } from "react-redux";

import postChannelMessage from "../../../broadcastChannel/postChannelMessage";
import reduxAction from "../../../redux/reduxAction";
import electron from "../../../utils/electron/electronWrapper";
import isElectron from "../../../utils/electron/isElectron";
import getLocalSetting from "../../../utils/getLocalSetting";
import globalData from "../../../utils/globalData";
import logArchivePath from "../../../utils/logArchivePath";
import setLocalSetting from "../../../utils/setLocalSetting";
import showOpenLogDialog from "../../../utils/showOpenLogDialog";
import Button from "../../ui/Button";
import StatusPill from "../../ui/StatusPill";
import ReaderActivity from "./ReaderActivity";
import ReaderStatus from "./ReaderStatus";

function getLogExists(path: string) {
  // eslint-disable-next-line global-require
  const fs = require("fs");
  return fs.existsSync(path);
}

export default function LogsSettingsPanel(): JSX.Element {
  const dispatch = useDispatch();
  const lastLogUpdate = globalData.lastLogCheck;
  const [path, setPath] = useState(getLocalSetting("logPath"));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  // Arena log controls
  const arenaLogCallback = useCallback((value: string): void => {
    if (value === getLocalSetting("logPath")) return;
    setLocalSetting("logPath", value);
    setPath(value);
  }, []);

  const openPathDialog = useCallback(() => {
    showOpenLogDialog(getLocalSetting("logPath")).then((value: any): void => {
      // OpenDialogReturnValue
      const paths = value.filePaths;
      if (paths && paths.length && paths[0]) {
        arenaLogCallback(paths[0]);
      }
    });
  }, [arenaLogCallback]);

  const isReading = now - lastLogUpdate < 1000;

  const logFileExists = isElectron() ? getLogExists(path) : false;
  const archiveDirectory = logArchivePath();

  return (
    <>
      <div className="panel-card">
        <div className="panel-card-head">
          <div className="panel-card-title">Arena log</div>
          <StatusPill
            state={isReading ? "ok" : "warn"}
            label={isReading ? "Reading" : "Idle"}
            title={
              isReading
                ? "The log is being watched for new entries"
                : "Nothing is being read — start MTGA, or resume reading below"
            }
          />
        </div>

        <div className="panel-row">
          <div className="panel-row-label">Log file</div>
          <div className="panel-row-value">
            <div
              className="open-button"
              onClick={openPathDialog}
              title="Choose a different Player.log"
            />
            <div className="form-input-container">
              {/* Long paths are cut off by the field, so the whole one is on
                  hover rather than nowhere. */}
              <input autoComplete="off" readOnly value={path} title={path} />
            </div>
          </div>
        </div>

        <div className="panel-card-foot">
          <StatusPill
            state={logFileExists ? "ok" : "err"}
            label={logFileExists ? "File found" : "File missing"}
            title={
              logFileExists
                ? path
                : `No file at ${path} — pick the Player.log with the folder button`
            }
          />
          <Button
            onClick={() => {
              postChannelMessage({
                type: isReading ? "STOP_LOG_READING" : "START_LOG_READING",
              });
              reduxAction(dispatch, {
                type: "SET_READING_LOG",
                arg: true,
              });
            }}
            title={
              isReading
                ? "Stop watching the Arena log for new entries"
                : "Pick the log back up from where it is now — this does not replay what has already been read"
            }
            text={isReading ? "Stop reading log" : "Resume reading log"}
          />
        </div>
      </div>

      {archiveDirectory && (
        <div className="panel-card">
          <div className="panel-card-head">
            <div className="panel-card-title">Log backups</div>
          </div>
          <p>
            Arena logs are copied automatically while the tracker is open,
            including while reading is paused. Previous sessions are kept so
            matches can be recovered later. Backups stay on this computer and
            are kept until you delete them.
          </p>
          <div className="panel-row">
            <div className="panel-row-label">Backup folder</div>
            <div className="panel-row-value" title={archiveDirectory}>
              {archiveDirectory}
            </div>
          </div>
          <div className="panel-card-foot">
            <Button
              text="Open backups folder"
              onClick={async () => {
                // Also works before the first log exists.
                // eslint-disable-next-line global-require
                await require("fs").promises.mkdir(archiveDirectory, {
                  recursive: true,
                });
                const error = await electron?.shell.openPath(archiveDirectory);
                if (error) console.error("[log archive] open folder:", error);
              }}
            />
          </div>
        </div>
      )}

      <ReaderStatus />
      <ReaderActivity />
    </>
  );
}
