import { createServer } from "node:http";
import { Socket } from "node:net";
import { bridge, destination, type Packet, sendTunnel } from "./tunnel.ts";
// Accessible only from inside the worker's private loopback namespace.
export async function connectProxy() {
	const streams = new Map<number, (p: Packet) => void>();
	let next = 0;
	const server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000 }, (req) => req.destroy());
	server.maxConnections = 64;
	server.on("connection", (s) => s.setTimeout(10000, () => s.destroy()));
	server.on("connect", (req, socket, head) => {
		if (!(socket instanceof Socket) || head.length || streams.size >= 48) return socket.destroy();
		try {
			destination(req.url!);
		} catch {
			return socket.destroy();
		}
		socket.pause();
		const id = ++next;
		const stream = bridge(id, socket, () => streams.delete(id));
		let ready = false;
		streams.set(id, (p) => {
			if (!ready && p.tunnel === "ready") {
				ready = true;
				socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
				stream.pump();
			} else stream.receive(p);
		});
		sendTunnel({ id, tunnel: "open", value: req.url });
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
	const addr = server.address();
	if (!addr || typeof addr === "string") throw new Error();
	return { port: addr.port, receive: (p: Packet) => streams.get(p.id)?.(p) };
}
