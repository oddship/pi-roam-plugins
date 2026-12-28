import { createHash } from "node:crypto";
import { lstatSync, rmSync, writeFileSync } from "node:fs";
import type { Preferences } from "./sandbox.ts";
// Session ids come from the server. Keep opt-outs across worker expiry and plugin reloads.
export function preferences(root = "/var/lib/oddship-browser"): Preferences {
	function marker(key: string) {
		const dir = lstatSync(root);
		if (!dir.isDirectory() || dir.uid !== 0 || dir.mode & 0o077)
			throw new Error("Untrusted browser settings directory");
		return `${root}/${createHash("sha256").update(key).digest("hex")}.offline`;
	}
	return {
		offline: (key) => !!lstatSync(marker(key), { throwIfNoEntry: false }),
		setOffline(key, value) {
			const path = marker(key);
			if (!value) rmSync(path, { force: true });
			else if (!lstatSync(path, { throwIfNoEntry: false })) writeFileSync(path, "", { flag: "wx", mode: 0o600 });
		},
	};
}
