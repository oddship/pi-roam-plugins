# LogChef

Scope: Team ID/source ID. Supply your trusted HTTPS origin.

- **summary** · Read — Source metadata and connection status
- **schema** · Read — Column names and types
- **count** · Sensitive read — Count logs in the last 15 minutes, optionally matching text in msg

Use the numeric team and source IDs, separated by `/`. A count can reveal whether a matching event occurred. Do not include secrets in filters. Token-based grants use a generic account label instead of publishing the email.

## Install

Use Pi Roam 1.10 with Pi Secrets and the harness enabled, Node.js 26.15.1 or later in the 26 series, and the matching Pi Roam packages. If they are unavailable from npm, follow Pi Roam’s **Writing plugins** guide to prepare local release packages first. With Pi Roam running, from this repository’s root:

```sh
cd plugins/oddship.logchef
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin install .
```

Review and apply the plugin in Pi Roam. No other connector is required. The tests use synthetic data, not your service account.

## Connect one resource

1. As Pi owner, open **Settings → Things** in the intended workspace. Create this connector under **Agent tools**, then open its settings.
2. Verify the HTTPS origin before entering a least-privilege token. Use the origin only, with no path or trailing slash. Restrict server egress independently. Saving contacts the service to check identity, not resource access or account type.
3. Select the scope, operations and expiry. Save, open the connector and run **summary**. Leave unused fields blank. Tokens are stored through Pi Secrets.

## Optional session requests

With **Connector access** (`oddship.access`), a shared service account can enable **Let agents request session access** instead of standing agent access. This reveals scope and operation names to eligible session agents. The owner must approve each session. Approvals include automation and subagents, expire within an hour and can be revoked in chat. Existing grants do not opt in automatically.

## Who can use it?

- Personal access is owner-only. To share, use a dedicated service account and check Pi’s inherited membership and groups. Viewers can see shared grant metadata. Participants with Use permission can run selected operations. Configure at the original placement; moving requires reconfiguration.
- Session agents need separate opt-in and Use permission. Automation can run too. Anyone who can prompt a session can influence its agent. Transcript readers can see results. Treat remote content as untrusted.
- Only the Pi owner can configure or revoke. Disconnect before uninstalling and revoke the token at the provider too. Revocation cannot recall dispatched operations or erase earlier results.

## Read-only access

This connector cannot modify the service. Enabling a read authorizes each eligible caller to run it without another owner prompt. This also applies to sensitive reads where offered. Start with **summary** only.

## Results and activity

Completed calls show a summary and a resource or service link when available. Links are constructed locally; opening one takes you to the service. Agent results retain the original `result` plus optional `summary` and `links`.

The owner can expand **Activity** to inspect the latest 200 events by time, operation, resource, actor, workspace and reference. New events exclude input and response bodies. Earlier audit lines remain separate. If an operation changes its declared permissions, access is suspended. Review the current operations in Settings and save a new grant before resuming.

## Optional policy

A trusted host plugin can narrow the origin, scope and operations via `policyInfo` in `kit/registry.ts`. A policy cannot grant access. Conflicting or invalid policies block use. Changes suspend an existing managed grant until its policy matches again. Revoke before switching to independent use.

If offered, **Use saved account** links a compatible personal account for owner reads only. It does not copy the token, support sharing or enable agents. Revoking the link leaves the original account intact.

[MIT License](../../LICENSE) · [Changelog](CHANGELOG.md)
