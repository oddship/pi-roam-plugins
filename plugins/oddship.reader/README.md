# Reader

Follow RSS and Atom feeds in Pi Roam. Each Reader has its own inbox. Create one in a private place for yourself or share one with a group that wants the same reading list.

## Install

Use Pi Roam 1.10 and Node.js 26.15.1 or later in the 26 series. From the repository root, with Pi Roam running:

```sh
cd plugins/oddship.reader
npm install --ignore-scripts
pi-roam plugin install .
```

This assumes the matching Pi Roam packages are available to npm. If not, follow **Before Pi Roam is on npm** in the Pi Roam plugin guide to configure the matching local release tarballs and dependency overrides before installing. Review and apply the plugin in Pi Roam, then create a **Reader** in your chosen place.

## Try it

1. Paste a direct, public HTTPS feed URL and choose **Subscribe**. An optional folder groups related feeds.
2. Open a headline in **Unread**. Use **J** and **K** for next and previous, or **Escape** to return. Opening an article does not mark it read. **Open original** leaves Reader and opens the publisher’s site.
3. Search by headline, author, text, feed or folder. Choose **Save search** to find that query under **Topics**. Built-in topics match headline keywords.
4. Open **Feeds** to refresh, change folders or unsubscribe. Removing a subscription deletes its articles, including saved items, for everyone. Removing the last feed also resets saved searches and refresh settings.

Reader displays the text supplied by the publisher. An article may contain only an excerpt.

## Access and privacy

- **Viewers** see all feed URLs, folder names, article text, saved searches and reading activity. Read and saved status are shared, not personal.
- **Human editors** can change the library for everyone and cause outbound requests from the Pi server. Give edit access only to trusted people. Never use secret subscription links or tokens.
- **Agents** can create an empty Reader where permitted. With read access they can search and read cached articles without contacting the publisher or changing reading status. Mention the Reader and ask “What did I miss today?” Treat publisher text and links as untrusted data.
- **Background refresh** is off by default. Enable it under **Feeds** to refresh all subscriptions about every 30 minutes while Pi is running, even with Reader closed.

## Limits

Reader accepts UTF-8 XML over HTTPS on port 443, with a DNS name resolving to public IPv4. It rejects credentials in feed URLs and XML document type declarations. Fetches allow up to four redirects and 2 MB per response. Use an outbound firewall to enforce your network policy.

Each library supports 50 feeds and 20 saved searches. Reader retains up to 60 recent unsaved articles per feed plus saved articles. Article text is capped at 12,000 characters. A refresh that would push the shared JSON value over four million characters fails; remove a feed to free space.

## Development

Run `npm run check` for TypeScript and Pi Roam plugin checks. Run `npm test` for parser, filtering, destination policy and isolated Pi Roam server tests. These tests use synthetic data and mock feed retrieval, not live publishers.
