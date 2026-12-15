/* eslint-disable no-console */
import { PathLike, promises as fs } from "fs";
import { StringDecoder } from "string_decoder";

import postChannelMessage from "../broadcastChannel/postChannelMessage";
import { reportLogRead } from "../reader/readerTelemetry";
import ArenaLogDecoder from "./arena-log-decoder/arena-log-decoder";

interface StartProps {
  path: PathLike;
  chunkSize: number;
  onLogEntry: (entry: any) => void;
  onError: (err: any) => void;
  onFinish: () => void;
  // Forward-only mode: on the very first pass, seek to the current end of the
  // log without replaying its history (matches already live in the DB / cloud).
  // Live entries appended afterwards are still processed normally.
  skipInitialBackfill?: boolean;
  // Where the first pass starts instead of the end, when the caller has worked
  // out that something is worth replaying — a match already underway. Only
  // consulted alongside skipInitialBackfill; the caller decides the policy,
  // this just seeks where it is told.
  initialPosition?: number;
}

function start({
  path,
  chunkSize,
  onLogEntry,
  onError,
  onFinish,
  skipInitialBackfill = false,
  initialPosition,
}: StartProps): () => void {
  let position = 0;
  let identity: string | undefined;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let stringDecoder = new StringDecoder();
  let logDecoder = ArenaLogDecoder();

  function decodeChunk(buffer: Buffer, size: number): number {
    let count = 0;
    logDecoder.append(stringDecoder.write(buffer), (entry: any) => {
      if (stopped) return;
      count += 1;
      try {
        onLogEntry({ ...entry, size });
      } catch (e) {
        console.error(`[log] handler failed for "${entry?.label}":`, e);
      }
    });
    return count;
  }

  async function read(file: fs.FileHandle): Promise<void> {
    const { dev, ino, birthtimeMs, size } = await file.stat();
    if (stopped) return;

    const currentIdentity = `${dev}:${ino}:${birthtimeMs}`;
    const starting = identity === undefined;
    if (starting && skipInitialBackfill) {
      position =
        initialPosition !== undefined && initialPosition >= 0
          ? Math.min(initialPosition, size)
          : size;
    } else if (currentIdentity !== identity || size < position) {
      position = 0;
      stringDecoder = new StringDecoder();
      logDecoder = ArenaLogDecoder();
    }

    const changed = currentIdentity !== identity;
    identity = currentIdentity;
    if (!starting && !changed && position === size) return;

    while (!stopped && position < size) {
      const readStarted = Date.now();
      const buffer = Buffer.alloc(Math.min(size - position, chunkSize));

      // eslint-disable-next-line no-await-in-loop
      const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
      if (stopped || bytesRead === 0) break;

      const entriesThisChunk = decodeChunk(buffer.subarray(0, bytesRead), size);
      // eslint-disable-next-line require-atomic-updates
      position += bytesRead;
      reportLogRead(Date.now() - readStarted, bytesRead, entriesThisChunk);
    }
    if (!stopped) onFinish();
  }

  async function poll(): Promise<void> {
    postChannelMessage({ type: "LOG_CHECK" });
    try {
      // Use the same handle for identity checks and reads so rotation between
      // stat and read can't apply an old offset to the new file.
      const file = await fs.open(path, "r");
      try {
        if (!stopped) await read(file);
      } finally {
        await file.close();
      }
    } catch (error) {
      if (!stopped && (error as NodeJS.ErrnoException).code !== "ENOENT") {
        onError(error);
      }
    } finally {
      if (!stopped) timer = setTimeout(poll, 250);
    }
  }

  poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export default { start };
