# Connector access

Review a session agent's request in chat. This optional plugin works with any one of the eight Oddship connectors (0.2.0 or later). Configure credentials only in the individual connector. For reviewed pushes use a Git connector at version 0.3.0 or later; for direct pushes use 0.4.0 or later.

## Set up

1. Use Pi Roam 1.10 and Node.js 26.15.1 or later in the 26 series. From this folder, with the matching Pi Roam packages available, run `npm install --ignore-scripts`, `npm run check` and `npm test`. Install with `pi-roam plugin install .` and review and apply in Pi Roam. Install a compatible connector separately.
2. As Pi owner, configure the connector in the intended workspace. Use a dedicated service account, **Share a service account**, and **Let agents request session access** instead of standing agent access. Sharing lets participants use the selected operations; check inherited membership. Never share a personal token. Choose a single resource, minimum operations and expiry. Saving contacts the provider to check the account.
3. Ask the agent to use that resource. In chat, check the account, destination, requested operations, reason and duration. Choose a narrower mode if needed. Only the Pi owner can confirm, deny or revoke. A decision sends a follow-up to the requesting conversation. Check status before continuing if notification fails.

## Agent tools

`oddship__access__connectors__access_status` lists requestable services for this session. Use `oddship__access__connectors__request_access` from a human-initiated main conversation with the exact service, scope and operation IDs, for example:

```json
{"service":"GitHub","scope":"team/project","mode":"ask","operations":["summary","comment"],"reason":"Read the project summary and propose a comment"}
```

- `read` (default): selected read operations only.
- `ask`: selected reads and write proposals. Each proposal requires separate owner review in the connector, within five minutes and before session access expires.
- `write`: selected writes can run repeatedly without another prompt. For independent connectors, direct comments require **Allow requests for direct writes** and a separate session decision. Direct pushes require a specific branch instead. A mixed request needs both permissions.

To change a pending request, ask the agent to cancel it. `oddship__access__connectors__cancel_request` takes the original request ID, only in the same main conversation on a human turn. Cancellation closes the old card without a cooldown. A replacement requires a fresh owner decision. Cancellation cannot revoke an approval or clear a denial.

Expand **Request details** to inspect the request ID, connector and selected reads and writes. Opening details does not approve access. **Session access history** records decisions separately from the service activity.

The form starts in the requested mode. It cannot add operations or increase authority. A write-only request cannot be converted to a read grant without requesting a read operation. Unsupported combinations fail closed. Use the connector's own tools after approval, not the access plugin, to work with the service.

## Boundaries

- One pending request or approval per service per session. Pending requests expire after five minutes. Timed approvals last 5, 15 or 60 minutes, capped by the connector expiry. Denial or revocation blocks repeat requests for five minutes. Use **Revoke session access** on the card or revoke the underlying connector. Revocation cannot undo a dispatched operation.
- Approval includes subagents and automation in this session. Anyone who can prompt the session can influence it. Chat readers may see results. Treat reasons and remote content as untrusted; do not include secrets.
- Existing grants, personal links and standing permissions are not converted. The connector checks native Use permission, placement, current account revision, resource, operations, policy and expiry at execution. Uninstalling the broker does not disable unrelated standing access.
- Pending requests, timed approvals and the last 50 events are memory-only. Restarting clears them. Only explicit indefinite push trust is persisted. The underlying connector retains its own local audit. A grant is not evidence that an operation succeeded.

## Git pushes

1. Use GitHub, GitLab or Gitea with a dedicated least-privilege service account that can read repository metadata and write repository contents over HTTPS. The owner must enable session requests and select **summary** and **push**. Managed installations must also allow both operations. No personal links or standing grants.
2. Start a coding session in the root of a trusted local checkout on This device. Only enable this on a trusted host with system Git, POSIX shell and executable temporary storage. The session needs Work on This device. Use a regular SHA-1 checkout, not a linked worktree, shallow clone, alternate object store or repository with custom hooks or config includes. The only supported pre-push hook is the exact release gate below.
3. Request `{"service":"GitHub","scope":"team/project","mode":"ask","operations":["summary","push"],"reason":"Publish the reviewed commit"}`. **Allow with review** only enables proposals. The agent calls the selected connector’s `push` tool with `branch` (short branch name) and `commit` (full 40-character lowercase HEAD SHA). GitLab also accepts numeric project scopes. The target comes from the grant, not the checkout’s remotes.
4. Use the GitHub push card in chat or open the connector in the requesting session. Before choosing **Approve and push**, verify the account, checkout folder, destination, branch, old tip and new commit. Inspect all outgoing commits, files, messages and author metadata locally. A new branch can publish the entire reachable history. CI and deployments may run. Review details including the folder path are stored locally outside the vault. Denial consumes the proposal; a new proposal needs a fresh decision.
5. Only branch creation and fast-forwards are allowed. No force, tags, deletes, arbitrary local hooks or automatic retries. The old tip must be available locally. A pending review expires after at most five minutes and cannot outlast the session grant. The connector reads back the remote tip. After any error, verify the branch independently before retrying; revocation cannot undo a sent push.

