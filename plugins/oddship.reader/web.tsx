import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  type RouteShape,
  thingPage,
  MenuBookIcon,
  ChevronLeftIcon,
  OpenInNewIcon,
  CheckIcon,
  ArrowBackIcon,
  RefreshIcon,
  AddIcon,
  RowHeading,
  SwitchRow,
  ChevronRightIcon,
  RowList,
  RowNote,
  ChoiceRow,
  ErrorLine,
  useAction,
  type ThingViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconButton, Button, Search, Input, Tabs, Link } from "./ui.tsx";
import { View, Library, messages } from "./contract.ts";
import {
  decode,
  timeline,
  matches,
  layout,
  topics,
  excerpt,
  type Feed,
} from "./model.ts";
import s from "./reader.module.css";
const address: RouteShape<string> = {
  parse: (parts) =>
    parts.length === 0
      ? { value: "", inner: [] }
      : parts.length === 1 && /^[a-f0-9]{64}$/.test(parts[0])
        ? { value: parts[0], inner: [] }
        : undefined,
  format: (id) => (id ? [id] : []),
};
export default defineFacet((_host, self) => {
  thingPage(self, Library, {
    title: messages.message("title"),
    icon: MenuBookIcon,
    views: [
      {
        id: View,
        title: messages.message("title"),
        area: "main",
        component: Screen,
        route: address,
        read: ["library"],
      },
    ],
  });
  thingMention(self, Library, {
    title: messages.message("title"),
    icon: MenuBookIcon,
  });
  self.contribute(Translations, messages.translations);
});
const when = (n: number) =>
  n
    ? new Date(n).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";
