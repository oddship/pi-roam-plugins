import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { promisify } from "node:util";

// Trusted, administrator-installed programs only. No arguments or inherited credentials.
export async function fingerprint(folder: string, name: string, signal: AbortSignal) {
  if (!/^[a-z][a-z0-9_-]{0,47}$/.test(name)) throw Error("Invalid probe name");
  try {
    const { stdout } = await promisify(execFile)(join(folder, "probes", name), [], {
      cwd: folder,
      signal,
      timeout: 60000,
      killSignal: "SIGKILL",
      maxBuffer: 65536,
      env: { PATH: "/usr/bin:/bin" },
      encoding: "buffer",
    });
    if (!stdout.length) throw Error("Empty fingerprint");
    return createHash("sha256").update(stdout).digest("hex");
  } catch (e) {
    if ((e as { code?: unknown }).code === 3) return "";
    if ((e as { killed?: boolean }).killed) throw new Error("Probe timeout");
    throw Error("Probe failed");
  }
}
