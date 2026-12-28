import type { Answer, Query } from "./private-policy.ts";
import type { Command, Reply } from "./protocol.ts";
import type { Packet } from "./tunnel.ts";

// Neither the project folder nor a session id crosses this boundary. The Pi
// facet authenticates every request. Only that facet can write to worker stdin.
// Protocol compatibility check, not an authorization token.
export const rehearsalVersion = "offline-form-v1";
export type Request = { id: number; conversation: string; agent: boolean; command: Command; picture?: string };
export type Response = { id: number; reply?: Reply; frame?: string; error?: string };
export const limit = 8 * 1024 * 1024;
export const concurrency = 16;
export function allowed(command: Command, agent: boolean) {
	if (["install", "profile", "upload", "download"].includes(command.action))
		throw new Error("Unavailable in an isolated browser");
	if (agent && ["web", "pause", "resume", "fit", "state"].includes(command.action))
		throw new Error("This action is reserved for people");
}
export function encode(value: Packet | Query | Answer | Request | Response | WebQuery | WebAnswer) {
	const body = Buffer.from(JSON.stringify(value));
	if (body.length > limit) throw new Error("Browser packet too large");
	const header = Buffer.alloc(4);
	header.writeUInt32BE(body.length);
	return Buffer.concat([header, body]);
}
// Do not use v8.deserialize on input from a less privileged process.
export function decoder<T extends { id: number }>(receive: (packet: T) => void) {
	const header = Buffer.alloc(4);
	let body: Buffer | undefined;
	let offset = 0;
	return (chunk: Buffer) => {
		let at = 0;
		while (at < chunk.length) {
			const part = body ?? header;
			const n = chunk.copy(part, offset, at);
			offset += n;
			at += n;
			if (offset < part.length) continue;
			offset = 0;
			if (!body) {
				const length = header.readUInt32BE();
				if (!length || length > limit) throw new Error("Invalid browser packet size");
				body = Buffer.alloc(length);
				continue;
			}
			const packet = JSON.parse(body.toString("utf8")) as T;
			body = undefined;
			if (!Number.isSafeInteger(packet?.id) || packet.id < 1) throw new Error("Invalid browser packet id");
			receive(packet);
		}
	};
}

export type WebResource = { status: number; headers: Record<string, string>; body: string };
export type WebQuery = { id: number; fetchUrl: string };
export type WebAnswer = { id: number; resource: WebResource | null };
