import type { Route } from "playwright";
import type { WebAnswer, WebQuery } from "./pipe.ts";

// Runs inside PrivateNetwork. Even a route missed by Playwright cannot go online.
export function webRoutes(send: (query: WebQuery) => void) {
	let next = 0;
	const waiting = new Map<number, (value: WebAnswer["resource"]) => void>();
	return {
		answer({ id, resource }: WebAnswer) {
			const done = waiting.get(id);
			if (!done) throw new Error("Unknown resource");
			waiting.delete(id);
			done(resource);
		},
		async route(route: Route) {
			const req = route.request();
			const fetchUrl = req.url();
			if (fetchUrl.startsWith("https://fixture.invalid/") && req.method() === "GET")
				return route.fulfill({
					contentType: "text/html",
					body: `<!doctype html><title>Offline fixture</title><input id="name"><button onclick="this.textContent='Done'">Start</button>`,
				});
			if (req.method() !== "GET" || !fetchUrl.startsWith("https://") || fetchUrl.length > 8192 || waiting.size >= 64)
				return route.abort("blockedbyclient");
			const id = ++next;
			const resource = await new Promise<WebAnswer["resource"]>((resolve) => {
				waiting.set(id, resolve);
				send({ id, fetchUrl });
			});
			if (!resource) return route.abort("blockedbyclient");
			await route.fulfill({ ...resource, body: Buffer.from(resource.body, "base64") });
		},
	};
}
