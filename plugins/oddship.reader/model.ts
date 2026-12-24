export interface Story {
  id: string;
  title: string;
  date: number;
  body: string;
  link: string;
  author: string;
  read: boolean;
  saved: boolean;
}
export interface Feed {
  background?: boolean;
  topics?: string[];
  url: string;
  title: string;
  folder: string;
  checked: number;
  error: string;
  stories: Story[];
}
export function decode(raw: string): Feed[] {
  return JSON.parse(raw);
}
export function merge(old: Story[], latest: Story[]) {
  const items = new Map([...latest, ...old].map((s) => [s.id, s]));
  for (const s of latest) {
    const prior = items.get(s.id);
    items.set(
      s.id,
      prior
        ? {
            ...s,
            read: prior.read,
            saved: prior.saved,
            date: s.date || prior.date,
          }
        : s,
    );
  }
  let count = 0;
  return [...items.values()]
    .sort((a, b) => b.date - a.date)
    .filter((s) => s.saved || count++ < 60);
}

export function timeline(feeds: Feed[]) {
  return feeds
    .flatMap((f) => f.stories.map((a) => ({ f, a })))
    .sort((x, y) => y.a.date - x.a.date);
}
export function matches(a: Story, f: Feed, query: string) {
  const q = query.trim().toLowerCase();
  return (
    !q ||
    [a.title, a.author, f.title, f.folder, a.body].some((v) =>
      v.toLowerCase().includes(q),
    )
  );
}
export function browse(
  feeds: Feed[],
  opts: {
    query?: string;
    unread?: boolean;
    saved?: boolean;
    offset?: number;
    limit?: number;
  },
) {
  const rows = timeline(feeds).filter(
    ({ a, f }) =>
      (!opts.unread || !a.read) &&
      (!opts.saved || a.saved) &&
      matches(a, f, opts.query ?? ""),
  );
  const start = opts.offset ?? 0;
  return {
    subscriptions: feeds.length,
    failed: feeds.filter((f) => f.error).length,
    total: rows.length,
    articles: rows.slice(start, start + (opts.limit ?? 10)).map(({ a, f }) => ({
      id: a.id,
      title: a.title,
      source: f.title,
      author: a.author,
      folder: f.folder,
      read: a.read,
      saved: a.saved,
      published: a.date ? new Date(a.date).toISOString() : "",
      characters: a.body.length,
    })),
  };
}

const headings =
  /^(summary|key points|details|overview|updates|important dates|impact assessment|highlights|conclusion|background|next steps|references|key takeaways):?$/i;
export function paragraphs(body: string) {
  return body
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text) => ({ text, heading: headings.test(text) }));
}
export function excerpt(body: string, query: string) {
  const lines = paragraphs(body);
  const q = query.toLowerCase().trim();
  const text = lines.find(
    (x) => !x.heading && x.text.toLowerCase().includes(q),
  )?.text;
  if (!text) return "";
  const start = Math.max(0, text.toLowerCase().indexOf(q) - 28);
  return (
    (start ? "…" : "") +
    text.slice(start, start + 155) +
    (text.length > start + 155 ? "…" : "")
  );
}

// Only turn runs with identical field labels into tables. Otherwise keep the publisher's words.
function record(text: string) {
  const pairs = text
    .split(/\s*\|\s*/)
    .map((v) => /^([^:]{1,32}):\s*(.+)$/.exec(v));
  if (pairs.length < 2 || pairs.length > 8 || pairs.some((p) => !p)) return;
  return {
    labels: pairs.map((p) => p![1].trim()),
    values: pairs.map((p) => p![2]),
  };
}
export function layout(body: string) {
  const lines = paragraphs(body);
  const blocks: (
    | { text: string; heading: boolean }
    | { labels: string[]; rows: string[][] }
  )[] = [];
  for (let i = 0; i < lines.length; i++) {
    const first = record(lines[i].text);
    if (first) {
      const rows = [first.values];
      while (i + 1 < lines.length) {
        const next = record(lines[i + 1].text);
        if (
          !next ||
          JSON.stringify(next.labels) !== JSON.stringify(first.labels)
        )
          break;
        rows.push(next.values);
        i++;
      }
      if (rows.length > 1) {
        blocks.push({ labels: first.labels, rows });
        continue;
      }
    }
    blocks.push(lines[i]);
  }
  return blocks;
}
export const topics = [
  { name: "Announcements", pattern: /\b(announcements?|introducing|launch(es)?)\b/i },
  { name: "Events", pattern: /\b(events?|meetups?|conferences?|workshops?)\b/i },
  { name: "Guides", pattern: /\b(guides?|tutorials?|how to)\b/i },
  { name: "Releases", pattern: /\b(releases?|updates?|changelog)\b/i },
  { name: "Deadlines", pattern: /\b(extension|closing date|deadline|due date)\b/i },
];
