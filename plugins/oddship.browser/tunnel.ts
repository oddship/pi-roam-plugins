import type { Socket } from "node:net";
import { encode, limit } from "./pipe.ts";

// Only the broker interprets authority. Never pass a URL, IP literal or port
// supplied by a worker to net.connect. Resolve and pin every new connection.
export function destination(authority: string) {
	if (typeof authority !== "string" || authority.length > 257 || !/^([a-z0-9.-]+):443$/.test(authority))
		throw new Error();
	const host = authority.slice(0, -4);
	const url = new URL(`https://${host}/`);
	if (url.hostname !== host || !host.includes(".") || /^[\d.]+$/.test(host)) throw new Error();
	return url.href;
}
export type Packet = { id: number; tunnel: "open" | "ready" | "data" | "ack" | "close"; value?: string };
export function sendTunnel(packet: Packet) {
	if (process.stdout.writableLength > limit) process.exit(76);
	process.stdout.write(encode(packet));
}
// One in-flight chunk per direction per socket. Backpressure reaches TCP
// rather than filling up the server pipe or starving input and frame RPCs.
export function bridge(id: number, socket: Socket, remove: () => void) {
	let pending = false;
	socket.setTimeout(45000, () => socket.destroy());
	socket
		.on("error", () => socket.destroy())
		.once("close", () => {
			remove();
			sendTunnel({ id, tunnel: "close" });
		});
	function pump() {
		socket.on("data", (chunk: Buffer) => {
			socket.pause();
			pending = true;
			sendTunnel({ id, tunnel: "data", value: chunk.toString("base64") });
		});
		socket.resume();
	}
	return {
		pump,
		receive({ tunnel, value }: Packet) {
			if (socket.destroyed) return;
			if (tunnel === "ack" && pending) {
				pending = false;
				socket.resume();
			} else if (
				tunnel === "data" &&
				typeof value === "string" &&
				value.length <= 512 * 1024 &&
				socket.writableLength < 512 * 1024
			) {
				socket.write(Buffer.from(value, "base64"), () => sendTunnel({ id, tunnel: "ack" }));
			} else socket.destroy();
		},
	};
}
