# Connector access

Review a session agent's request in chat. This optional plugin works with any one of the eight Oddship connectors (0.2.0 or later). It needs no dashboard, provider credentials or central service.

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
- `write`: selected writes can run repeatedly without another prompt. Only available for independent, non-managed connectors with **Allow requests for direct writes** explicitly enabled. It still needs a separate **Allow direct writes** decision for this session. Sensitive operations retain individual review.

The form starts in the requested mode. It cannot add operations or increase authority. A write-only request cannot be converted to a read grant without requesting a read operation. Unsupported combinations fail closed. Use the connector's own tools after approval, not the access plugin, to work with the service.

## Boundaries

- One pending request or approval per service per session. Pending requests expire after five minutes. Approvals last 5, 15 or 60 minutes, capped by the connector expiry. Denial or revocation blocks repeat requests for five minutes. Use **Revoke session access** on the card or revoke the underlying connector. Revocation cannot undo a dispatched operation.
- Approval includes subagents and automation in this session. Anyone who can prompt the session can influence it. Chat readers may see results. Treat reasons and remote content as untrusted; do not include secrets.
- Existing grants, personal links and standing permissions are not converted. The connector checks native Use permission, placement, current account revision, resource, operations, policy and expiry at execution. Uninstalling the broker does not disable unrelated standing access.
- Session tickets and the last 50 decisions and events are server-memory only. Restarting clears them; existing chat cards cannot recreate grants. The underlying connector retains its own local audit. A grant is not evidence that an operation succeeded.

## Verification

`npm test` runs state checks. In the multi-plugin checkout, run `npm test -- --integration` to exercise a real test server with a synthetic GitHub connector. For the browser workflow, set `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN` and run `node --import @earendil-works/pi-roam/v1/testing/register browser.mjs`. Tests use a temporary vault and mock provider responses.
