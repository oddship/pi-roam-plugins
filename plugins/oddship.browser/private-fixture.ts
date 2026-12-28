import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { encoding, privateOrigin } from "./private-policy.ts";

// Synthetic origin inside the broker's private network. Fresh certificate and
// one-time challenges per lease. No host trust-store edits or shared keys.
export async function fixture() {
	const dir = mkdtempSync("/tmp/odd-tls-");
	let key: Buffer, ca: Buffer;
	try {
		execFileSync(
			"/usr/bin/openssl",
			[
				"req",
				"-x509",
				"-newkey",
				"ec",
				"-pkeyopt",
				"ec_paramgen_curve:prime256v1",
				"-nodes",
				"-days",
				"1",
				"-subj",
				"/CN=private.invalid",
				"-addext",
				"subjectAltName=DNS:private.invalid",
				"-keyout",
				"key",
				"-out",
				"cert",
			],
			{ cwd: dir, stdio: "ignore", timeout: 5000 },
		);
		key = readFileSync(`${dir}/key`);
		ca = readFileSync(`${dir}/cert`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	let challenge = "",
		ticket = "";
	const server = createServer({ key, cert: ca }, (req, res) => {
		const cookie = (value: string) =>
			res.setHeader(
				"Set-Cookie",
				`__Host-sample=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${value ? "" : "; Max-Age=0"}`,
			);
		const html = (body: string) => {
			res.setHeader("Content-Type", "text/html; charset=utf-8");
			res.end(`<!doctype html><meta charset=utf-8><title>Local HTTPS test</title>${body}`);
		};
		const deny = () => {
			res.writeHead(403);
			res.end();
		};
		if (req.headers.host !== "private.invalid") return deny();
		if (req.method === "GET" && req.url === "/") {
			challenge = randomUUID();
			ticket = "";
			cookie(challenge);
			return html(`<h2>Sample workshop</h2><a href="/form">Choose a badge</a>`);
		}
		if (
			req.method === "GET" &&
			req.url === "/form" &&
			challenge &&
			req.headers.cookie === `__Host-sample=${challenge}`
		) {
			return html(
				`<h2>Sample badge</h2><form action="/choose" method="post"><label>Sample word (letters only) <input name="word" maxlength="12" pattern="[A-Za-z]{1,12}" required></label> <label><input type="checkbox" name="border"> Border</label> <label>Sample color <select name="color"><option>Blue</option><option>Green</option></select></label> <button>Submit sample</button></form>`,
			);
		}
		if (
			req.method === "POST" &&
			req.url === "/choose" &&
			req.headers.origin === privateOrigin &&
			req.headers["content-type"] === encoding &&
			challenge &&
			req.headers.cookie === `__Host-sample=${challenge}`
		) {
			challenge = "";
			let body = "";
			req.on("data", (chunk) => {
				body += chunk;
				if (body.length > 64) req.destroy();
			});
			req.on("end", () => {
				if (!/^word=[a-zA-Z]{1,12}&(?:border=on&)?color=(?:Blue|Green)$/.test(body)) return deny();
				ticket = randomUUID();
				cookie(ticket);
				res.writeHead(303, { Location: "/done" });
				res.end();
			});
			return;
		}
		if (req.method === "GET" && req.url === "/done" && ticket && req.headers.cookie === `__Host-sample=${ticket}`) {
			ticket = "";
			cookie("");
			return html(
				`<h2>HTTPS test complete</h2><p>Cookie, form POST and redirect verified.</p><a href="/">Start again</a>`,
			);
		}
		deny();
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const addr = server.address();
	if (!addr || typeof addr === "string") throw new Error();
	return { server, peer: { ca, port: addr.port } };
}
