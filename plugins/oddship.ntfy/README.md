# ntfy

Administrators can review proposals directly in the chat card. Ask for the topic by alias to reopen its editor. Copy the name into ntfy, select delivery options and approve. The card reads live settings under the viewer’s own permissions; generated URLs and tokens are not tool results.

Manage named notification destinations in **Global → Settings → ntfy notifications**. Each applies to all sessions inheriting the setting. No notification is sent on save.

1. Enter a short alias such as `deployments` (lowercase letters, digits, hyphens or underscores; start with a letter).
2. Enter a full HTTPS topic URL, or choose **Generate topic**. This previews a random 192-bit topic on ntfy.sh. To generate under a custom HTTPS server or prefix, enter it with a trailing slash. Otherwise the final path segment is replaced.
3. Subscribe in ntfy using the URL. Optionally enter a publish token (no `Bearer` prefix). With no token the request omits Authorization. **Anyone who knows a public topic can read or send messages.** Random names and publish tokens are not read access control.
4. Choose automatic delivery, agent sends, both, or neither to pause. Save. Use **Edit** to change the URL or permissions; aliases are fixed. Blank token keeps the existing credential on an unchanged URL. Enter a new token to move an authenticated destination. Remove and recreate to switch to anonymous publishing.

**Automatic** is silent unless the main agent marks a substantive task `done` or `needs_input` using `oddship__ntfy__settings__outcome` immediately before its final answer. The agent judges the full task, not individual steps or keywords. The committed answer sends the session name and a short first-line preview. No mark, no answer alert. A new tool round clears premature marks. Subagent responses are not published; the main agent may mark the overall result after delegated work. A terminal run error on a person’s request gets a generic review notice, except stop, reset or nothing to answer. Delivery and agent judgment are best effort.

**Allow agents to send** permits a short alert with the session name as title. The prompt tells the main agent when to use notifications, avoid duplicates and keep sensitive data out. In code mode, `oddship__ntfy__settings__list` returns aliases and permissions only. `oddship__ntfy__settings__propose` takes an alias and optional URL; omit the URL for a random topic generated privately on the server. Review and approve it in Settings. Pending topics cannot receive messages. `oddship__ntfy__settings__send` accepts an opted-in alias and one-line message, never a URL. Up to 32 entries including up to five pending proposals.

URLs are stored in the settings thing; the plugin only exposes them to human administrators. Token bytes are held by Pi Secrets and read server-side. Redirects are rejected. Existing oddship.ntfy single-topic configurations migrate to the `default` alias, automatic only. A differently named plugin such as local.ntfy has independent storage.

Development: `npm install`, `npm run check`, `npm test`. Tests use simulated model replies and intercepted HTTP; no ntfy account needed.

Tap a notification to open the originating session in its default app, without forcing a standalone transcript view. The server attaches an ntfy Click link when Pi has a public HTTPS page base (Radius relay or configured host). This shares the base and session ID with the topic; it does not grant access. Sign-in may be necessary. Without a usable address, delivery continues without a link. `oddship__ntfy__settings__status` checks availability without returning the URL. Agent instructions favor short outcome-first previews, distinguish time-sensitive alerts from routine replies and discourage duplicates.


### Quiet sessions

Ask for **notification preferences** in a session (`oddship__ntfy__settings__preferences`) for the administrator-only mute and cooldown card. Customized sessions also appear in Global Settings. Muting disables both direct and automatic posts for that session. No time gap is required by default; set an optional per-session cooldown. A direct alert suppresses the automatic notification for that run. Repeated normalized previews in a session are suppressed for ten minutes. Across sessions, three events per rolling minute are allowed (one automatic event may reach several topics). Limits also apply to failures and input requests. Suppressed events are dropped, not queued. Attempts reserve a slot before delivery. Rules persist; in-memory counters reset when the plugin reloads or the server restarts.
