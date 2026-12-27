# GitHub

Scope: Repository (owner/name). Destination: https://api.github.com.

- **summary** · Read — Repository metadata
- **issues** · Read — List issues including pull requests, or read one by number
- **pull-requests** · Read — List pull requests or read one by number
- **pull-files** · Read — Changed filenames and counts by pull request number (no patches)
- **reviews** · Read — Review states by pull request number
- **comments** · Read — List conversation comments by issue or pull request number
- **comment** · Owner approval — Post a conversation comment by issue or pull request number
- **workflows** · Read — Workflow run status by page, without logs or artifacts

Use a token limited to the selected repository. Pull request files show names and counts, not patches.

## Git push

With [Connector access 0.3.0](../oddship.access/#git-pushes), enable **Let agents request session access** on a shared service account and select **summary** and **push**. The token needs repository write permission. Use a trusted local checkout and request both operations in `ask` mode. Each proposal needs separate owner approval in the session connector by default. For direct pushes, explicitly set **Direct push branch** on an independent connector and authorize that branch in a `write` session. This permits repeated pushes without another prompt until expiry or revocation. Direct comment permissions never authorize a push. Review the full outgoing history before publishing. No force, tags or deletes.

## Install

Use Pi Roam 1.10 with Pi Secrets and the harness enabled, Node.js 26.15.1 or later in the 26 series, and the matching Pi Roam packages. If they are unavailable from npm, follow Pi Roam’s **Writing plugins** guide to prepare local release packages first. With Pi Roam running, from this repository’s root:

```sh
cd plugins/oddship.github
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin install .
```

Review and apply the plugin in Pi Roam. No other connector is required. The tests use synthetic data, not your service account.

## Connect from project chat

With Pi Transcript and Connector access installed, ask Pi to “Set up GitHub publishing for example/reading” in a coding project. The setup tool only accepts a repository name. The owner opens the prefilled GitHub link and selects just that repository. Use a dedicated service account with Contents write and Actions read. Enter its token in the card, never in chat.

**Connect to project** creates a shared project connection for summary, pushes and workflow status. Check inherited project membership first. Pi Secrets stores the token until revoked; GitHub can expire it sooner. The existing connector contacts api.github.com to verify identity and, for direct push requests, pin the repository. Saving does not approve any push. The card does not replace existing connections. Use project settings to change or revoke them.

## Connect one resource

1. As Pi owner, open **Settings → Things** in the intended workspace. Create this connector under **Agent tools**, then open its settings.
2. Verify the HTTPS origin before entering a least-privilege token. Use the origin only, with no path or trailing slash. Restrict server egress independently. Saving contacts the service to check identity, not resource access or account type.
3. Select the scope, operations and expiry. Save, open the connector and run **summary**. Leave unused fields blank. Tokens are stored through Pi Secrets.

## Optional session requests

With **Connector access** (`oddship.access`), a shared service account can enable **Let agents request session access** instead of standing agent access. This reveals scope and operation names to eligible session agents. By default the owner must approve each session. Approvals include automation and subagents, can be revoked in chat and normally expire within an hour. For an unexpired, non-expiring connection with a pinned branch, the owner can select **Trust indefinitely** for a direct `summary` + `push` request. This survives restarts, not credential expiry or revocation. For a project connection, **Scope → This project** extends that approval to matching checkouts in current and future sessions directly in that project. Existing grants do not opt in automatically.

## Who can use it?

- Personal access is owner-only. To share, use a dedicated service account and check Pi’s inherited membership and groups. Viewers can see shared grant metadata. Participants with Use permission can run selected operations. Configure at the original placement; moving requires reconfiguration.
- Session agents need separate opt-in and Use permission. Automation can run too. Anyone who can prompt a session can influence its agent. Transcript readers can see results. Treat remote content as untrusted.
- Only the Pi owner can configure or revoke. Disconnect before uninstalling and revoke the token at the provider too. Revocation cannot recall dispatched operations or erase earlier results.

## Comment approval

By default, requesting a comment does not post it. An independent connector may opt in to **Allow requests for direct writes**. Only a separate **Allow direct writes** approval in chat permits repeated comments without per-comment review for that session. Managed connectors cannot opt in.

For individually reviewed comments: Pending inputs are stored locally outside the vault. Never put secrets in them. In the requesting workspace, the Pi owner must review the requester, account, destination, item and full text and approve the request within five minutes. Each request can be used only once. Changing or revoking the grant clears outstanding requests.

A timeout or other error can occur **after** the provider accepts a comment. An attempt or approval alone does not confirm delivery. Check the provider before submitting another request.

## Results and activity

Completed calls show a summary and a resource or service link when available. Links are constructed locally; opening one takes you to the service. Agent results retain the original `result` plus optional `summary` and `links`.

The owner can expand **Activity** to inspect the latest 200 events by time, operation, resource, actor, workspace and reference. New events exclude input and response bodies. Earlier audit lines remain separate. If an operation changes its declared permissions, access is suspended. Review the current operations in Settings and save a new grant before resuming.

## Optional policy

A trusted host plugin can narrow the origin, scope and operations via `policyInfo` in `kit/registry.ts`. A policy cannot grant access. Conflicting or invalid policies block use. Changes suspend an existing managed grant until its policy matches again. Revoke before switching to independent use.

If offered, **Use saved account** links a compatible personal account for owner reads only. It does not copy the token, support sharing or enable agents. Revoking the link leaves the original account intact.

[MIT License](../../LICENSE) · [Changelog](CHANGELOG.md)

In reviewed mode, each GitHub push proposal has its own owner-only chat card. Check the target, commit and outgoing commit count, then choose **Deny** or **Approve and push** before expiry. The preview is metadata, not a file diff. Approval still rechecks the checkout and remote. A closed request alone does not confirm delivery.
