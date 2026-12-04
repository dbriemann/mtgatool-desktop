import path from "path";

import remote from "./electron/remoteWrapper";

export default function logArchivePath(): string | undefined {
  return remote
    ? path.join(remote.app.getPath("userData"), "arena-logs")
    : undefined;
}
