# Oddship Browser

**Public-web Linux prototype, not a production browser.** `oddship.browser` lets an authorized person and agent work on the same Chrome tab in Pi Roam. It requires a separately reviewed worker deployment. Without it the plugin refuses to open Chrome. No host loopback, remote machine, file transfer, profile import, browser installer or personal login is supported.

## Private browser (owner only)

**Browser → Private browser → Start private browsing** opens a fresh, separate Chrome tab. Enter a public domain or HTTPS URL and press **Go**. Tap links, drag to scroll, pinch to zoom, or focus a field and choose **Keyboard** on a phone. Back, Forward and Reload apply to this tab only. The shared session and its Pause Pi setting are unchanged. Shared **Stop Web** does not block this separately authorized connection. **End private browsing** discards the lease; hiding the pane requests the same. Hard limit: 20 minutes, including startup.

This mode supports scripts, native temporary cookies and forms, including POST and redirects. Sites see this host’s public connection. Only the initiating owner can use the lease via Browser. It is not private from the trusted host or privileged local code. Never enter credentials, secrets or personal data. One tab, no clipboard bridge, file transfer, service workers or popup workflow. The remote browser uses a responsive viewport, not a phone user agent. Public DNS names on port 443 over IPv4 only. Some sites may not work. See the [security boundary](SECURITY.md#private-browser-contract-v6).

## Shared browsing

Enter a public HTTPS address. On a provisioned host Web starts on by default. This lets **all tabs, people and agents in this session** load public pages. **Stop Web** cancels pending requests and blocks new ones. It does not erase pages, undo requests or clear storage. **Pause Pi** separately blocks the agent's browser tools, not page traffic. Closing the pane does not revoke Web. Stop Web persists across worker loss and server restarts until a person clicks **Enable Web**. The previous offline-only release kept no saved preferences.

Designed for simple public pages. HTTPS GET only, DNS names on port 443, public IPv4, no forwarded browser cookies, credentials or form bodies. Heavy pages, redirects, logins and interactive apps may fail. Never enter secrets. Use Stop Web for offline fixture testing.

## Trying the fixture on a provisioned test host

Open the Browser pane or ask the agent to open `https://fixture.invalid/`. Playwright fulfills this address from a fixed HTML string **inside** the worker. Use synthetic data only. Check that typing, clicking and **Pause Pi** work in the live pane. A viewer needs VP9 WebCodecs support. In code mode:

```js
await tools.oddship__browser__tools__navigate({url: "https://fixture.invalid/"});
await tools.oddship__browser__tools__fill({selector:"#name", text:"Example"});
text(await tools.oddship__browser__tools__read({}));
```

The server checks session membership and machine rights on every request. Only This device is supported. A person able to message the session and its agents share its site storage and temporary Chrome profile. Conversations have separate tabs but **are not security boundaries**. Pause blocks browser tools across the session, not other tools or people. Screenshots, annotations and results can persist in chat. Treat page content as untrusted; `evaluate` executes arbitrary JavaScript in the page.

## Owner rehearsal, private site and read-only public check

On a reviewed test host a signed-in Pi owner can expand **Connection tests** under **Private browser**, then **Load example.org** for the public check or **Start offline rehearsal** for the local form. Enter only a sample word, choose a color and click **Start**. The built-in form checks a synthetic session cookie and displays **Done** without echoing the word. **End rehearsal** removes the viewer; choose **Start again** to return to the test list or **Back to shared browser** to leave. The shared browser keeps running unchanged. Pause Pi is **not** a privacy switch. This is not a trusted login screen; never enter credentials, codes, private URLs or personal data in either pane.

**Open https://private.invalid** starts the separate, gated HTTPS site test (not a public DNS address). Choose **Choose a badge**, enter `Sample`, toggle Border, choose Green and submit. Expect **HTTPS test complete** after the server checks the form and cookies. Try Back, Forward and Reload before submitting. Use **End site** to discard that profile. Test input only. This fixed test cannot send forms off-host. A separately reviewed build can target one consented public test origin; see [site limits](SECURITY.md#owner-site-contract-v5).

**Load example.org** explicitly authorizes one real public GET to `https://example.org/` from this host, even if shared Web is stopped. Look for “This domain is for use in documentation examples”. Read only: links and typing are disabled. Choose **End HTTPS test**, then **Back to shared browser**. TLS is verified at the isolated broker, not by Chrome. No form or login. The offline rehearsal remains local.

**Owner-only viewer:** [Private display](docs/x11.md) supports a one-shot terminal attachment to the already-approved skill browser or a separate inherited offline fixture. Neither mode activates the skill. The [mobile login candidate](docs/mobile.md) is separate, uninstalled and requires explicit review and approval.

The host renders the warning and controls outside the streamed pixels. A separate disposable sandbox opens only the chosen page; shared browser tools, viewers and profiles never join it through the plugin. These connection tests have no URL entry, clipboard bridge, annotation, tool or feedback controls. End explicitly rather than relying on hiding the pane. Five-minute server limit. Requires matching Browser contract v6 server and clients. See [security boundary and next test](SECURITY.md#owner-rehearsal).

## Deployment gate (operator only)

Do **not** run privileged commands from an editable checkout. Use a disposable Linux host, systemd 255+ with all requested directives supported, and explicit operator approval for transient DynamicUser services. The root-hosted Pi server is trusted. This does not require persistent OS accounts, sudo helpers, DevTools ports or a desktop login.

1. Review `sandbox.ts`, `isolated.ts`, all worker dependencies and the service properties. Require a root-owned distribution Chrome at `/opt/google/chrome/chrome`, Chrome-compatible unprivileged user namespaces and a working renderer sandbox. Do not relax AppArmor, namespace or sandbox policy to get a pass.
2. Separately stage a trusted, root-owned, non-writable `/opt/oddship-browser` tree (including parents and dependencies, no symlinks to writable locations). It needs a regular Node 26.15.1+ executable named `node`, the matching `package.json`, `isolated.ts`, `example-policy.ts`, `private-policy.ts`, `rehearsal-route.ts`, `pipe.ts`, `web-route.ts`, `broker.ts`, `public-https.ts`, `denied.ts`, `engine.ts`, `browser-page.ts`, `tab-store.ts`, `turns.ts`, `video.ts`, `keys.ts`, `copied.ts` and `pasted.ts`, plus the locked Playwright and playwright-core packages under `node_modules`. Build dependencies without lifecycle scripts in a disposable build area; do not copy credentials, Pi data or a home directory. Type-only imports are stripped by Node. A Node binary under `/root` cannot serve this purpose.
3. Default: headless Chrome. A root-managed `graphical` marker in that directory selects headed Chrome on private `/usr/bin/Xvfb`, never the host display. The pane still streams the tab, not a desktop. After review only, a root-owned regular `enabled` marker there opts the host into launch. Removing it prevents new launches, not existing ones.
4. Before use, run the opt-in fixture suite from a reviewed, immutable build on that host. Verify UID/group/capabilities, service and renderer sandbox status, separate network/IPC and temporary namespaces, forbidden host access, inherited descriptors, no debugging listener, and complete process/profile cleanup after normal and abrupt disconnects. Repeat in graphical mode. A green test alone cannot prove containment.

5. For Web, review [the network boundary](SECURITY.md). Require a matching server and worker, a root-only 0700 `/var/lib/oddship-browser` directory for hashed offline markers, and a root-owned regular `web-v2` marker without group/other writes in the worker tree. Without that marker new workers are offline. Do **not** create the legacy `web-enabled` marker. The reviewed deployment uses the public `eth0` uplink and provider IPv4 resolvers `185.12.64.1` and `185.12.64.2`; review and adapt these in the broker and service policy before deploying elsewhere. Verify cgroup BPF support and effective service filters. No persistent server or proxy port is needed.

6. Private browsing additionally requires a matching contract v6 server, worker and page build, the reviewed `example-filter` binary described in SECURITY, `browse-worker.ts`, `browse-policy.ts`, `connect-proxy.ts`, `connect-broker.ts`, `tunnel.ts`, and a separate root-controlled `connect-v1` marker (not shipped). It uses headless Chrome even on a graphical installation. No host proxy or changes to host networking. Verify with the disposable integration check in CONTRIBUTING first. Stage the complete matched runtime and retain the prior plugin and runtime together for rollback. Apply only with no active sessions or unrelated pending changes; reloading the server disconnects workers. Removing `connect-v1` prevents new leases but does not terminate active ones.

Each shared session gets one transient browser service (plus a lazy, nonroot 256 MiB Web broker on its own pipes) with a fresh temporary home and a Playwright-controlled sandboxed Chrome over private pipes. Only size-limited requests and responses cross into Pi. No project folder or host environment is forwarded. Four active workers per pool, 16 pending operations per worker, 8 MiB per packet, 60 s request timeout, 1 GiB and one hour per service. The browser idles out after 30 minutes; the worker's temporary data lasts at most its unit lifetime under normal systemd cleanup. On versions with WorkspaceChanges, archive/removal disconnects the session. Closing the server also closes pipes. Worker loss resets tabs and storage; pause survives worker loss. After a server/plugin reload, pre-existing sessions start paused: choose **Resume** to allow shared browser tools again.

See [security limits](SECURITY.md), [testing](CONTRIBUTING.md) and [the preliminary probe](prototype/README.md).

## Attribution

Forked from [badlogic/pi-roam-browser at 42c22cd](https://github.com/badlogic/pi-roam-browser/tree/42c22cdbfda2c8a7c46e4cb21222b6af46a193ef), based on [Roland Kákonyi’s Pi Roam Browser](https://github.com/rolandkakonyi/pi-roam-browser). Original MIT notice retained in [LICENSE](LICENSE). Oddship uses a distinct plugin ID and does not migrate upstream profiles or settings.
