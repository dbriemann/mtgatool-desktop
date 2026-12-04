import fs from "fs";
import os from "os";
import path from "path";

import { ArenaLogArchive, startLogArchive } from "../arenaLogArchive";

let root: string;
let source: string;
let directory: string;

function copies(): Buffer[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".log"))
    .map((name) => fs.readFileSync(path.join(directory, name)));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mtgatool-log-archive-"));
  source = path.join(root, "Player.log");
  directory = path.join(root, "backups");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  fs.rmdirSync(root, { recursive: true });
});

it("backs up both available logs byte for byte without changing the originals", async () => {
  const current = Buffer.from('new session — Æther\r\n{"cards":[]}\r\n');
  const previous = Buffer.from([0, 1, 2, 255, 13, 10]);
  fs.writeFileSync(source, current);
  fs.writeFileSync(path.join(root, "Player-prev.log"), previous);
  await new ArenaLogArchive(directory).sync(source);
  expect(copies()).toEqual(expect.arrayContaining([current, previous]));
  expect(fs.readFileSync(source)).toEqual(current);
  expect(fs.readFileSync(path.join(root, "Player-prev.log"))).toEqual(previous);
});

it("resumes the same copy across app restarts without duplicating bytes", async () => {
  fs.writeFileSync(source, "game one\n");
  await new ArenaLogArchive(directory).sync(source);
  fs.appendFileSync(source, "game two\n");
  const restarted = new ArenaLogArchive(directory);
  await restarted.sync(source);
  await restarted.sync(source);
  expect(copies()).toEqual([Buffer.from("game one\ngame two\n")]);
});

it("preserves every session when Arena rotates and overwrites Player-prev.log", async () => {
  const archive = new ArenaLogArchive(directory);
  fs.writeFileSync(source, "first session\n");
  await archive.sync(source);
  fs.appendFileSync(source, "final result\n");
  fs.renameSync(source, path.join(root, "Player-prev.log"));
  fs.writeFileSync(source, "second session\n");
  await archive.sync(source);
  fs.renameSync(source, path.join(root, "Player-prev.log"));
  fs.writeFileSync(source, "third session\n");
  await archive.sync(source);
  expect(copies()).toEqual(
    expect.arrayContaining([
      Buffer.from("first session\nfinal result\n"),
      Buffer.from("second session\n"),
      Buffer.from("third session\n"),
    ])
  );
});

it.each(["short", "a replacement longer than the old session"])(
  "starts a separate copy when the same file is truncated and regrows: %s",
  async (replacement) => {
    fs.writeFileSync(source, "original session\n");
    const archive = new ArenaLogArchive(directory);
    await archive.sync(source);
    fs.writeFileSync(source, replacement);
    await archive.sync(source);
    expect(copies()).toHaveLength(2);
    expect(copies()).toEqual(
      expect.arrayContaining([
        Buffer.from("original session\n"),
        Buffer.from(replacement),
      ])
    );
  }
);

it("detects a rewritten tail even when the new session has the same header", async () => {
  const header = "h".repeat(400);
  fs.writeFileSync(source, header + "old game".repeat(100));
  const archive = new ArenaLogArchive(directory);
  await archive.sync(source);
  fs.writeFileSync(source, header + "new game".repeat(200));
  await archive.sync(source);
  expect(copies()).toHaveLength(2);
  expect(copies()).toContainEqual(Buffer.from(header + "old game".repeat(100)));
  expect(copies()).toContainEqual(Buffer.from(header + "new game".repeat(200)));
});

it("copies large logs in full and then appends split UTF-8 bytes exactly", async () => {
  const first = Buffer.alloc(2 * 1024 * 1024 + 19, 65);
  const unicode = Buffer.from("Æther");
  fs.writeFileSync(source, Buffer.concat([first, unicode.slice(0, 1)]));
  const archive = new ArenaLogArchive(directory);
  await archive.sync(source);
  fs.appendFileSync(source, unicode.slice(1));
  await archive.sync(source);
  expect(copies()).toEqual([Buffer.concat([first, unicode])]);
});

it("captures the previous session even when Player.log is temporarily missing", async () => {
  fs.writeFileSync(path.join(root, "Player-prev.log"), "previous");
  const archive = new ArenaLogArchive(directory);
  await archive.sync(source);
  fs.writeFileSync(source, "current");
  await archive.sync(source);
  expect(copies()).toEqual(
    expect.arrayContaining([Buffer.from("previous"), Buffer.from("current")])
  );
});

it.each(["broken json", "null", "[]"])(
  "keeps existing archives if the index is corrupt: %s",
  async (index) => {
    fs.writeFileSync(source, "recoverable data");
    await new ArenaLogArchive(directory).sync(source);
    fs.writeFileSync(path.join(directory, "index.json"), index);
    await new ArenaLogArchive(directory).sync(source);
    expect(copies()).toEqual([
      Buffer.from("recoverable data"),
      Buffer.from("recoverable data"),
    ]);
  }
);

it("resumes an interrupted copy from the bytes that actually reached the archive", async () => {
  fs.writeFileSync(source, "first game\nsecond game\n");
  await new ArenaLogArchive(directory).sync(source);
  const name = fs.readdirSync(directory).find((file) => file.endsWith(".log"));
  if (!name) throw new Error("Archive was not created");
  fs.truncateSync(path.join(directory, name), 7);
  await new ArenaLogArchive(directory).sync(source);
  expect(copies()).toEqual([Buffer.from("first game\nsecond game\n")]);
});

it("detects a same-size rewrite whose first and last bytes are unchanged", async () => {
  const edge = "h".repeat(300);
  fs.writeFileSync(source, `${edge}old middle${edge}`);
  const archive = new ArenaLogArchive(directory);
  await archive.sync(source);
  const before = fs.statSync(source);
  fs.writeFileSync(source, `${edge}new middle${edge}`);
  fs.utimesSync(source, before.atime, new Date(before.mtimeMs + 2000));
  await archive.sync(source);
  expect(copies()).toEqual(
    expect.arrayContaining([
      Buffer.from(`${edge}old middle${edge}`),
      Buffer.from(`${edge}new middle${edge}`),
    ])
  );
});

it("serializes backups, follows path changes and stops scheduling on shutdown", async () => {
  jest.useFakeTimers();
  let finish: () => void = () => undefined;
  let selected = "first.log";
  const sync = jest
    .spyOn(ArenaLogArchive.prototype, "sync")
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValue(undefined);
  const stop = startLogArchive(() => selected, directory);
  jest.advanceTimersByTime(5000);
  expect(sync).toHaveBeenCalledTimes(1);
  finish();
  await Promise.resolve();
  selected = "second.log";
  jest.advanceTimersByTime(1000);
  await Promise.resolve();
  expect(sync).toHaveBeenLastCalledWith("second.log");
  stop();
  jest.advanceTimersByTime(5000);
  expect(sync).toHaveBeenCalledTimes(2);
});

it("retries backup failures without throwing or flooding the error callback", async () => {
  jest.useFakeTimers();
  const onError = jest.fn();
  const sync = jest
    .spyOn(ArenaLogArchive.prototype, "sync")
    .mockRejectedValue(new Error("Disk full"));
  const stop = startLogArchive(() => source, directory, onError);
  await new Promise(jest.requireActual("timers").setImmediate);
  jest.advanceTimersByTime(1000);
  await new Promise(jest.requireActual("timers").setImmediate);
  expect(sync).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledTimes(1);
  stop();
});
