import {
  defineFacet,
  str,
  until,
  contribute,
  type IdOf,
  method,
  SelectionList,
  PI_WORKSPACE,
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  thingServer,
  serveSelections,
  ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { Library } from "./contract.ts";
import { reader } from "./plugin.ts";
import { decode, merge } from "./model.ts";
import { canonical, fetchFeed } from "./network.ts";
const Data = reader.thingValue(Library, "feeds", {
  version: 1,
  schema: str(),
  empty: "[]",
});
const active = new Set<string>();
const Libraries = reader.selection("libraries", {
  kinds: [Library],
  depth: "everything",
  sort: [],
});
const Poll = reader.local("poll", {
  version: 1,
  params: { thing: str<IdOf<typeof Library>>() },
  members: { run: method() },
});
const defaultTiming = { interval: 30 * 60 * 1000, scan: 60_000 };
export const makeServer = (
  load: typeof fetchFeed,
  { interval, scan: delay } = defaultTiming,
) =>
  defineFacet((host) => {
    serveSelections(host, [Libraries]);
    host.serve(Poll, ({ thing }, self) => {
      const data = Data.at(self, thing);
      return {
        run: async (ctx) => {
          const feeds = decode(await until(data.value, () => true, ctx));
          for (const feed of feeds) {
            if (
              !feed.background ||
              Date.now() - feed.checked < interval ||
              ctx.abortSignal?.aborted
            )
              continue;
            const key = thing + feed.url;
            if (active.has(key) || active.size >= 6) continue;
            const fresh = decode(data.value.value).find(
              (f) => f.url === feed.url,
            );
            if (!fresh?.background || fresh.checked !== feed.checked) continue;
            active.add(key);
            try {
              const result = await load(feed.url).catch(() => null);
              await data.update((raw) => {
                const all = decode(raw),
                  f = all.find((x) => x.url === feed.url);
                if (!f?.background || f.checked !== feed.checked) return raw;
                f.checked = Date.now();
                f.error = result
                  ? ""
                  : "Background refresh failed. Open Feeds to retry.";
                if (result) {
                  f.title = result.title;
                  f.stories = merge(f.stories, result.stories);
                }
                const next = JSON.stringify(all);
                if (next.length <= 4_000_000) return next;
                const previous = decode(raw),
                  old = previous.find((x) => x.url === feed.url)!;
                old.error = "Storage limit reached.";
                old.checked = f.checked;
                return JSON.stringify(previous);
              }, ctx);
            } finally {
              active.delete(key);
            }
          }
          return null;
        },
      };
    });
    contribute(host, reader.id("clock"), (self) => {
      const runtime = self.registry(ServerRuntime);
      self.open(
        async () => {
          const controller = new AbortController(),
            ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
          let running: Promise<void> | undefined;
          async function scan() {
            await runtime.value.host.root(async (root) => {
              const list = await root.get(SelectionList, {
                screen: reader.id("refresh"),
                selection: Libraries.name,
                workspace: PI_WORKSPACE,
              });
              const watch = await list.list.watch(ctx);
              watch.start(async () => {});
              try {
                const seen = new Set<string>();
                while (!controller.signal.aborted) {
                  const { rows, moreAfter } = list.list.value;
                  for (const { row } of rows) {
                    if (seen.has(row)) continue;
                    seen.add(row);
                    const ref = await root.get(Poll, {
                      thing: row as IdOf<typeof Library>,
                    });
                    await ref.run(root);
                  }
                  if (!moreAfter) break;
                  await list.more(ctx);
                }
              } finally {
                await watch.stop();
              }
            }, ctx);
          }
          const tick = () => {
            if (!running)
              running = scan()
                .catch(() => {
                  if (!controller.signal.aborted)
                    console.warn("Reader background scan failed");
                })
                .finally(() => {
                  running = undefined;
                });
          };
          const timer = setInterval(tick, delay);
          return async () => {
            clearInterval(timer);
            controller.abort();
            await running;
          };
        },
        async (close) => close(),
      );
    });
    thingServer(host, Library, {
      values: [Data],
      implement: ({ self, thing }) => {
        const data = Data.at(self, thing);
        return {
          library: () => data.value,
          background: ({ on }, ctx) =>
            data.update(
              (raw) =>
                JSON.stringify(
                  decode(raw).map((f) => ({ ...f, background: on })),
                ),
              ctx,
            ),
          topic: ({ query, remove }, ctx) =>
            data.update((raw) => {
              const feeds = decode(raw),
                name = query.trim();
              const topics = new Set(feeds[0]?.topics ?? []);
              if (remove) topics.delete(name);
              else if (name && topics.size < 20) topics.add(name);
              for (const f of feeds) f.topics = [...topics];
              return JSON.stringify(feeds);
            }, ctx),
          mark: ({ id, saved, on }, ctx) =>
            data.update((raw) => {
              const feeds = decode(raw);
              for (const f of feeds)
                for (const s of f.stories)
                  if (s.id === id) s[saved ? "saved" : "read"] = on;
              return JSON.stringify(feeds);
            }, ctx),
          manage: ({ url, remove, folder }, ctx) =>
            data.update(
              (raw) =>
                JSON.stringify(
                  decode(raw).filter((f) => {
                    if (f.url !== url) return true;
                    f.folder = folder.trim();
                    return !remove;
                  }),
                ),
              ctx,
            ),
          sync: async (args, ctx) => {
            let url: string;
            try {
              url = canonical(args.url);
            } catch {
              return "Enter a public HTTPS feed URL.";
            }
            const feeds = decode(await until(data.value, () => true, ctx));
            const previous = feeds.find((f) => f.url === url);
            if (args.add && previous) return "Already subscribed.";
            if (!args.add && !previous) return "Subscription removed.";
            if (args.add && feeds.length >= 50)
              return "This library holds up to 50 feeds.";
            const key = thing + url;
            if (active.has(key) || active.size >= 6)
              return "Refresh busy. Try again shortly.";
            active.add(key);
            try {
              const result = await load(url).catch(() => null);
              let message = result
                ? ""
                : "Could not load a public HTTPS RSS or Atom feed. Check the address and try again.";
              await data.update((raw) => {
                const all = decode(raw);
                let f = all.find((f) => f.url === url);
                if (args.add) {
                  if (f || all.length >= 50) {
                    message = "Subscriptions changed. Try again.";
                    return raw;
                  }
                  if (!result) return raw;
                  f = {
                    url,
                    background: all[0]?.background ?? false,
                    topics: all[0]?.topics ?? [],
                    folder: args.folder.trim(),
                    title: "",
                    checked: 0,
                    error: "",
                    stories: [],
                  };
                  all.push(f);
                }
                if (!f || f.checked !== (previous?.checked ?? 0)) return raw;
                f.checked = Date.now();
                f.error = message;
                if (result) {
                  f.title = result.title;
                  f.stories = merge(f.stories, result.stories);
                }
                const updated = JSON.stringify(all);
                if (updated.length > 4_000_000) {
                  message =
                    "Storage limit reached. Remove a feed to make space.";
                  return raw;
                }
                return updated;
              }, ctx);
              return message;
            } finally {
              active.delete(key);
            }
          },
        };
      },
    });
  });
export default makeServer(fetchFeed);
