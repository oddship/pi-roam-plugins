import { PassThrough } from "node:stream";
import { decoder, encode, limit, type Response } from "./pipe.ts";
import type { Answer, Query } from "./private-policy.ts";
import type { Transport } from "./sandbox.ts";
import type { Packet } from "./tunnel.ts";
// One worker, one broker, one lease. No private message handler on shared pipes.
export function pair(worker: Transport, broker: Transport, tunnels = false): Transport {
	const stdout = new PassThrough();
	let pending = 0,
		dead = false;
	function close() {
		if (dead) return;
		dead = true;
		for (const child of [worker, broker]) {
			child.stdin.destroy();
			child.stdout.destroy();
		}
		stdout.destroy();
	}
	function watch<T extends { id: number }>(child: Transport, receive: (q: T) => void) {
		const parse = decoder<T>(receive);
		child.onFailure(close);
		child.stdin.on("error", close).on("close", close);
		child.stdout
			.on("error", close)
			.on("end", close)
			.on("close", close)
			.on("data", (data: Buffer) => {
				if (!dead)
					try {
						parse(data);
					} catch {
						close();
					}
			});
	}
	watch<Response | Query | Packet>(worker, (q) => {
		if (dead || worker.stdin.destroyed) return;
		if ("tunnel" in q) {
			if (!tunnels || broker.stdin.writableLength > limit) return close();
			broker.stdin.write(encode({ id: q.id, tunnel: q.tunnel, value: q.value }));
			return;
		}
		if ("submission" in q) {
			if (tunnels) return close();
			if (pending) return close();
			pending = q.id;
			broker.stdin.write(encode({ id: q.id, submission: q.submission }));
			return;
		}
		if (stdout.writableLength > limit || "fetchUrl" in q) return close();
		stdout.write(encode(q));
	});
	watch<Answer | Packet>(broker, (q) => {
		if (tunnels) {
			if (
				dead ||
				worker.stdin.destroyed ||
				worker.stdin.writableLength > limit ||
				!("tunnel" in q) ||
				typeof q.tunnel !== "string"
			)
				return close();
			worker.stdin.write(encode({ id: q.id, tunnel: q.tunnel, value: q.value }));
			return;
		}
		if (dead || worker.stdin.destroyed || q.id !== pending || !("privateResult" in q)) return close();
		pending = 0;
		worker.stdin.write(encode({ id: q.id, privateResult: q.privateResult }));
	});
	return {
		stdin: worker.stdin,
		stdout,
		onFailure(fail) {
			stdout.once("close", fail);
		},
	};
}