### Scoped release gate (0.3.1+)

Git uses the connector’s token. No provider CLI or separate Git login is required. For a repository with a release lock, the release operator can configure a **single-update** gate after review, if repository policy permits. Never disable or replace required checks to get around a refusal. Run all required checks on each outgoing commit before arming the gate.

From a trusted copy of this plugin, generate the gate text with `releaseGate(url, { branch, commit }, before)` exported by `git.ts`. Use the exact HTTPS clone URL ending in `.git`, short branch, approved full HEAD SHA and independently verified old SHA (40 zeros for creation). The operator installs those exact bytes as executable `.git/hooks/pre-push` for the approved release and restores the usual lock immediately afterwards, including on failure. The connector never edits the checkout hook. A gate does not grant session access.

The transport checks the gate byte for byte, then runs the matching trusted template in isolation against Git’s actual advertised update. A different target, changed tip, extra ref, symlink, unknown hook or custom hook path blocks the push. Repositories requiring other hooks must use their normal release process.

### Direct pushes

Leave **Direct push branch** blank for review per push. For a trusted independent connector, set a single short branch name when saving access. This checks and pins the repository. Use `access_status` to check `pushBranch` (the `direct` flag concerns comments). Request `summary` and `push` in `write` mode only at the owner’s explicit direction. Check the branch, checkout, account and destination before choosing **Allow direct pushes** for 5, 15 or 60 minutes. The owner can narrow the mode or revoke it. No further prompt appears for matching pushes, including from subagents or automation. Commits may publish secrets or trigger deployments. A changed checkout path, repository ID, branch or permission blocks dispatch. No force, tag updates or deletion.

### Trust indefinitely

For a GitHub connection without a configured expiry and with a pinned direct branch (including `main`), request **only** `summary` and `push` in `write` mode. In the inline access card select **Duration → Trust indefinitely**, then **Trust indefinitely and allow pushes**. The default remains 15 minutes. The default **This session** includes subagents and automation, not other sessions. Revoke on the same card or disconnect the account. The GitHub token can still expire.

For a connection configured directly on a coding project, select **Scope → This project**, then **Trust project and allow pushes**. All current and future sessions directly in that project, including automation, can use the grant after `access_status` if their connector, branch and checkout match. A local session approval takes precedence while active. Removing the requesting session does not revoke project trust. Use **Revoke project access** on the approval card or expand an access status result to manage it. Separate session approvals are unaffected.

This owner decision stores the binding, account, repository, branch, checkout path, operation IDs and ticket ID locally, not the credential or request text. After restart the card or `access_status` restores the grant (`active.expires: 0`). It cannot transfer to a replacement connection. Removing a session deletes its session-only approval. Uninstalling the plugin is not revocation.

### Host adapters

Trusted server plugins can use the in-process `oddship-session-access` command’s `gitVersion: 2` interface to route authorized account operations through this same transport. The adapter must validate its own approval, account, scope and policy, supply authenticated metadata and a pinned destination, and recheck authorization at dispatch. This contract does not grant credentials, approve a request or expose push over the command socket. A missing or incompatible transport must fail closed.

## Verification

`npm test` runs state checks and local bare-repository tests. In this checkout run `npm run test:push -- GitHub` (also `GitLab` and `Gitea`) for isolated session approval and local Git delivery with mocked provider HTTP. In the multi-plugin checkout, run `npm test -- --integration` to exercise a real test server with a synthetic GitHub connector. For the browser workflow, set `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN` and run `node --import @earendil-works/pi-roam/v1/testing/register browser.mjs`. Append `--push` for the reviewed Git request card or `--direct` for its branch-scoped alternative. Use `npm run test:push -- GitHub --forever` for persistence and revocation across server restarts. Use `--project` instead of `--forever` for cross-session inheritance and revocation, or append `--project` to the browser workflow. The `test:push` script also accepts `--direct` after the service name. Tests use a temporary vault and mock provider responses.
