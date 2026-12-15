import { promises as fs } from "fs";
import os from "os";
import path from "path";

import ArenaLogWatcher from "../arena-log-watcher";

it("starts from the beginning of a replacement log even when it is larger", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "mtga-log-watcher-")
  );
  const log = path.join(directory, "Player.log");
  const next = path.join(directory, "replacement.log");
  const original = "[UnityCrossThreadLogger]<== BeforeStartup {}\n";
  const replacement =
    '[UnityCrossThreadLogger]<== AfterRotation {"data":"replacement"}\n';
  const trailing = "[UnityCrossThreadLogger]<== Marker {}\n";
  await fs.writeFile(log, original);
  await fs.writeFile(next, replacement + trailing);

  const entries: string[] = [];
  let stop: () => void = () => undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      let firstPass = true;
      stop = ArenaLogWatcher.start({
        path: log,
        chunkSize: 64,
        skipInitialBackfill: true,
        onLogEntry: (entry) => entries.push(entry.label),
        onError: reject,
        onFinish: () => {
          if (firstPass) {
            firstPass = false;
            fs.rename(next, log).catch(reject);
          } else {
            resolve();
          }
        },
      });
    });
    expect(entries).toEqual(["AfterRotation", "Marker"]);
  } finally {
    stop();
    const files = await fs.readdir(directory);
    await Promise.all(
      files.map((file) => fs.unlink(path.join(directory, file)))
    );
    await fs.rmdir(directory);
  }
});