function day(n: number) {
  if (!n) return "Undated";
  const d = new Date(n),
    today = new Date();
  if (today.toDateString() === d.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  return today.toDateString() === d.toDateString()
    ? "Yesterday"
    : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}
const duration = (body: string) =>
  body.trim()
    ? `${Math.max(1, Math.ceil(body.trim().split(/\s+/).length / 220))} min read`
    : "";

const unread = (f: Feed) => f.stories.filter((a) => !a.read).length;
function Screen({
  held,
  route,
}: ThingViewProps<typeof Library, ["library"], string>) {
  const id = route.value;
  const feeds = useMemo(() => decode(held.data.library), [held.data.library]);
  const edit = held.can.edit,
    action = useAction(held),
    refresh = useAction(held);
  const [tab, setTab] = useState("Unread"),
    [query, search] = useState(""),
    [limit, show] = useState(50);
  const [adding, setAdding] = useState(false);
  const [draftFolder, draft] = useState("");
  const [url, setUrl] = useState(""),
    [folder, setFolder] = useState(""),
    [manage, setManage] = useState(""),
    [confirm, ask] = useState(false);
  const [scope, filter] = useState(""),
    [notice, tell] = useState(""),
    [smart, chooseTopic] = useState(""),
    [progress, report] = useState("");
  const pane = useRef<HTMLDivElement>(null),
    last = useRef({ top: 0, index: -1 });
  const feed = feeds.find((f) => f.url === manage),
    source = feeds.find((f) => f.url === scope);
  const articles = useMemo(() => timeline(feeds), [feeds]);
  const current = articles.find((x) => x.a.id === id);
  const topic = topics.find((t) => t.name === smart);
  const savedQueries = feeds[0]?.topics ?? [];
  const inView = ({ a, f }: (typeof articles)[number]) =>
    (!source || source === f) &&
    (tab === "Unread" ? !a.read : tab === "Saved" ? a.saved : true) &&
    (!topic || topic.pattern.test(a.title)) &&
    matches(a, f, query);
  const visible = articles.filter(inView);
  const sequence = id ? articles.filter((x) => x.a.id === id || inView(x)) : [];
  const position = sequence.findIndex((x) => x.a.id === id);
  function step(offset: number) {
    const item = sequence[position + offset];
    if (item) {
      route.replace(item.a.id);
      show((n) => Math.max(n, position + offset + 1));
    }
  }
  useEffect(() => {
    if (!id) return;
    const el = pane.current;
    if (el) {
      el.scrollTop = 0;
      el.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    }
  }, [id]);
  const days = Map.groupBy(visible.slice(0, limit), ({ a }) => day(a.date));
  const folders = Map.groupBy(
    [...feeds].sort(
      (a, b) =>
        a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title),
    ),
    (f) => f.folder,
  );
  const unreadCount = articles.filter(
    ({ a, f }) => (!source || source === f) && !a.read,
  ).length;
  const tabList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabList.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [tab, id, manage, adding]);
  function descend() {
    const el = pane.current!;
    last.current = {
      top: el.scrollTop,
      index: Array.from(el.querySelectorAll("button")).indexOf(
        document.activeElement as HTMLButtonElement,
      ),
    };
    tell("");
    el.scrollTop = 0;
    requestAnimationFrame(() => pane.current?.querySelector("button")?.focus());
  }
  function back() {
    if (id) route.replace("");
    setAdding(false);
    setManage("");
    ask(false);
    setFolder("");
    tell("");
    requestAnimationFrame(() => {
      const el = pane.current;
      if (el) {
        const origin = id
          ? el.querySelector<HTMLElement>(`[data-story="${id}"]`)
          : null;
        if (origin) {
          origin.focus({ preventScroll: true });
          el.scrollTop = last.current.top;
          origin.scrollIntoView({ block: "nearest" });
          return;
        }
        el.scrollTop = last.current.top;
        const rows = el.querySelectorAll("button");
        rows[Math.min(rows.length - 1, Math.max(0, last.current.index))]?.focus(
          { preventScroll: true },
        );
      }
    });
  }
  async function update(list: Feed[]) {
    if (!edit || refresh.pending || progress) return;
    let error = "";
    for (const f of list) {
      if (!pane.current) break;
      report(`Refreshing ${f.title}…`);
      const r = await refresh.run((ctx) =>
        edit.sync({ url: f.url, folder: "", add: false }, ctx),
      );
      if (r.kind === "done" && r.value) error = f.title + ": " + r.value;
    }
    report("");
    tell(error);
  }
  async function add() {
    if (!edit || action.pending) return;
    const r = await action.run((ctx) =>
      edit.sync({ url: url.trim(), folder: draftFolder, add: true }, ctx),
    );
    if (r.kind === "done") {
      tell(r.value || "Subscribed.");
      if (!r.value) {
        setUrl("");
        setAdding(false);
        draft("");
        show(50);
        setFolder("");
        chooseTopic("");
        setTab("Unread");
        filter("");
        search("");
      }
    }
  }
  async function change(remove: boolean) {
    if (!edit || !feed || action.pending) return;
    const r = await action.run((ctx) =>
      edit.manage({ url: feed.url, folder, remove }, ctx),
    );
    if (r.kind === "done") back();
  }
  const form = edit && (
    <section className={s.setup}>
      <div className={s.brand}>
        <MenuBookIcon /> Reader
      </div>
      <h1 className={s.title}>
        {feeds.length ? "Add a feed" : "Follow your first feed"}
      </h1>
      <p className={s.hint}>
        Paste a public HTTPS link to an RSS or Atom feed.
      </p>
      <label className={s.field}>
        Feed URL
        <Input
          type="url"
          autoComplete="off"
          placeholder="https://example.org/feed.xml"
          value={url}
          disabled={action.pending}
          onChange={(e) => setUrl(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && url.trim() && !e.nativeEvent.isComposing)
              void add();
          }}
        />
      </label>
      <label className={s.field}>
        Folder (optional)
        <Input
          placeholder="e.g. Design"
          maxLength={60}
          value={draftFolder}
          disabled={action.pending}
          onChange={(e) => draft(e.currentTarget.value)}
        />
      </label>
      <Button
        hierarchy="primary"
        pending={action.pending}
        disabled={!url.trim()}
        onClick={add}
      >
        Subscribe
      </Button>
      <p className={s.hint}>
        Your Pi server will fetch the feed. Everyone in this library can see its URL, articles and reading status. Don’t use
        private links or tokens.
      </p>
    </section>
  );
  function content() {
    if (adding && feeds.length && edit)
      return (
        <>
          <div>
            <Button
              hierarchy="tertiary"
              iconStart={<ArrowBackIcon />}
              disabled={action.pending}
              onClick={back}
            >
              Back to feeds
            </Button>
          </div>
          {form}
        </>
      );
    if (id || manage)
      return (
        <>
          <nav className={s.nav} aria-label={id ? "Article navigation" : "Feed navigation"}>
            <Button
              hierarchy="tertiary"
              iconStart={<ArrowBackIcon />}
              onClick={back}
            >
              {id ? tab : "Feeds"}
            </Button>
            {current && sequence.length > 1 && (
              <div className={s.bar}>
                <IconButton
                  aria-label="Previous article"
                  title="Previous article (K)"
                  disabled={position === 0}
                  onClick={() => step(-1)}
                >
                  <ChevronLeftIcon />
                </IconButton>
                <span className={s.counter}>
                  {position + 1} / {sequence.length}
                </span>
                <IconButton
                  aria-label="Next article"
                  title="Next article (J)"
                  disabled={position >= sequence.length - 1}
                  onClick={() => step(1)}
                >
                  <ChevronRightIcon />
                </IconButton>
              </div>
            )}
          </nav>
          {current ? (
            <>
              <header className={s.mast}>
                <div className={s.byline}>
                  <strong>{current.f.title}</strong>
                  {current.a.author && <span>{current.a.author}</span>}
                  <span>{when(current.a.date)}</span>
                  <span>{duration(current.a.body)}</span>
                </div>
                <h1 tabIndex={-1} className={s.headline}>
                  {current.a.title}
                </h1>
                <div className={s.actions}>
                  {edit && (
                    <div className={s.bar}>
                      <Button
                        hierarchy="tertiary"
                        iconStart={<CheckIcon />}
                        disabled={action.pending}
                        onClick={() =>
                          action.run((ctx) =>
                            edit.mark(
                              { id, saved: false, on: !current.a.read },
                              ctx,
                            ),
                          )
                        }
                      >
                        {current.a.read ? "Mark unread" : "Mark read"}
                      </Button>
                      <Button
                        hierarchy="tertiary"
                        aria-pressed={current.a.saved}
                        disabled={action.pending}
                        onClick={() =>
                          action.run((ctx) =>
                            edit.mark(
                              { id, saved: true, on: !current.a.saved },
                              ctx,
                            ),
                          )
                        }
                      >
                        {current.a.saved ? "Unsave" : "Save"}
                      </Button>
                    </div>
                  )}
                  {current.a.link && (
                    <Link
                      href={current.a.link}
                      title={current.a.link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className={s.original}>
                        Open original <OpenInNewIcon />
                      </span>
                    </Link>
                  )}
                </div>
              </header>
              <article className={s.prose}>
                {current.a.body
                  ? layout(current.a.body).map((block, i) => {
                      if ("rows" in block)
                        return (
                          <div
                            key={i}
                            className={s.scroll}
                            tabIndex={0}
                            role="region"
                            aria-label="Article data"
                          >
                            <table className={s.table}>
                              <thead>
                                <tr>
                                  {block.labels.map((label, j) => (
                                    <th key={j} scope="col">
                                      {label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {block.rows.map((row, k) => (
                                  <tr key={k}>
                                    {row.map((v, j) => (
                                      <td key={j}>{v}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      const { text, heading } = block;
                      if (heading) return <h2 key={i}>{text}</h2>;
                      const pair = /^([^:\n]{1,32}:)\s+(.+)$/.exec(text);
                      return (
                        <p key={i}>
                          {pair ? (
                            <>
                              <strong>{pair[1]}</strong> {pair[2]}
                            </>
                          ) : (
                            text
                          )}
                        </p>
                      );
                    })
                  : "No article text in this feed."}
              </article>
              <div className={s.bar}>
                <Button hierarchy="tertiary" onClick={back}>
                  Back to list
                </Button>
                {sequence[position + 1] && (
                  <Button onClick={() => step(1)}>Next article</Button>
                )}
              </div>
            </>
          ) : feed ? (
            <>
              <h1 className={s.title}>{feed.title}</h1>
              <div>{feed.url}</div>
              <RowNote>
                Checked {when(feed.checked)} · {unread(feed)} unread
              </RowNote>
              {feed.error && <ErrorLine text={feed.error} />}
              {confirm && edit ? (
                <>
                  <RowNote>
                    Remove this subscription and all {feed.stories.length}{" "}
                    articles, including saved items, for everyone in this
                    library?
                  </RowNote>
                  <div className={s.bar}>
                    <Button disabled={action.pending} onClick={() => ask(false)}>Cancel</Button>
                    <Button
                      disabled={action.pending}
                      semantic="negative"
                      onClick={() => change(true)}
                    >
                      Remove subscription
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className={s.bar}>
                    <Button
                      onClick={() => {
                        back();
                        chooseTopic("");
                        filter(feed.url);
                        setTab("All");
                        search("");
                        show(50);
                      }}
                    >
                      Browse articles
                    </Button>
                    {edit && (
                      <Button
                        disabled={!!progress}
                        onClick={() => update([feed])}
                      >
                        Refresh
                      </Button>
                    )}
                  </div>
                  {edit && (
                    <>
                      <Input
                        aria-label="Folder"
                        placeholder="Folder"
                        value={folder}
                        maxLength={60}
                        onChange={(e) => setFolder(e.currentTarget.value)}
                      />
                      <div className={s.bar}>
                        <Button
                          disabled={folder === feed.folder || action.pending}
                          onClick={() => change(false)}
                        >
                          Save folder
                        </Button>
                        <Button onClick={() => ask(true)}>Unsubscribe…</Button>
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <RowNote>No longer available.</RowNote>
          )}
        </>
      );
    if (!feeds.length)
      return edit ? form : <RowNote>No subscriptions yet.</RowNote>;
    return (
      <>
        <header className={s.header}>
          <div className={s.bar}>
            <MenuBookIcon />
            <strong>Reader</strong>
          </div>
          {edit && (
            <Button
              hierarchy="tertiary"
              iconStart={<RefreshIcon />}
              pending={!!progress}
              onClick={() => update(feeds)}
            >
              Refresh all
            </Button>
          )}
        </header>
        <Tabs.Root
          value={tab}
          onValueChange={(v) => {
            setTab(String(v));
            show(50);
            tell("");
          }}
        >
          <div className={s.strip} ref={tabList}>
            <Tabs.List aria-label="Reader">
              {["Unread", "All", "Saved", "Topics", "Feeds"].map((t) => (
                <Tabs.Tab key={t} value={t}>
                  {t}
                  {t === "Unread" && unreadCount > 0 ? (
                    <span className={s.count}> {unreadCount}</span>
                  ) : null}
                </Tabs.Tab>
              ))}
              <Tabs.Indicator />
            </Tabs.List>
          </div>
          {["Unread", "All", "Saved", "Topics", "Feeds"].map((t) => (
            <Tabs.Panel key={t} value={t}>
              {tab === t && (
                <div className={s.panel}>
                  {tab === "Topics" ? (
                    <>
                      <RowHeading>Smart folders</RowHeading>
                      <RowNote>
                        Matches headlines automatically. Articles can appear in
                        several folders.
                      </RowNote>
                      <RowList>
                        {topics.map((t) => {
                          const count = articles.filter((x) =>
                            t.pattern.test(x.a.title),
                          ).length;
                          return (
                            <ChoiceRow
                              Icon={undefined}
                              key={t.name}
                              name={t.name}
                              end={
                                <span className={s.bar}>
                                  {count}
                                  <ChevronRightIcon />
                                </span>
                              }
                              onChoose={() => {
                                filter("");
                                chooseTopic(t.name);
                                search("");
                                show(50);
                                setTab("All");
                              }}
                            />
                          );
                        })}
                      </RowList>
                      <RowHeading>Saved searches</RowHeading>
                      {!savedQueries.length ? (
                        <RowNote>
                          Search your articles, then save a search to track new
                          matches here.
                        </RowNote>
                      ) : (
                        <RowList>
                          {savedQueries.map((q) => (
                            <ChoiceRow
                              Icon={undefined}
                              key={q}
                              name={q}
                              end={<ChevronRightIcon />}
                              onChoose={() => {
                                chooseTopic("");
                                filter("");
                                search(q);
                                show(50);
                                setTab("All");
                              }}
                            />
                          ))}
                        </RowList>
                      )}
                    </>
                  ) : tab === "Feeds" ? (
                    <>
                      {edit && (
                        <div>
                          <Button
                            hierarchy="primary"
                            iconStart={<AddIcon />}
                            onClick={() => {
                              descend();
                              setAdding(true);
                            }}
                          >
                            Add feed
                          </Button>
                        </div>
                      )}
                      {edit && (
                        <RowList>
                          <SwitchRow
                            checked={!!feeds[0]?.background}
                            label="Background refresh"
                            description="Every 30 minutes on the Pi server, even with Reader closed. Applies to all feeds in this library."
                            disabled={action.pending}
                            onChange={(on) =>
                              action.run((ctx) => edit.background({ on }, ctx))
                            }
                          />
                        </RowList>
                      )}
                      {[...folders].map(([name, list]) => (
                        <section key={name}>
                          {(name || folders.size > 1) && (
                            <RowHeading>{name || "Unfiled"}</RowHeading>
                          )}
                          <RowList>
                            {list.map((f) => (
                              <ChoiceRow
                                Icon={undefined}
                                key={f.url}
                                name={f.title}
                                description={`${new URL(f.url).hostname} · ${f.error ? "Refresh failed" : "Checked " + when(f.checked)}`}
                                end={
                                  <span className={s.bar}>
                                    {unread(f)} unread <ChevronRightIcon />
                                  </span>
                                }
                                onChoose={() => {
                                  descend();
                                  setManage(f.url);
                                  setFolder(f.folder);
                                }}
                              />
                            ))}
                          </RowList>
                        </section>
                      ))}
                    </>
                  ) : (
                    <>
                      {topic && (
                        <div className={s.header}>
                          <strong>{topic.name}</strong>
                          <Button
                            hierarchy="tertiary"
                            onClick={() => chooseTopic("")}
                          >
                            All topics
                          </Button>
                        </div>
                      )}
                      {source && (
                        <div className={s.bar}>
                          {source.title}
                          <Button onClick={() => filter("")}>
                            Show all feeds
                          </Button>
                        </div>
                      )}
                      <Search
                        aria-label="Search articles"
                        placeholder="Search articles, authors or folders"
                        value={query}
                        onChange={(e) => {
                          search(e.currentTarget.value);
                          show(50);
                        }}
                      />
                      {edit &&
                        query.trim() &&
                        query.trim().length <= 100 &&
                        (savedQueries.includes(query.trim()) ||
                          savedQueries.length < 20) && (
                          <div className={s.header}>
                            <span className={s.hint}>
                              Shared search · all feeds
                            </span>
                            <Button
                              disabled={action.pending}
                              onClick={() =>
                                action.run((ctx) =>
                                  edit.topic(
                                    {
                                      query: query.trim(),
                                      remove: savedQueries.includes(
                                        query.trim(),
                                      ),
                                    },
                                    ctx,
                                  ),
                                )
                              }
                            >
                              {savedQueries.includes(query.trim())
                                ? "Remove saved search"
                                : "Save search"}
                            </Button>
                          </div>
                        )}
                      {query.trim() && (
                        <div className={s.header}>
                          <span role="status" className={s.hint}>
                            {visible.length}{" "}
                            {visible.length === 1 ? "match" : "matches"} in{" "}
                            {tab}
                          </span>
                          <Button
                            hierarchy="tertiary"
                            onClick={() => search("")}
                          >
                            Clear search
                          </Button>
                        </div>
                      )}
                      {visible.length ? (
                        <>
                          {[...days].map(([date, items]) => (
                            <section key={date}>
                              <RowHeading>
                                {date} · {items.length}
                              </RowHeading>
                              <RowList>
                                {items.map(({ a, f }) => (
                                  <ChoiceRow
                                    Icon={undefined}
                                    key={a.id}
                                    data={{ "data-story": a.id }}
                                    name={
                                      <span
                                        className={a.read ? s.read : s.unread}
                                      >
                                        {a.title}
                                      </span>
                                    }
                                    description={
                                      <>
                                        <span className={s.meta}>
                                          {[
                                            !a.read &&
                                              tab !== "Unread" &&
                                              "Unread",
                                            a.saved &&
                                              tab !== "Saved" &&
                                              "Saved",
                                            feeds.length > 1 && f.title,
                                            a.date
                                              ? new Date(
                                                  a.date,
                                                ).toLocaleTimeString(
                                                  undefined,
                                                  { timeStyle: "short" },
                                                )
                                              : "",
                                            duration(a.body),
                                          ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                        </span>
                                        {(query.trim() || !a.read) && (
                                          <span className={s.preview}>
                                            {excerpt(a.body, query)}
                                          </span>
                                        )}
                                      </>
                                    }
                                    end={<ChevronRightIcon />}
                                    onChoose={() => {
                                      descend();
                                      route.go(a.id);
                                    }}
                                  />
                                ))}
                              </RowList>
                            </section>
                          ))}
                          {visible.length > limit && (
                            <Button onClick={() => show(limit + 50)}>
                              Show more
                            </Button>
                          )}
                        </>
                      ) : (
                        <RowNote>
                          {query
                            ? "No matching articles."
                            : tab === "Unread"
                              ? "You’re caught up."
                              : tab === "Saved"
                                ? "Open an article and choose Save to keep it here."
                                : "No articles here yet."}
                        </RowNote>
                      )}
                    </>
                  )}
                </div>
              )}
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      </>
    );
  }
  return (
    <div
      className={s.pane}
      ref={pane}
      onKeyDown={(e) => {
        if (
          current &&
          !e.altKey &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.nativeEvent.isComposing
        ) {
          if (e.key === "j") step(1);
          if (e.key === "k") step(-1);
        }
        if (
          e.key === "Escape" &&
          (manage || id || (adding && !action.pending))
        ) {
          if (confirm) ask(false);
          else back();
        }
      }}
    >
      <div className={s.page}>
        {progress || notice ? (
          <div role="status">{progress || notice}</div>
        ) : null}
        <ErrorLine text={action.error || refresh.error} />
        {content()}
      </div>
    </div>
  );
}
