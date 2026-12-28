import { randomUUID } from "node:crypto";
import { browseInput, browserUrl, browseVersion } from "./browse-policy.ts";
import { exampleVersion } from "./example-policy.ts";
import { copies } from "./keys.ts";
import { rehearsalVersion } from "./pipe.ts";
import { privateVersion, siteInput } from "./private-policy.ts";
import type { Access, Command, Reply } from "./protocol.ts";
import { SandboxPool, startBrowse, startExample, startRehearsal, startSite, type Transport } from "./sandbox.ts";

type Lease = { owner: string; scope: Access; expires: number; timer: NodeJS.Timeout };

// A fresh worker, never a private flag on a shared tab. Only the server knows
// the mapping; no discovery, reattachment by session id, or promotion to shared.
export class Handoffs {
	private pool: SandboxPool;
	private leases = new Map<string, Lease>();
	private mode: false | "site" | "example" | "browse";
	constructor(launch?: () => Transport, mode: false | "site" | "example" | "browse" = false) {
		this.mode = mode;
		this.pool = new SandboxPool(
			launch ??
				(mode === "browse" ? startBrowse : mode === "example" ? startExample : mode ? startSite : startRehearsal),
			() => false,
			undefined,
			undefined,
			0,
			mode === "browse",
		);
	}
	async begin(owner: string, scope: Access) {
		if (scope.agent || scope.machine || this.leases.size >= 4) throw new Error("Unavailable");
		const lifetime = (this.mode === "browse" ? 20 : 5) * 60_000;
		const id = randomUUID();
		const lease = {
			owner,
			scope,
			expires: performance.now() + lifetime,
			timer: setTimeout(() => this.drop(id), lifetime).unref(),
		};
		this.leases.set(id, lease);
		await this.dispatch(
			id,
			lease,
			{ action: "navigate", url: this.mode === "browse" ? "about:blank" : "https://fixture.invalid/" },
			true,
		);
		return id;
	}
	async run(owner: string, scope: Access, id: string, command?: Command): Promise<Reply> {
		const lease = this.leases.get(id);
		if (
			!lease ||
			scope.agent ||
			scope.machine ||
			owner !== lease.owner ||
			scope.project !== lease.scope.project ||
			scope.conversation !== lease.scope.conversation
		)
			throw new Error("Unavailable");
		if (!command) {
			this.drop(id);
			return {};
		}
		if (
			(this.mode === "browse"
				? !browseInput(command)
				: this.mode === "example"
					? command.action !== "state"
					: this.mode && !siteInput(command)) ||
			(!this.mode && !["state", "mouse", "scroll", "key", "type"].includes(command.action)) ||
			(command.action === "key" && copies(command.key))
		)
			throw new Error("Unavailable");
		return this.dispatch(id, lease, command);
	}
	private async dispatch(id: string, lease: Lease, command: Command, starting = false): Promise<Reply> {
		try {
			if (performance.now() >= lease.expires) throw new Error();
			const { state, result } = await this.pool.run({ ...lease.scope, project: id }, command, !starting);
			if (this.leases.get(id) !== lease || performance.now() >= lease.expires) throw new Error();
			// Older workers silently ignore the rehearsal argument. Never issue a lease for one.
			if (
				starting &&
				result !==
					(this.mode === "browse"
						? browseVersion
						: this.mode === "example"
							? exampleVersion
							: this.mode
								? privateVersion
								: rehearsalVersion)
			)
				throw new Error();
			if (!starting && this.mode === "browse" && command.action === "navigate") return { result: result !== false };
			if (command.action !== "state") return {};
			if (!state || !state.active || state.error || state.web) throw new Error();
			const { active, viewport, revision, frame } = state;
			const address = this.mode === "browse" ? browserUrl(state.tabs[0]?.url ?? "") : "";
			return {
				state: {
					active,
					viewport,
					revision,
					frame,
					tabs: address ? [{ id: active, title: "", url: address }] : [],
					control: "idle",
					fitPane: true,
					web: false,
				},
			};
		} catch {
			this.drop(id);
			throw new Error("Unavailable");
		}
	}
	revoke(owner: string, project: string, id: string) {
		const lease = this.leases.get(id);
		if (lease?.owner === owner && lease.scope.project === project) this.drop(id);
	}
	private drop(id: string) {
		const lease = this.leases.get(id);
		if (!lease) return;
		clearTimeout(lease.timer);
		this.leases.delete(id);
		this.pool.forget(id);
	}
	forget(project: string) {
		for (const [id, lease] of this.leases) if (lease.scope.project === project) this.drop(id);
	}
	close() {
		for (const id of this.leases.keys()) this.drop(id);
		this.pool.close();
	}
}
