import { createHash } from "node:crypto";
import { preview } from "./push.ts";

export const DEFAULT_COOLDOWN = 0;
export const MAX_PER_MINUTE = 3;
const DEDUP_MS = 10 * 60_000;
type Stamp = { session: string; fingerprint: string; time: number };
// One reservation per event, before any async send, shared by all session workers on the server.
export class Gate {
	private recent: Stamp[] = [];
	reserve(session: string, line: string, muted: boolean, seconds: number, now = Date.now()) {
		if (muted) return false;
		const fingerprint = createHash("sha256").update(preview(line).toLowerCase()).digest("hex");
		this.recent = this.recent.filter((x) => now - x.time < 86400_000);
		let burst = 0;
		for (const x of this.recent) {
			const age = now - x.time;
			if (age < 60_000 && ++burst >= MAX_PER_MINUTE) return false;
			if (x.session === session && (age < seconds * 1000 || (x.fingerprint === fingerprint && age < DEDUP_MS)))
				return false;
		}
		this.recent.push({ session, fingerprint, time: now });
		return true;
	}
}
