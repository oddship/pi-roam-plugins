import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import * as roamServer from "@earendil-works/pi-roam/v1/server";
import { admitOwner, callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { browserScope, handoffOwner } from "./access.ts";
import { BROWSER_SWITCHES, Browser, BrowserToolsKind, Display } from "./contract.ts";
import { Handoffs } from "./handoff.ts";
import { messages } from "./messages.ts";
import { mobile } from "./mobile.ts";
import { browserPlugin } from "./plugin.ts";
import { preferences } from "./preferences.ts";
import { privateOrigin } from "./private-policy.ts";
import type { Reply } from "./protocol.ts";
import { SandboxPool } from "./sandbox.ts";
import { OwnerDisplay } from "./x11.ts";
import { operatorDisplay } from "./x11-operator.ts";
import { inheritedDisplay } from "./x11-pipes.ts";

/** A workspace change as Pi Roam's `WorkspaceChanges` tells it. */
type WorkspaceChange = {
	readonly change: "archived" | "restored" | "removed";
	readonly top: WorkspaceId;
	readonly workspaces: readonly { readonly workspace: WorkspaceId; readonly kind: string }[];
};
/**
 * Pi Roam's registry of workspace change handlers (Pi Roam after 1.12.0), where the running Pi has it: under a release
 * without it, units expire on their own deadline. Read by name, so that the plugin builds against that release too.
 */
const WorkspaceChanges = (roamServer as unknown as Record<string, unknown>).WorkspaceChanges;

const switches = browserPlugin.thingValue(BrowserToolsKind, "switches", switchesValue(BROWSER_SWITCHES));
const present = allow({});
const absent = deny("Browser: access denied", messages.message("denied"));

function unavailable() {
	const reason = "Owner test unavailable or expired.";
	return invalid("args", reason, { message: messages.message("error", reason) });
}

/** `reply` as the contract carries it: the frame's bytes beside the JSON. */
function answer(reply: Reply) {
	const frame = reply.state?.frame;
	if (!frame) return { reply: JSON.stringify(reply) };
	return { reply: JSON.stringify({ ...reply, state: { ...reply.state, frame: undefined } }), frame };
}

export default defineFacet((host) => {
	serveToolSwitches(host, BrowserToolsKind, BROWSER_SWITCHES, switches);
	const pipes = inheritedDisplay();
	const references = host.references(Display);
	let claimed: { session: string; close: () => void } | undefined;
	host.serve(
		Display,
		({ session, conversation }, principal, _admitted, self) => {
			const things = self.get(Things, {});
			const disconnected = new AbortController();
			let incarnation: string | undefined;
			let viewer: OwnerDisplay | undefined;
			let candidate: ReturnType<typeof mobile> | undefined;
			let attaching = false;
			const close = () => {
				disconnected.abort();
				if (candidate) {
					candidate.stop();
					candidate = undefined;
					if (claimed?.close === close) claimed = undefined;
				}
			};
			const present = (rows: typeof references.value) =>
				rows.some(
					(row) =>
						row.params.session === session &&
						row.params.conversation === conversation &&
						row.incarnation === incarnation &&
						row.principal?.kind === "person" &&
						principal.kind === "person" &&
						principal.person === row.principal.person,
				);
			// Chord reports a link drop or loss of admission as a departure.
			self.on(references, ({ value }) => {
				if (incarnation && !present(value)) close();
			});
			self.open(
				async () => disconnected,
				async () => close(),
			);
			return {
				startMobile: async (_, ctx) => {
					try {
						const owner = await handoffOwner(ctx);
						const scope = await browserScope(things, session, conversation, ctx);
						if (
							pipes ||
							scope.machine ||
							scope.agent ||
							claimed ||
							viewer ||
							disconnected.signal.aborted ||
							principal.kind !== "person" ||
							principal.person !== owner
						)
							throw unavailable();
						incarnation = ctx.incarnation;
						if (!present(references.value)) throw unavailable();
						candidate = mobile(JSON.stringify([owner, session, conversation]), close);
						claimed = { session, close };
						return { id: candidate.id };
					} catch {
						throw unavailable();
					}
				},
				pollMobile: async ({ id }, ctx) => {
					if (!candidate || candidate.id !== id || incarnation !== ctx.incarnation || attaching || viewer)
						throw unavailable();
					try {
						const owner = await handoffOwner(ctx);
						const scope = await browserScope(things, session, conversation, ctx);
						if (
							scope.machine ||
							scope.agent ||
							!present(references.value) ||
							disconnected.signal.aborted ||
							principal.kind !== "person" ||
							principal.person !== owner
						)
							throw unavailable();
						if (attaching || viewer) throw unavailable();
						const status = candidate.poll();
						if (status.phase !== "ready") return status;
						attaching = true;
						candidate.attach();
						viewer = new OwnerDisplay(
							{ things, session, conversation, owner, disconnected: disconnected.signal },
							candidate.transport,
							candidate.transport,
						);
						return { phase: "ready", viewer: await viewer.begin(ctx) };
					} catch {
						close();
						throw unavailable();
					}
				},
				cancelMobile: async ({ id }, ctx) => {
					if (!candidate || candidate.id !== id || incarnation !== ctx.incarnation || !present(references.value))
						throw unavailable();
					close();
					return {};
				},
				begin: async (_, ctx) => {
					if (viewer || claimed || principal.kind !== "person") throw unavailable();
					try {
						const owner = await handoffOwner(ctx);
						const scope = await browserScope(things, session, conversation, ctx);
						if (scope.machine || scope.agent || viewer || claimed || disconnected.signal.aborted)
							throw unavailable();
						incarnation = ctx.incarnation;
						if (!present(references.value)) throw unavailable();
						const transport = pipes ?? operatorDisplay(JSON.stringify([owner, session, conversation]));
						if (!transport) throw unavailable();
						claimed = { session, close };
						if (!pipes) {
							transport.output.once("close", () => {
								close();
								if (claimed?.close === close) claimed = undefined;
							});
						}
						viewer = new OwnerDisplay(
							{ things, session, conversation, owner, disconnected: disconnected.signal },
							transport.input,
							transport.output,
						);
						return { id: await viewer.begin(ctx) };
					} catch {
						throw unavailable();
					}
				},
				request: async ({ id, command }, ctx) => {
					if (!viewer || incarnation !== ctx.incarnation || !present(references.value)) throw unavailable();
					try {
						return answer(await viewer.request(ctx, id, command));
					} catch {
						throw unavailable();
					}
				},
			};
		},
		{
			admit: (params, principal, self) => {
				if (
					principal.kind !== "person" ||
					(pipes &&
						process.env.ODDSHIP_DISPLAY_SCOPE !==
							JSON.stringify([principal.person, params.session, params.conversation]))
				)
					return constant(absent);
				return admitOwner(params, principal, self);
			},
		},
	);
	const handoffs = new Handoffs();
	const browse = new Handoffs(undefined, "browse");
	const site = new Handoffs(undefined, "site");
	const example = new Handoffs(undefined, "example");
	const engine = new SandboxPool(undefined, undefined, undefined, preferences(), Date.now());
	contribute(host, browserPlugin.id("runtime"), (self) => {
		self.open(
			async () => engine,
			async (pool) => {
				claimed?.close();
				pipes?.close();
				handoffs.close();
				browse.close();
				site.close();
				example.close();
				pool.close();
			},
		);
		if (!WorkspaceChanges) return;
		(self.contribute as (registry: unknown, value: unknown) => void)(WorkspaceChanges, {
			owner: browserPlugin.name,
			changed: async ({ change, workspaces }: WorkspaceChange, _ctx: Ctx<PiRoamPrincipal>) => {
				// Forget only the affected session; a restore starts fresh.
				if (change === "restored") return;
				const sessions = workspaces
					.filter(({ kind }) => kind === SessionWorkspace.name)
					.map(({ workspace }) => workspace);
				for (const session of sessions) {
					if (claimed?.session === session) claimed.close();
					handoffs.forget(session);
					browse.forget(session);
					site.forget(session);
					example.forget(session);
					engine.forget(session);
				}
			},
		});
	});
	host.serve(
		Browser,
		({ session }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			async function verify(ctx: Ctx<PiRoamPrincipal>, conversation: ConversationKey, id?: string) {
				try {
					const owner = await handoffOwner(ctx);
					const scope = await browserScope(things, session, conversation, ctx);
					if (scope.machine) throw unavailable();
					return { scope, owner };
				} catch (error) {
					if (id && ctx.principal?.kind === "person") {
						browse.revoke(ctx.principal.person, session, id);
						site.revoke(ctx.principal.person, session, id);
						example.revoke(ctx.principal.person, session, id);
					}
					throw error;
				}
			}

			return {
				beginBrowse: async ({ conversation }, ctx) => {
					const { owner, scope } = await verify(ctx, conversation);
					const id = await browse.begin(owner, scope).catch(() => {
						throw unavailable();
					});
					await verify(ctx, conversation, id);
					return { id };
				},
				browse: async ({ conversation, id, command }, ctx) => {
					const { owner, scope } = await verify(ctx, conversation, id);
					const reply = await browse.run(owner, scope, id, command).catch(() => {
						throw unavailable();
					});
					if (command) await verify(ctx, conversation, id);
					return answer(reply);
				},
				beginSite: async ({ conversation, origin }, ctx) => {
					const { owner, scope } = await verify(ctx, conversation);
					if (origin !== privateOrigin) throw unavailable();
					const id = await site.begin(owner, scope).catch(() => {
						throw unavailable();
					});
					await verify(ctx, conversation, id);
					return { id };
				},
				beginExample: async ({ conversation }, ctx) => {
					const { owner, scope } = await verify(ctx, conversation);
					let id: string;
					try {
						id = await example.begin(owner, scope);
					} catch {
						throw unavailable();
					}
					await verify(ctx, conversation, id);
					return { id };
				},
				privateInput: async ({ site: origin, conversation, id, command }, ctx) => {
					const { owner, scope } = await verify(ctx, conversation, id);
					let result: Reply;
					try {
						if (origin !== undefined && origin !== privateOrigin) throw unavailable();
						result = await (origin ? site : example).run(owner, scope, id, command);
					} catch {
						throw unavailable();
					}
					if (command) await verify(ctx, conversation, id);
					return answer(result);
				},
				beginHandoff: async ({ conversation }, ctx) => {
					const scope = await browserScope(things, session, conversation, ctx);
					const owner = await handoffOwner(ctx);
					try {
						return { id: await handoffs.begin(owner, scope) };
					} catch {
						throw unavailable();
					}
				},
				handoff: async ({ conversation, id, command }, ctx) => {
					const scope = await browserScope(things, session, conversation, ctx);
					const owner = await handoffOwner(ctx);
					try {
						return answer(await handoffs.run(owner, scope, id, command));
					} catch {
						throw unavailable();
					}
				},
				run: async ({ conversation, command }, ctx) => {
					const scope = await browserScope(things, session, conversation, ctx);
					try {
						return answer(await engine.run(scope, command));
					} catch (error) {
						if (isChordError(error)) throw error;
						const reason = error instanceof Error ? error.message : "Browser action failed";
						throw invalid("args", reason, { message: messages.message("error", reason) });
					}
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				const answers = givesTo(self, session, callerOfPrincipal(principal));
				return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? present : absent));
			},
		},
	);
});
