// Unprivileged broker only. No proxy environment, ambient cookies, client-supplied headers,
// automatic redirects, socket reuse or second DNS lookup at connect time.

import { Resolver } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { request } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { denied } from "./denied.ts";
import type { WebResource } from "./pipe.ts";

const special = new BlockList();
for (const cidr of denied) {
	const [address, bits] = cidr.split("/");
	special.addSubnet(address!, Number(bits));
}
function target(raw: string) {
	if (typeof raw !== "string" || raw.length > 8192) throw new Error("Invalid URL");
	const url = new URL(raw);
	const host = url.hostname;
	if (
		url.protocol !== "https:" ||
		url.port ||
		url.username ||
		url.password ||
		host.length > 253 ||
		!host.includes(".") ||
		isIPv4(host) ||
		host.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
		/\.(?:localhost|local|internal|home|lan|arpa|invalid|test|example|onion|ts\.net)$/.test(host)
	)
		throw new Error("Public HTTPS sites only");
	return url;
}
async function addresses(host: string, signal: AbortSignal) {
	const resolver = new Resolver({ timeout: 3000, tries: 1 });
	// Only the reviewed public uplink resolvers, no host stub, split DNS or search domains.
	resolver.setServers(["185.12.64.1", "185.12.64.2"]);
	const cancel = () => resolver.cancel();
	signal.addEventListener("abort", cancel, { once: true });
	try {
		return await resolver.resolve4(`${host}.`);
	} finally {
		signal.removeEventListener("abort", cancel);
	}
}
export function pinned(url: URL, address: string, signal: AbortSignal) {
	return {
		hostname: address,
		port: 443,
		family: 4,
		servername: url.hostname,
		rejectUnauthorized: true,
		agent: false as const,
		signal,
		path: url.pathname + url.search,
		headers: { Host: url.hostname, "Accept-Encoding": "identity", "User-Agent": "OddshipBrowser/1.0" },
		maxHeaderSize: 16384,
	};
}
export function download(url: URL, address: string, signal: AbortSignal, transport = request) {
	return new Promise<WebResource>((resolve, reject) => {
		const req = transport(pinned(url, address, signal), (res) => {
			res.on("error", reject);
			const status = res.statusCode ?? 0;
			if (
				status < 200 ||
				status > 599 ||
				(res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity")
			) {
				res.destroy();
				reject(new Error("Unsupported response"));
				return;
			}
			const chunks: Buffer[] = [];
			let size = 0;
			res.on("data", (chunk: Buffer) => {
				size += chunk.length;
				if (size > 2 * 1024 * 1024) res.destroy(new Error("Resource too large"));
				else chunks.push(chunk);
			});
			res.on("end", () => {
				try {
					if (!res.complete) throw new Error("Incomplete response");
					const headers: Record<string, string> = { "cache-control": "no-store" };
					for (const name of [
						"content-type",
						"content-security-policy",
						"content-disposition",
						"x-frame-options",
						"x-content-type-options",
						"cross-origin-resource-policy",
						"cross-origin-embedder-policy",
						"cross-origin-opener-policy",
						"access-control-allow-origin",
						"referrer-policy",
					]) {
						const value = res.headers[name];
						if (typeof value === "string") headers[name] = value;
					}
					// Playwright otherwise reflects Origin and adds allow-credentials on fulfillment.
					headers["access-control-allow-origin"] ??= "";
					// The browser's hidden video page alone needs display capture.
					headers["permissions-policy"] =
						"display-capture=(), camera=(), microphone=(), geolocation=(), usb=(), payment=()";
					// Never serve another origin's bytes under the original site's identity.
					if (status >= 300 && status < 400 && res.headers.location)
						headers.location = target(new URL(res.headers.location, url).href).href;
					resolve({ status, headers, body: Buffer.concat(chunks).toString("base64") });
				} catch (error) {
					reject(error);
				}
			});
		});
		req.on("error", reject);
		req.end();
	});
}
function interfaceAddresses() {
	return new Set(
		Object.values(networkInterfaces())
			.flat()
			.map((i) => i?.address),
	);
}
export async function publicHttps(
	raw: string,
	signal: AbortSignal,
	lookup = addresses,
	read = download,
	localAddresses: () => ReadonlySet<string | undefined> = interfaceAddresses,
) {
	const { url, address } = await resolvePublic(raw, signal, localAddresses, lookup);
	return read(url, address, signal);
}
export async function resolvePublic(
	raw: string,
	signal: AbortSignal,
	localAddresses: () => ReadonlySet<string | undefined>,
	lookup = addresses,
) {
	signal.throwIfAborted();
	const url = target(raw);
	const answers = await lookup(url.hostname, signal);
	signal.throwIfAborted();
	const local = localAddresses();
	if (!answers.length || answers.some((ip) => !isIPv4(ip) || special.check(ip) || local.has(ip)))
		throw new Error("Not a public address");
	return { url, address: answers[0]! };
}

// bind(2) is denied even for netlink, so getifaddrs is unavailable. Reject
// every IPv4 leaf in the Linux local routing table, including broadcasts.
export function localAddresses() {
	const table = readFileSync("/proc/net/fib_trie", "utf8").split(/^Local:$/m)[1];
	if (!table) throw new Error();
	const leaves = new Set(Array.from(table.matchAll(/\|-- (\d+\.\d+\.\d+\.\d+)\s*$/gm), (m) => m[1]!));
	if (!leaves.has("127.0.0.1") || leaves.size < 2 || leaves.size !== (table.match(/\|--/g) ?? []).length)
		throw new Error();
	return leaves;
}
