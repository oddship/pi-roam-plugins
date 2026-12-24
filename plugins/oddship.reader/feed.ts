import { SaxesParser } from "saxes";
import { Parser } from "htmlparser2";
import { createHash } from "node:crypto";
import { merge, type Story } from "./model.ts";

function plain(html: string) {
  let out = "",
    skip = 0;
  const parser = new Parser({
    onopentag(name) {
      if (["script", "style", "template"].includes(name)) skip++;
      if (["p", "br", "li", "div", "h2", "blockquote"].includes(name))
        out += "\n\n";
    },
    onclosetag(name) {
      if (["script", "style", "template"].includes(name)) skip--;
    },
    ontext(t) {
      if (!skip) out += t;
    },
  });
  parser.end(html);
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/ \n/g, "\n")
    .replace(/\n[ \t\r\n]*/g, "\n\n")
    .trim();
}
function link(raw: string, base: string) {
  if (raw)
    try {
      const u = new URL(raw, base);
      if (
        /^https?:$/.test(u.protocol) &&
        !u.username &&
        !u.password &&
        u.href.length <= 2048
      )
        return u.href;
    } catch {}
  return "";
}
export function parse(xml: string, url: string, base = url) {
  const p = new SaxesParser(),
    stack: string[] = [],
    stories: Story[] = [];
  let title = "",
    entry = 0,
    text = "",
    valid = false,
    fields = new Map<string, string>(),
    nodes = 0;
  const reject = () => {
    throw Error("Unsupported feed");
  };
  p.on("doctype", reject);
  p.on("opentag", (tag) => {
    if (++nodes > 40_000 || stack.length >= 64) reject();
    const name = tag.name.toLowerCase().split(":").pop()!;
    stack.push(name);
    if (stack.length === 1) {
      if (!["rss", "feed", "rdf"].includes(name)) reject();
      valid = name !== "rss";
    }
    if (name === "channel") valid = true;
    if (!entry && ["entry", "item"].includes(name)) {
      entry = stack.length;
      fields = new Map();
    }
    if (!entry || stack.length === entry + 1) text = "";
    else if (["p", "br", "div"].includes(name)) text += "\n";
    const a = tag.attributes;
    if (
      entry &&
      stack.length === entry + 1 &&
      name === "link" &&
      a.href &&
      (!a.rel || a.rel === "alternate")
    )
      fields.set("href", a.href);
  });
  const append = (v: string) => {
    if (text.length < 64_000) text += v.slice(0, 64_000 - text.length);
  };
  p.on("text", append);
  p.on("cdata", append);
  p.on("closetag", () => {
    const name = stack.pop()!;
    if (!entry && name === "title" && !title) title = plain(text).slice(0, 160);
    if (entry && stack.length === entry) fields.set(name, text.trim());
    if (entry && stack.length === entry - 1) {
      entry = 0;
      const get = (...names: string[]) =>
        names.map((n) => fields.get(n)).find(Boolean) || "";
      const address = link(get("href", "link"), base),
        date = Date.parse(get("published", "pubdate", "date", "updated")) || 0;
      const body = plain(
        get("encoded", "content", "description", "summary"),
      ).slice(0, 12_000);
      const headline =
        plain(get("title")).slice(0, 320) || body.slice(0, 80) || address;
      if (!headline) return;
      const id = createHash("sha256")
        .update(
          JSON.stringify([
            url,
            get("guid", "id") || address || [headline, date],
          ]),
        )
        .digest("hex");
      stories.push({
        id,
        title: headline,
        body,
        link: address,
        date,
        author: plain(get("creator", "author")).slice(0, 120),
        read: false,
        saved: false,
      });
    }
  });
  p.write(xml).close();
  if (!valid) reject();
  return { title: title || new URL(url).hostname, stories: merge([], stories) };
}
