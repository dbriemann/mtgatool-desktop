import { createHash, randomBytes } from "crypto";
import { promises as fs, Stats } from "fs";
import path from "path";

interface Checkpoint {
  archive: string;
  identity: string;
  mtimeMs: number;
}

const CHUNK_SIZE = 1024 * 1024;
const SAMPLE_SIZE = 256;

function identity(stat: Stats): string {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
}

async function sample(
  file: fs.FileHandle,
  position: number,
  length: number
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.slice(0, bytesRead);
}

/** Incremental, byte-for-byte copies, independent of the match parser. */
export class ArenaLogArchive {
  private checkpoints: Record<string, Checkpoint> | undefined;

  private directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  private async load(): Promise<Record<string, Checkpoint>> {
    if (!this.checkpoints) {
      await fs.mkdir(this.directory, { recursive: true });
      try {
        const stored = JSON.parse(
          await fs.readFile(path.join(this.directory, "index.json"), "utf8")
        );
        if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
          throw new Error("Invalid log archive index");
        }
        this.checkpoints = stored;
      } catch (error) {
        // A missing/corrupt index starts fresh copies; existing logs survive.
        this.checkpoints = {};
      }
    }
    return this.checkpoints as Record<string, Checkpoint>;
  }

  private async saveIndex(): Promise<void> {
    const index = path.join(this.directory, "index.json");
    await fs.writeFile(`${index}.tmp`, JSON.stringify(this.checkpoints));
    await fs.rename(`${index}.tmp`, index);
  }

  private async copy(source: string): Promise<void> {
    let input: fs.FileHandle;
    try {
      input = await fs.open(source, "r");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }

    let output: fs.FileHandle | undefined;
    try {
      const stat = await input.stat();
      if (!stat.isFile() || !stat.size) return;
      const checkpoints = await this.load();
      const key = path.resolve(source);
      let checkpoint = checkpoints[key];
      let position = 0;

      if (
        checkpoint &&
        typeof checkpoint.archive === "string" &&
        checkpoint.identity === identity(stat)
      ) {
        try {
          output = await fs.open(
            path.join(this.directory, path.basename(checkpoint.archive)),
            "a+"
          );
          position = (await output.stat()).size;
          // Validate both ends of the captured prefix. Arena can truncate and
          // regrow Player.log beyond our last offset between polls.
          const length = Math.min(SAMPLE_SIZE, position);
          const head = await sample(input, 0, length);
          const savedHead = await sample(output, 0, length);
          const tail = await sample(
            input,
            Math.max(0, position - length),
            length
          );
          const savedTail = await sample(
            output,
            Math.max(0, position - length),
            length
          );
          const rewritten =
            stat.size < position ||
            !head.equals(savedHead) ||
            !tail.equals(savedTail) ||
            (stat.size === position && stat.mtimeMs !== checkpoint.mtimeMs);
          if (rewritten) {
            await output.close();
            output = undefined;
          }
        } catch (error) {
          await output?.close();
          output = undefined;
          throw error;
        }
      }

      if (!output) {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const sourceId = createHash("sha256")
          .update(key)
          .digest("hex")
          .slice(0, 12);
        const archive = `${
          path.parse(source).name
        }-${stamp}-${sourceId}-${randomBytes(4).toString("hex")}.log`;
        output = await fs.open(path.join(this.directory, archive), "ax+");
        checkpoint = {
          archive,
          identity: identity(stat),
          mtimeMs: stat.mtimeMs,
        };
        checkpoints[key] = checkpoint;
        position = 0;
        // Publish the archive name before copying. After a crash we resume at
        // the archive's actual byte length, never an optimistic saved offset.
        await this.saveIndex();
      }

      const buffer = Buffer.alloc(Math.min(CHUNK_SIZE, stat.size - position));
      while (position < stat.size) {
        // Read a bounded snapshot; data appended meanwhile is copied next poll.
        // eslint-disable-next-line no-await-in-loop
        const { bytesRead } = await input.read(
          buffer,
          0,
          Math.min(buffer.length, stat.size - position),
          position
        );
        if (!bytesRead) break;
        let written = 0;
        while (written < bytesRead) {
          // Writes can be short, especially when storage is running out.
          // eslint-disable-next-line no-await-in-loop
          const result = await output.write(
            buffer,
            written,
            bytesRead - written
          );
          if (!result.bytesWritten)
            throw new Error("Log archive write made no progress");
          written += result.bytesWritten;
        }
        position += bytesRead;
      }
      if (checkpoint.mtimeMs !== stat.mtimeMs) {
        checkpoint.mtimeMs = stat.mtimeMs;
        await this.saveIndex();
      }
    } finally {
      await output?.close();
      await input.close();
    }
  }

  async sync(logPath: string): Promise<void> {
    if (!logPath) return;
    // Capture Arena's previous session too, including when the app was closed
    // during the rotation. Never write into Arena's directory.
    let previousError: unknown;
    if (path.basename(logPath).toLowerCase() === "player.log") {
      try {
        await this.copy(path.join(path.dirname(logPath), "Player-prev.log"));
      } catch (error) {
        previousError = error;
      }
    }
    await this.copy(logPath);
    if (previousError) throw previousError;
  }
}

/** Serialized polling: archive errors never stop the live log reader. */
export function startLogArchive(
  getLogPath: () => string,
  directory: string,
  onError: (error: unknown) => void = console.error
): () => void {
  const archive = new ArenaLogArchive(directory);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let lastError = "";
  const poll = async (): Promise<void> => {
    try {
      await archive.sync(getLogPath());
      lastError = "";
    } catch (error) {
      const message = String(error);
      if (message !== lastError) onError(error);
      lastError = message;
    }
    if (!stopped) timer = setTimeout(poll, 1000);
  };
  poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
