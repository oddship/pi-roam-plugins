import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { createConnection } from "node:net";

// No discovery or client-provided path. Only an independently provisioned
// root-owned one-shot socket at this exact authenticated scope may be used.
export function operatorDisplay(scope: string) {
	if (process.platform !== "linux" || process.getuid?.() !== 0) return;
	const dir = `/run/oddship-display-${createHash("sha256").update(scope).digest("hex")}`;
	const path = `${dir}/view`;
	const parent = lstatSync(dir);
	if (!parent.isDirectory() || parent.uid !== 0 || (parent.mode & 0o777) !== 0o700) return;
	const endpoint = lstatSync(path);
	if (!endpoint.isSocket() || endpoint.uid !== 0 || (endpoint.mode & 0o777) !== 0o600) return;
	const stream = createConnection(path);
	const close = () => stream.destroy();
	stream.on("error", close);
	return { input: stream, output: stream, close };
}
