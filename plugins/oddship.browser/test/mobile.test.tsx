import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { X11View } from "../x11-view.tsx";

it("private approval is explicit; opening the mock link never puts it in markup; cancel stops", async (t) => {
	const page = await pageStandIns({}, context);
	t.after(() => page.close(context));
	Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
	let starts = 0,
		stops = 0,
		opened = false;
	const fake = ["https:", "", "login.tailscale.com", "a", "synthetic"].join("/");
	window.open = (url, target, features) => {
		opened = url === fake && target === "_blank" && features === "noopener,noreferrer";
		return null;
	};
	page.render(
		<X11View
			begin={async () => {
				throw new Error();
			}}
			request={async () => ({})}
			mobile={{
				start: async () => {
					starts++;
					return "mock";
				},
				poll: async () => ({ phase: "login", device: "pixel-web-0123456789ab", link: fake }),
				cancel: async () => {
					stops++;
				},
			}}
		/>,
	);
	async function click(name: string) {
		await page.user.click(await page.screen.findByRole("button", { name }));
	}
	await click("Review Pixel sign-in…");
	assert.equal(starts, 0);
	await click("Approve this run");
	assert.equal(starts, 1);
	assert.equal(document.body.innerHTML.includes("synthetic"), false);
	await click("Sign in at Tailscale ↗");
	assert.ok(opened);
	await click("Cancel");
	assert.equal(stops, 1);
	assert.deepEqual(page.errors, []);
});
