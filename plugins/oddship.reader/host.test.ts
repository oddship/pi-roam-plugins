import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, until } from "@earendil-works/pi-roam/v1";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { makeServer } from "./server.ts";
import { parse } from "./feed.ts";
import { decode } from "./model.ts";
let calls = 0;
const server = makeServer(
  async (url) => {
    calls++;
    return parse(
      "<feed><title>Example</title><entry><id>one</id><title>Article</title></entry></feed>",
      url,
    );
  },
  { interval: 0, scan: 50 },
);
import { reader } from "./plugin.ts";
import { Library } from "./contract.ts";
test("library roles and subscription validation", async () => {
  const k = await kindServer(
    {
      name: reader.name,
      root: fileURLToPath(new URL("./", import.meta.url)),
      server,
    },
    Library,
    BACKGROUND_CONTEXT,
  );
  try {
    const library = await k.thingIn(k.pi);
    for (const role of ["viewer", "editor"] as const) {
      const person = await k.person(role);
      await k.role(
        k.pi,
        library,
        { kind: "person", person: person.person },
        role,
      );
      await k.holding(person, k.pi, library, async (ref, ctx) => {
        await until(
          ref.library!,
          (v) => v === "[]",
          within("initial state", ctx),
        );
        if (role === "viewer") {
          assert.equal(ref.sync, undefined);
          assert.equal(ref.mark, undefined);
          assert.equal(ref.background, undefined);
          assert.equal(ref.manage, undefined);
          assert.equal(ref.topic, undefined);
          return;
        }
        assert.equal(
          await ref.sync!(
            { url: "https://example.org/feed", add: false, folder: "" },
            ctx,
          ),
          "Subscription removed.",
        );
        const url = "https://example.org/feed";
        const sync = (add: boolean) =>
          ref.sync!({ url, add, folder: "Weekends" }, ctx);
        assert.equal(await sync(true), "");
        const raw = await until(
          ref.library!,
          (v) => decode(v).length === 1,
          within("added", ctx),
        );
        const id = decode(raw)[0].stories[0].id;
        await ref.mark!({ id, saved: true, on: true }, ctx);
        await ref.mark!({ id, saved: false, on: true }, ctx);
        assert.equal(await sync(false), "");
        await until(
          ref.library!,
          (v) => {
            const rows = decode(v)[0].stories;
            return rows.length === 1 && rows[0].saved && rows[0].read;
          },
          within("flags", ctx),
        );
        await ref.topic!({ query: "Article", remove: false }, ctx);
        const count = calls;
        await ref.background!({ on: true }, ctx);
        await until(
          ref.library!,
          (v) => {
            const feed = decode(v)[0];
            return (
              calls > count &&
              feed?.background === true &&
              feed.topics?.[0] === "Article" &&
              feed.stories[0].saved
            );
          },
          within("automatic fetch", ctx),
        );
        await ref.background!({ on: false }, ctx);
        await ref.manage!({ url, remove: true, folder: "" }, ctx);
        await until(ref.library!, (v) => v === "[]", within("removed", ctx));
      });
    }
  } finally {
    await k.close();
  }
});
