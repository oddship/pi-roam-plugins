import type { BrowserContext, Page } from "playwright";
import { exampleRequest, exampleUrl } from "./example-policy.ts";
import type { Answer, Query } from "./private-policy.ts";
export function exampleRoutes(send: (q: Query) => void) {
	let page: Page,
		used = false,
		pending: ((a: Answer) => void) | undefined;
	return {
		async verify() {
			await page
				.getByText("This domain is for use in documentation examples")
				.waitFor({ state: "visible", timeout: 5000 });
			if (!used || page.url() !== exampleUrl || (await page.title()) !== "Example Domain") throw new Error();
		},
		answer(a: Answer) {
			if (!pending || a.id !== 1) throw new Error();
			pending(a);
			pending = undefined;
		},
		async attach(context: BrowserContext) {
			page = context.pages()[0]!;
			await context.route("**/*", async (route) => {
				const r = route.request(),
					submission = { url: r.url(), method: r.method() };
				if (used || !exampleRequest(submission) || !r.isNavigationRequest() || r.frame() !== page.mainFrame())
					return route.abort();
				used = true;
				const { privateResult } = await new Promise<Answer>((resolve) => {
					pending = resolve;
					send({ id: 1, submission });
				});
				if (privateResult?.status !== 200) return route.abort();
				await route.fulfill({
					status: 200,
					headers: Object.fromEntries(privateResult.headers.map((h) => [h.name, h.value])),
					body: Buffer.from(privateResult.body, "base64"),
				});
			});
		},
	};
}
