import { request } from "node:https";
import {
	destination,
	encoding,
	localSite,
	privateOrigin,
	type Resource,
	type Submission,
	siteCookie,
	validate,
} from "./private-policy.ts";
import { localAddresses, pinned, resolvePublic } from "./public-https.ts";
export async function exchange(peer: { port: number; ca: Buffer } | undefined, q: Submission, signal: AbortSignal) {
	signal.throwIfAborted();
	const url = validate(q);
	if (localSite !== !!peer) throw new Error();
	if (!peer) {
		const { address } = await resolvePublic(url.href, signal, localAddresses);
		return transfer(url, q, pinned(url, address, signal));
	}
	return transfer(url, q, { ...pinned(url, "127.0.0.1", signal), port: peer.port, ca: peer.ca });
}
function transfer(url: URL, q: Submission, options: ReturnType<typeof pinned> & { ca?: Buffer }) {
	return new Promise<Resource>((resolve, reject) => {
		const req = request(
			{
				...options,
				method: q.method,
				headers: {
					...options.headers,
					...(q.cookie ? { Cookie: q.cookie } : {}),
					...(q.method === "POST"
						? { "Content-Type": encoding, Origin: privateOrigin, "Content-Length": String(q.body!.length) }
						: {}),
				},
			},
			(res) => {
				res.on("error", reject);
				const chunks: Buffer[] = [];
				let size = 0;
				res.on("data", (chunk: Buffer) => {
					size += chunk.length;
					if (size > 512 * 1024) res.destroy(new Error("Blocked"));
					else chunks.push(chunk);
				});
				res.on("end", () => {
					try {
						const status = res.statusCode,
							h = res.headers;
						if (!res.complete || !status || h["content-encoding"] || h["content-disposition"]) throw new Error();
						const headers = [
							{ name: "Cache-Control", value: "no-store" },
							{ name: "Referrer-Policy", value: "same-origin" },
							{
								name: "Content-Security-Policy",
								value: "default-src 'none'; style-src 'unsafe-inline'; sandbox allow-forms allow-same-origin; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
							},
							{
								name: "Permissions-Policy",
								value: "display-capture=(), camera=(), microphone=(), geolocation=()",
							},
						];
						if (typeof h["content-security-policy"] === "string")
							headers.push({ name: "Content-Security-Policy", value: h["content-security-policy"] });
						if ([301, 302, 303, 307, 308].includes(status) && h.location) {
							headers.push({ name: "Location", value: destination(new URL(h.location, url).href).href });
						} else if (status === 200 && /^text\/html(?:;\s*charset=utf-8)?$/i.test(h["content-type"] ?? ""))
							headers.push({ name: "Content-Type", value: h["content-type"]! });
						else throw new Error();
						for (const value of h["set-cookie"] ?? []) {
							if (!siteCookie(value)) throw new Error();
							headers.push({ name: "Set-Cookie", value });
						}
						resolve({ status, headers, body: Buffer.concat(chunks).toString("base64") });
					} catch {
						reject(new Error("Blocked"));
					}
				});
			},
		);
		req.on("error", () => reject(new Error("Unavailable")));
		req.end(q.body);
	});
}
