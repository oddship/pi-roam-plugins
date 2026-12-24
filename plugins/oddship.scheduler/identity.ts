import { lstatSync } from "node:fs";
import { join } from "node:path";
import { scheduler } from "./plugin.ts";

// A new plugin ID creates a new permission kind. Never silently start a
// second scheduler or infer consent from a different kind's grants.
export function schedulerFolder(dataDir: string) {
  if (lstatSync(join(dataDir, "clockwork.scheduler"), { throwIfNoEntry: false }))
    throw Error("Clockwork data detected. Keep the original scheduler until permissions are migrated.");
  return join(dataDir, scheduler.name);
}
