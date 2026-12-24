import { resolve4 } from "node:dns/promises";
import { get } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { parse } from "./feed.ts";
export function canonical(raw: string) {
  const u = new URL(raw);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    isIP(u.hostname) ||
    !u.hostname.includes(".") ||
    u.href.length > 2048
  )
    throw Error("Public HTTPS feed required");
  u.hash = "";
  return u.href;
}
export function allowed(ip: string) {
  return (
    isIP(ip) === 4 &&
    ipaddr.parse(ip).range() === "unicast" &&
    ip !== "168.63.129.16" // Azure platform virtual address
  );
}
async function download(url: URL, signal: AbortSignal) {
  const [ip] = await resolve4(url.hostname);
  signal.throwIfAborted();
  if (!ip || !allowed(ip)) throw Error("Blocked destination");
  // Connect to the checked numeric address, retaining the original TLS identity.
  return new Promise<{ location?: string; xml?: string }>((resolve, reject) => {
    const req = get(
      {
        hostname: ip,
        servername: url.hostname,
        agent: false,
        headers: {
          host: url.hostname,
          accept:
            "application/atom+xml, application/rss+xml, application/xml, text/xml",
          "user-agent": "Reader/0.1",
        },
        path: url.pathname + url.search,
        signal,
      },
      (res) => {
        res.on("error", reject);
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode!) &&
          res.headers.location
        ) {
          resolve({ location: res.headers.location });
          res.destroy();
          return;
        }
        if (res.statusCode !== 200) {
          reject(Error("Feed unavailable"));
          res.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          if ((size += chunk.length) > 2_000_000) {
            reject(Error("Too large"));
            res.destroy();
          } else chunks.push(chunk);
        });
        res.on("end", () =>
          resolve({ xml: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    req.on("error", reject);
  });
}
export async function fetchFeed(url: string) {
  let next = canonical(url);
  const signal = AbortSignal.timeout(12_000);
  for (let n = 0; n <= 4; n++) {
    const result = await download(new URL(next), signal);
    if (result.location) {
      next = canonical(new URL(result.location, next).href);
      continue;
    }
    return parse(result.xml!, url, next);
  }
  throw Error("Redirect limit");
}
