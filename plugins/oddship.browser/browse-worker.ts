// Imported only after isolated.ts has checked identity, namespaces and Chrome.
// Independent of the shared browser's capture switches, routes and tab store.
import { join } from "node:path";
import { chromium } from "playwright";
import { browseInput, browserUrl, browseVersion } from "./browse-policy.ts";
import { connectProxy } from "./connect-proxy.ts";
import { concurrency, decoder, encode, limit, type Request, type Response } from "./pipe.ts";
import type { Command } from "./protocol.ts";
import type { Packet } from "./tunnel.ts";

const proxy = await connectProxy();
const profile = join(process.cwd(), "profile");
async function launch() {
	const context = await chromium.launchPersistentContext(profile, {
		executablePath: "/opt/google/chrome/chrome",
		chromiumSandbox: true,
		ignoreDefaultArgs: true,
		headless: true,
		serviceWorkers: "block",
		acceptDownloads: false,
		viewport: { width: 390, height: 720 },
		args: [
			"--headless",
			"--remote-debugging-pipe",
			`--user-data-dir=${profile}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-background-networking",
			"--disable-sync",
			"--disable-extensions",
			"--mute-audio",
			"--disable-quic",
			"--disable-features=MediaRouter",
			`--proxy-server=http://127.0.0.1:${proxy.port}`,
			"--proxy-bypass-list=<-loopback>",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
			"about:blank",
		],
	});
	const page = context.pages()[0]!;
	context.on("page", (other) => {
		if (other !== page) void other.close().catch(() => {});
	});
	page.on("close", () => process.exit(0));
	page.on("crash", () => process.exit(78));
	page.on("filechooser", () => {});
	await context.route("**/*", (route) => (browserUrl(route.request().url()) ? route.continue() : route.abort()));
	const cdp = await context.newCDPSession(page);
	await cdp.send("Page.enable");
	cdp.on("Page.interstitialShown", () => process.exit(79));
	return { page, cdp };
}
const opening = launch().catch(() => process.exit(78));
let count = 0,
	revision = 0,
	started = false;
const navigation = { waitUntil: "commit" as const, timeout: 15000 };
async function run(id: number, c: Command): Promise<Response> {
	const { page, cdp } = await opening;
	if (!started) {
		if (c.action !== "navigate" || c.url !== "about:blank") throw new Error();
		started = true;
		return { id, reply: { result: browseVersion } };
	}
	if (!browseInput(c)) throw new Error();
	switch (c.action) {
		case "navigate":
			try {
				await page.goto(browserUrl(c.url), navigation);
			} catch {
				return { id, reply: { result: false } };
			}
			break;
		case "back":
			await page.goBack(navigation).catch(() => null);
			break;
		case "forward":
			await page.goForward(navigation).catch(() => null);
			break;
		case "reload":
			await page.reload(navigation).catch(() => null);
			break;
		case "key":
			await page.keyboard.press(c.key);
			break;
		case "type":
			await page.keyboard.insertText(c.text);
			break;
		case "mouse": {
			const { x, y, event, button } = c;
			if (event === "click") await page.mouse.click(x, y, { button });
			else {
				await page.mouse.move(x, y);
				if (event !== "move") await page.mouse[event]({ button });
			}
			break;
		}
		case "scroll":
			if (c.x !== undefined && c.y !== undefined) await page.mouse.move(c.x, c.y);
			await page.mouse.wheel(c.dx, c.dy);
			break;
		case "state": {
			const size = page.viewportSize()!;
			if (c.pane) {
				const width = Math.max(320, Math.min(1440, c.pane.width)),
					height = Math.max(200, Math.min(1200, c.pane.height));
				if (size.width !== width || size.height !== height) await page.setViewportSize({ width, height });
			}
			const url = page.url();
			const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 78, fromSurface: true });
			const active = "owner";
			return {
				id,
				frame: data,
				reply: {
					state: {
						active,
						viewport: page.viewportSize()!,
						revision: ++revision,
						tabs: [{ id: active, url: page.url() === url ? browserUrl(url) : "", title: "" }],
						control: "idle",
						fitPane: true,
					},
				},
			};
		}
		default:
			throw new Error();
	}
	return { id, reply: {} };
}
process.stdout.on("error", () => process.exit(77));
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(77))
	.on(
		"data",
		decoder<Request | Packet>((q) => {
			if ("tunnel" in q) return proxy.receive(q);
			if (q.agent || ++count > concurrency) process.exit(78);
			void run(q.id, q.command)
				.then((r) => {
					count--;
					if (process.stdout.writableLength > limit) process.exit(76);
					process.stdout.write(encode(r));
				})
				.catch(() => process.exit(78));
		}),
	);
