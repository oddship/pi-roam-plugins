import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { Notifications } from "../contract.ts";
import { InlineTopic } from "../inline.tsx";
import web from "../web.tsx";

it("reviews a pending destination inline and restricts editing to administrators", async () => {
	const pi = ids.workspace("pi"),
		thing = ids.thing("ntfy", Notifications);
	const row = {
		alias: "global",
		revision: "one",
		url: "https://ntfy.sh/example",
		authenticated: false,
		pending: true,
		manual: false,
		automatic: false,
	};
	const rows = standInValue([row]);
	const rules = standInValue<{ session: SessionId; seconds: number; muted: boolean }[]>([]);
	const page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: Notifications.name, name: "ntfy", ticks: ["manage", "control"] }],
			},
			serve: [
				standIn(Notifications, ({ self }) => ({
					destinations: () => rows.watch(self),
					rules: () => rules.watch(self),
					setRule: async (r) => {
						rules.set([r]);
						return null;
					},
					linked: () => standInValue(false).watch(self),
					aliases: () => standInValue([]).watch(self),
					url: () => standInValue("").watch(self),
					authenticated: () => standInValue(false).watch(self),
					save: async () => null,
					disable: async () => null,
					notify: async () => null,
					send: async () => false,
					propose: async () => null,
					removeTopic: async () => null,
					configure: async (input) => {
						assert.equal(input.revision, "one");
						rows.set([
							{ ...row, manual: input.manual, automatic: input.automatic, pending: false, revision: "two" },
						]);
						return null;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "oddship.ntfy", facet: web }],
			address: `/w/${pi}`,
		},
		ctx,
	);
	try {
		page.render(
			<>
				<InlineTopic alias="global" />
				<InlineTopic alias="" session={sessionOf(pi)} />
			</>,
		);
		await page.screen.findByText("example");
		for (const checkbox of page.screen
			.getAllByRole("checkbox")
			.filter((c: HTMLElement) => !c.parentElement?.textContent?.includes("Mute")))
			await page.user.click(checkbox);
		await page.user.click(await page.screen.findByRole("button", { name: "Approve topic" }));
		await page.screen.findByText(/Automatic replies: On/);
		await page.user.click(await page.screen.findByRole("button", { name: "Edit topic" }));
		await page.screen.findByLabelText("HTTPS topic URL");
		await page.user.click(await page.screen.findByLabelText(/Mute all/));
		await page.user.click(await page.screen.findByRole("button", { name: "Save preferences" }));
		await page.screen.findByText("Muted");
		assert.equal(rules.value[0]?.muted, true);
		page.behavior.setTicks(thing, []);
		await page.screen.findAllByText(/Only Global/);
		assert.equal(page.screen.queryByText("example"), null);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(ctx);
	}
});
