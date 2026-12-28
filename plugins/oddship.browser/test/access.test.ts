import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, person, ROOT_CONVERSATION, testServer } from "@earendil-works/pi-roam/v1/testing";
import { browserScope, handoffOwner } from "../access.ts";
import { Browser } from "../contract.ts";
import { localServer, pluginRoot } from "./plugin-root.ts";

it("lets in the session's own agent and whoever may message it, and checks that on each call", async (t) => {
	const server = await testServer({ ...localServer, plugins: [await pluginRoot(t)] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context);
	const by = { kind: "person", person: user.person } as const;
	const things = await server.host.get(Things, {}, context);
	t.after(() => things.release());
	const pi = await things.pi({}, context);
	const project = await makeWorkspace(
		things,
		Project,
		{
			workspace: pi,
			name: "Web",
			input: { folder: server.home },
			by,
		},
		context,
	);
	async function createSession(workspace: WorkspaceId, shared: boolean) {
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace,
				name: "Test",
				input: { shared },
				by,
			},
			context,
		);
		return sessionOf(made.workspace);
	}
	const session = await createSession(project.workspace, true);
	const worker = { kind: "worker", session } as const;
	const scope = (principal: PiRoamPrincipal, at: SessionId = session, conversation = ROOT_CONVERSATION) =>
		server.host.root((ctx) => browserScope(things, at, conversation, ctx), context, { principal });
	// Each session has its own browser (profile and Chrome).
	const expected = {
		project: session,
		conversation: ROOT_CONVERSATION,
		agent: false,
	};
	const agentAccess = { ...expected, agent: true };
	assert.deepEqual(await scope(user), expected);
	assert.deepEqual(await scope(worker), agentAccess);
	const denied = /permission to message/;
	const sub = ids.conversation("2");
	await assert.rejects(scope(user, session, sub), denied);
	const agentThing = await server.host.root(
		async (ctx) => {
			const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(worker) });
			const thing = access.answer.value?.agentThing;
			assert.ok(thing);
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
			await withTicks(agent, "spawn")!.addAgent({ conversation: sub, name: "Reviewer" }, ctx);
			return thing;
		},
		context,
		{ principal: worker },
	);
	assert.deepEqual(await scope(worker, session, sub), { ...agentAccess, conversation: sub });
	await server.host.root(
		async (ctx) => {
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: agentThing });
			await withTicks(agent, "archive")!.archiveAgent({ conversation: sub, archived: true }, ctx);
		},
		context,
		{ principal: user },
	);
	await assert.rejects(scope(worker, session, sub), denied);
	assert.deepEqual(await scope(worker), agentAccess);
	await assert.rejects(scope({ kind: "server" }), denied);
	const other = await createSession(pi, false);
	assert.equal((await scope(user, other)).project, other);
	await assert.rejects(scope(worker, other), denied);

	const add = (name: string, role: "viewer" | "participant" | "editor") =>
		person(server, { name, in: [session], role }, context);
	await assert.rejects(scope(await add("Viewer", "viewer")), denied);
	const participant = await add("Participant", "participant");
	assert.deepEqual(await scope(participant), expected);
	const asOwner = (principal: PiRoamPrincipal) => server.host.root(handoffOwner, context, { principal });
	assert.equal(await asOwner(user), user.person);
	for (const actor of [participant, worker, await add("Another editor", "editor"), { kind: "server" } as const])
		await assert.rejects(asOwner(actor), denied);
	// Exercise the real remote without ever asking for a launch.
	const poll = (principal: PiRoamPrincipal) =>
		server.host.root(
			async (ctx) => {
				const browser = await ctx.get(Browser, { session });
				return browser.handoff(
					{ conversation: ROOT_CONVERSATION, id: "0".repeat(36), command: { action: "state" } },
					ctx,
				);
			},
			context,
			{ principal },
		);
	for (const principal of [worker, participant])
		for (const start of ["example", "site", "poll", "browse", "browsePoll"])
			await assert.rejects(
				server.host.root(
					async (ctx) => {
						const browser = await ctx.get(Browser, { session });
						if (start === "browse") await browser.beginBrowse({ conversation: ROOT_CONVERSATION }, ctx);
						else if (start === "browsePoll")
							await browser.browse(
								{ conversation: ROOT_CONVERSATION, id: "0".repeat(36), command: { action: "state" } },
								ctx,
							);
						else if (start === "site")
							await browser.beginSite(
								{ conversation: ROOT_CONVERSATION, origin: "https://private.invalid" },
								ctx,
							);
						else if (start === "example") await browser.beginExample({ conversation: ROOT_CONVERSATION }, ctx);
						else
							await browser.privateInput(
								{ conversation: ROOT_CONVERSATION, id: "0".repeat(36), command: { action: "state" } },
								ctx,
							);
					},
					context,
					{ principal },
				),
				denied,
			);
	await assert.rejects(poll(worker), denied);
	await assert.rejects(poll(participant), denied);
	await assert.rejects(poll(user), /unavailable or expired/);
	assert.deepEqual(await scope(await add("Editor", "editor")), expected);
	// Company changes nothing for those already here, and opens no other session.
	assert.deepEqual(await scope(user), expected);
	assert.deepEqual(await scope(worker), agentAccess);
	await assert.rejects(scope(participant, other), denied);
});
