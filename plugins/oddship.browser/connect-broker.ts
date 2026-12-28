// Standalone DynamicUser service. No listener or host credentials.
import { readFileSync } from "node:fs";
import { decoder } from "./pipe.ts";
import { localAddresses, resolvePublic } from "./public-https.ts";

const status = readFileSync("/proc/self/status", "utf8");
if (
	!process.getuid?.() ||
	!process.geteuid?.() ||
	!/^NoNewPrivs:\s+1$/m.test(status) ||
	!["CapEff", "CapPrm", "CapBnd", "CapAmb"].every((k) => new RegExp(`^${k}:\\s+0+$`, "m").test(status))
)
	process.exit(71);

import { Socket } from "node:net";
import { bridge, destination, type Packet, sendTunnel } from "./tunnel.ts";

const streams = new Map<number, ReturnType<typeof bridge>>();
let last = 0;
async function open({ id, value }: Packet) {
	if (id <= last || streams.size >= 48 || id > 3000) return sendTunnel({ id, tunnel: "close" });
	last = id;
	const socket = new Socket();
	const lifetime = new AbortController();
	const stream = bridge(id, socket, () => {
		lifetime.abort();
		streams.delete(id);
	});
	streams.set(id, stream);
	try {
		const { address } = await resolvePublic(
			destination(value!),
			AbortSignal.any([lifetime.signal, AbortSignal.timeout(6000)]),
			localAddresses,
		);
		if (socket.destroyed) return;
		socket.setTimeout(8000);
		socket.connect({ host: address, port: 443, family: 4 }, () => {
			socket.setTimeout(45000);
			sendTunnel({ id, tunnel: "ready" });
			stream.pump();
		});
	} catch {
		socket.destroy();
	}
}
process.stdout.on("error", () => process.exit(77));
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(77))
	.on(
		"data",
		decoder<Packet>((p) => {
			if (p.tunnel === "open") void open(p);
			else streams.get(p.id)?.receive(p);
		}),
	);
