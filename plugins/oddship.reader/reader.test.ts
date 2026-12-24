import { test } from "node:test";
import assert from "node:assert/strict";
import ipaddr from "ipaddr.js";
import { parse } from "./feed.ts";
import { allowed, canonical } from "./network.ts";
import { merge, layout, topics, browse, paragraphs, excerpt } from "./model.ts";
const url = "https://example.org/posts/feed";
const rss = `<rss><channel><title>Field notes</title><item><guid>1</guid><title>Launch</title><description><![CDATA[<p>Hello &amp; welcome</p><script>bad()</script>]]></description><link>../story</link></item></channel></rss>`;
test("RSS extracts readable text and resolves links", () => {
  const f = parse(rss, url);
  assert.equal(f.title, "Field notes");
  assert.equal(f.stories[0].body, "Hello & welcome");
  assert.equal(f.stories[0].link, "https://example.org/story");
});
test("Atom nested author, alternate link and date", () => {
  const [a] = parse(
    `<feed><title>Stories</title><entry><id>42</id><author><name>Ada</name></author><title>Next</title><updated>2025-01-01T00:00:00Z</updated><link rel="alternate" href="/post"/><content type="html">&lt;p&gt;Article&lt;/p&gt;</content></entry></feed>`,
    url,
  ).stories;
  assert.equal(a.author, "Ada");
  assert.equal(a.link, "https://example.org/post");
  assert.equal(a.body, "Article");
  assert.ok(a.date);
});
test("refresh deduplicates, updates text and preserves flags", () => {
  const [a] = parse(rss, url).stories;
  const fresh = parse(rss.replace("Launch", "Update"), url).stories;
  const rows = merge([{ ...a, read: true, saved: true }], fresh);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Update");
  assert.ok(rows[0].saved && rows[0].read);
});
test("saved articles survive eviction", () => {
  const [a] = parse(rss, url).stories;
  const rows = merge(
    [{ ...a, saved: true }],
    Array.from({ length: 100 }, (_, i) => ({
      ...a,
      id: String(i),
      date: i + 1,
    })),
  );
  assert.equal(rows.length, 61);
  assert.ok(rows.at(-1)?.saved);
});
test("rejects malformed XML, external declarations and unsafe links", () => {
  for (const x of ["<feed>", "<html/>", "<!DOCTYPE rss>" + rss])
    assert.throws(() => parse(x, url));
  assert.equal(
    parse(rss.replace("../story", "javascript:alert(1)"), url).stories[0].link,
    "",
  );
});
test("rejects the edges and interior of each RFC 1918 range", () => {
  for (const [first, low, high] of [[10, 0, 255], [172, 16, 31], [192, 168, 168]] as const) {
    for (const second of [low, Math.floor((low + high) / 2), high]) {
      for (const host of [0, 1, 127, 255]) {
        const address = new ipaddr.IPv4([first, second, host, host]).toString();
        assert.equal(allowed(address), false, address);
      }
    }
  }
});

test("rejects private targets, nonstandard ports, embedded credentials", () => {
  for (const x of [
    "127.1",
    "169.254.169.254",
    "::1",
    "100.64.0.1",
    "168.63.129.16",
  ])
    assert.ok(!allowed(x));
  const withUser = new URL(url);
  withUser.username = "reader";
  const withPassword = new URL(url);
  withPassword.password = "x";
  for (const raw of [
    "http://example.org",
    withUser.href,
    withPassword.href,
    "https://example.org:1234",
    "https://127.1",
  ])
    assert.throws(() => canonical(raw));
  assert.equal(canonical(url + "#part"), url);
});

test("search matches body and folder, with no reading state changes", () => {
  const f = { ...parse(rss, url), url, folder: "Daily", error: "", checked: 0 };
  const before = JSON.stringify(f);
  assert.equal(browse([f], { query: "WELCOME", unread: true }).total, 1);
  assert.equal(browse([f], { query: "daily", saved: true }).total, 0);
  assert.equal(browse([f], { query: "daily" }).total, 1);
  assert.equal(JSON.stringify(f), before);
});
test("previews skip section names and surface matching paragraphs", () => {
  const body = "Summary\n\nAn announcement.\n\nImportant Dates\n\nWednesday.";
  assert.equal(excerpt(body, ""), "An announcement.");
  assert.equal(excerpt(body, "wed"), "Wednesday.");
  assert.deepEqual(
    paragraphs(body).map((p) => p.heading),
    [true, false, true, false],
  );
});
test("repeated records form a table without dropping unrelated text", () => {
  const rows = layout(
    "Key Points\n\nCode: A | Date: May\n\nCode: B | Date: June\n\nOther: Z | Price: 2",
  );
  assert.deepEqual(rows[1], {
    labels: ["Code", "Date"],
    rows: [
      ["A", "May"],
      ["B", "June"],
    ],
  });
  assert.equal(rows.length, 3);
});
test("smart folders match whole words in headlines", () => {
  const events = topics.find((t) => t.name === "Events")!;
  assert.ok(events.pattern.test("Workshop next week"));
  assert.ok(!events.pattern.test("Uneventful Monday"));
});
