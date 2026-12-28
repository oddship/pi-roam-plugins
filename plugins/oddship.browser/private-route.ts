import type { BrowserContext } from "playwright";
import { type Answer, privateOrigin, type Query, type Submission, validate } from "./private-policy.ts";

// Intercept each redirect hop, not just the first URL as context.route does.
// Fetch.fulfillRequest lets Chrome apply Set-Cookie and 303 semantics itself.
export function privateRoutes(send: (query: Query) => void) {
	let next = 0,
		pending: ((answer: Answer) => void) | undefined;
	return {
		answer(packet: Answer) {
			if (!pending || packet.id !== next) throw new Error();
			pending(packet);
			pending = undefined;
		},
		async attach(context: BrowserContext) {
			const page = context.pages()[0]!;
			page.on("filechooser", (chooser) => void chooser.setFiles([]).catch(() => {}));
			const cdp = await context.newCDPSession(page);
			const main = (await cdp.send("Page.getFrameTree")).frameTree.frame.id;
			cdp.on("Fetch.requestPaused", async ({ requestId, request: r, resourceType, frameId }) => {
				try {
					if (resourceType !== "Document" || frameId !== main || pending) throw new Error();
					const q: Submission = { url: r.url, method: r.method };
					if (r.method === "POST") {
						if (new URL(page.url()).origin !== privateOrigin) throw new Error();
						const header = (name: string) =>
							Object.entries(r.headers).find(([key]) => key.toLowerCase() === name)?.[1];
						q.origin = header("origin");
						q.contentType = header("content-type");
						q.body = r.postData;
					}
					validate(q);
					const cookie = (await context.cookies(q.url)).filter(
						(c) =>
							c.name.startsWith("__Host-") &&
							c.domain === new URL(privateOrigin).hostname &&
							c.path === "/" &&
							c.secure &&
							c.httpOnly &&
							(c.sameSite === "Strict" || c.sameSite === "Lax"),
					);
					if (cookie.length) q.cookie = cookie.map((c) => `${c.name}=${c.value}`).join("; ");
					validate(q);
					if (pending) throw new Error();
					const { privateResult: resource } = await new Promise<Answer>((resolve) => {
						pending = resolve;
						send({ id: ++next, submission: q });
					});
					if (!resource) throw new Error();
					await cdp.send("Fetch.fulfillRequest", {
						requestId,
						responseCode: resource.status,
						responseHeaders: resource.headers,
						body: resource.body,
					});
				} catch {
					await cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
				}
			});
			await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
		},
	};
}
