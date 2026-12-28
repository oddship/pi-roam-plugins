import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { browserScope, handoffOwner } from "./access.ts";
import type { Command, Reply } from "./protocol.ts";
import { xInput } from "./x11-input.ts";

type Scope = Parameters<typeof browserScope>;
type Context = Scope[3];
const denied = () => new Error("Viewer unavailable");

// One reviewed operator binding per transport. No plugin launch,
// discovery by session, reattachment or path from a worker/tool into this class.
export class OwnerDisplay {
	private handle?: string;
	private closed = false;
	private revision = 0;
	private queued = 0;
	private tail = Promise.resolve();
	private idle = setTimeout(() => this.close(), 10000).unref();
	private expiry = setTimeout(() => this.close(), 300000).unref();
	private pending?: {
		frame: boolean;
		resolve: (bytes: Uint8Array<ArrayBuffer>) => void;
		reject: (reason: Error) => void;
		bytes: Buffer;
		used: number;
	};
	private binding: {
		things: Scope[0];
		session: Scope[1];
		conversation: Scope[2];
		owner: string;
		disconnected: AbortSignal;
	};
	private input: Writable;
	private output: Readable;
	constructor(binding: OwnerDisplay["binding"], input: Writable, output: Readable) {
		this.binding = { ...binding };
		this.input = input;
		this.output = output;
		for (const stream of [input, output]) {
			stream.on("error", this.close);
			stream.once("close", this.close);
		}
		output.once("end", this.close);
		output.on("data", (data: Buffer) => this.receive(data));
		binding.disconnected.addEventListener("abort", this.close, { once: true });
		if (binding.disconnected.aborted || input.destroyed || output.destroyed) this.close();
	}
	close = () => {
		if (this.closed) return;
		this.closed = true;
		this.binding.disconnected.removeEventListener("abort", this.close);
		clearTimeout(this.idle);
		clearTimeout(this.expiry);
		this.handle = undefined;
		this.pending?.reject(denied());
		this.pending = undefined;
		this.input.destroy();
		this.output.destroy();
	};
	private receive(data: Buffer) {
		const p = this.pending;
		if (!p || !Buffer.isBuffer(data) || data.length > p.bytes.length - p.used) return this.close();
		data.copy(p.bytes, p.used);
		p.used += data.length;
		if (p.used < 4) return;
		const n = p.bytes.readUInt32BE();
		if ((p.frame ? n < 4 || n > 700000 : n !== 0) || p.used > n + 4) return this.close();
		if (p.used !== n + 4) return;
		if (p.frame && (p.bytes.readUInt16BE(4) !== 0xffd8 || p.bytes.readUInt16BE(n + 2) !== 0xffd9))
			return this.close();
		this.pending = undefined;
		p.resolve(Uint8Array.from(p.bytes.subarray(4, n + 4)));
	}
	private async verify(ctx: Context) {
		const { things, session, conversation, owner } = this.binding;
		if (this.closed || ctx.principal?.kind !== "person" || ctx.principal.person !== owner) throw denied();
		try {
			if ((await handoffOwner(ctx)) !== owner) throw denied();
			const scope = await browserScope(things, session, conversation, ctx);
			if (scope.agent || scope.machine || this.closed) throw denied();
		} catch {
			this.close();
			throw denied();
		}
	}
	async begin(ctx: Context) {
		await this.verify(ctx);
		if (this.handle || this.closed) throw denied();
		const id = randomUUID();
		this.handle = id;
		// A real frame (discarded here) is required before issuing a lease.
		await this.request(ctx, id, { action: "state" });
		if (this.closed) throw denied();
		return id;
	}
	async request(ctx: Context, id: string, command?: Command): Promise<Reply> {
		if (
			!this.handle ||
			id !== this.handle ||
			ctx.principal?.kind !== "person" ||
			ctx.principal.person !== this.binding.owner
		)
			throw denied();
		if (!command) {
			this.close();
			return {};
		}
		const packet = xInput(command);
		if (!packet || this.queued >= 64) throw denied();
		this.queued++;
		const frame = command.action === "state";
		const work = this.tail
			.then(async (): Promise<Reply> => {
				await this.verify(ctx);
				if (this.closed) throw denied();
				const data = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
					this.pending = { frame, resolve, reject, bytes: Buffer.alloc(frame ? 700004 : 4), used: 0 };
					this.input.write(`${JSON.stringify(packet)}\n`);
				});
				await this.verify(ctx);
				if (this.closed) throw denied();
				this.idle.refresh();
				if (!frame) return {};
				return {
					state: {
						active: "display",
						tabs: [],
						control: "idle",
						fitPane: true,
						web: false,
						viewport: { width: 1480, height: 1100 },
						frame: data,
						revision: ++this.revision,
					},
				};
			})
			.catch(() => {
				this.close();
				throw denied();
			})
			.finally(() => {
				this.queued--;
			});
		this.tail = work.then(
			() => {},
			() => {},
		);
		return work;
	}
}
