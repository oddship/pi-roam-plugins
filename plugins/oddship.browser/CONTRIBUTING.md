# Testing Oddship Browser

Follow the [repository contribution rules](../../CONTRIBUTING.md). In this directory on Node 26.15.1+:

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:page
/usr/bin/python3 -B -m unittest discover -s prototype
```

These checks use Pi test hosts, scripted streams, DOM stand-ins and no real Chrome. The Python tests are for the preliminary design only.

- `npm run test:chromium` is the separate upstream-derived engine/clipboard suite, for an unprivileged disposable Linux user with Playwright's matching Chromium already installed and sandbox enabled. It uses synthetic loopback sites. It does not exercise the service boundary.
- `npm run test:sandbox` is **opt-in** only after [operator review and deployment](README.md) on a disposable root-hosted test machine. This launches real transient services. The fixture checks agent/viewer interaction, VP9, pause and session storage separation. A second test uses Pi's test server and scripted model for code-mode tools and JPEG output. It does not install a plugin into a live Pi. Run only trusted immutable code as root. No host configuration changes are performed by the tests.

Do not treat mock or page checks as evidence of renderer sandboxing. The earlier networked full-UI end-to-end harness does not apply to the offline fixture.

### Private form integration checks

Run **only** on disposable, independently reviewed test machines under the respective gates above, not against a live Pi. From the plugin directory, select just the offline checks:

- Unprivileged Linux user with matching Playwright Chromium: `node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 test/rehearsal.chromium.ts`. Checks browser cookie flags, DOM invisibility, native encoded POST and deletion. The test removes its own profile; this does not prove service cleanup.
- Approved sandbox test host with matching immutable worker and server, systemd PrivateTmp backed by `/tmp` and cgroup v2 under `system.slice`: `node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 test/rehearsal.sandbox.ts`. Uses synthetic Pi principals, production scope/owner checks and lease manager with the actual isolated worker. Checks denied polling, typing and ending, completion via the fixed success title, no Web queries, stale handle denial and disappearance of the observed private profile, temporary directory and service cgroup after End. No shared worker or broker is needed. A different host layout is a failed prerequisite, not a cleanup pass.

- Owner site integration on the reviewed disposable Linux host described above with `/usr/bin/openssl`, matching runtime and Playwright: `node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 test/private.sandbox.ts test/site-access.sandbox.ts`. Use the default local build. The first test binds the checkout read-only inside two transient private services. It checks VP9 frame delivery, denial of agent/foreign viewers, link and history navigation, typing, checkbox, select, cookie-bound POST, rotation on 303, deletion, stale handle and unit cleanup. The second runs the real contract on a disposable Pi test server; only its temporary runtime path and launch staging are adapted. It creates markers only in temporary test storage. It removes a test person's owner flag while a lease is live, checks denial, observes profile, PrivateTmp and cgroup disappearance, then restores ownership and checks the old lease remains dead. No live installation, public traffic, real accounts or credentials. Pane tests use DOM stand-ins, not a live viewer check.

## Owner CONNECT integration (opt-in public reads)

On an approved isolated Linux test host with the prerequisites in SECURITY, including the reviewed `/opt/oddship-browser/example-filter`, run `node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=75000 test/browse.live.ts` from a reviewed build. This is intentionally outside the default suites. A disposable Pi test server and temporary read-only worker mount exercise the actual owner RPCs and two transient services. This makes real public visits to example.org and www.iana.org (including a link at the 390px layout; the live page may change). Chrome may fetch subresources and make background requests. The script/cookie/POST check uses a synthetic route inserted only into the disposable worker copy; no form is sent to a public service. The test checks owner separation, revocation, stale lease denial, profile and unit cleanup. No installation, user data or host network changes.
