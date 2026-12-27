# Contributing

Start with a small, reproducible example. Include the plugin version, Pi Roam version, expected behavior and what happened instead. For suspected vulnerabilities, follow [SECURITY.md](SECURITY.md).

Keep each change focused on one plugin unless it fixes a shared issue. Follow that plugin’s README for setup and tests. Include a regression test when fixing a bug and update its changelog for user-visible changes.

- Use fictional feeds, sessions, schedules and example data. Do not submit private exports, credentials or logs from a live installation.
- Explain new permissions, network requests, persistent data and changes to existing installations.
- For UI changes, check keyboard navigation and narrow screens. Include a screenshot with synthetic data and note which workflows you tested.
- Identify the source and license of third-party material and preserve required notices.

List the checks you ran and any you could not run in the pull request.

## Shared connector kit

Run `node scripts/connectors.mjs` to detect source drift across all eight standalone folders. After reviewing differences, run `node scripts/connectors.mjs --write` to regenerate the copies and check the diff. This overwrites generated files. No generation step or sibling package is required at installation.

- Edit shared UI, network validation, permissions, recovery messages and result formatting in `plugins/oddship.github/`. The script lists the shared modules.
- Edit the Git shell in `plugins/oddship.github/` and the non-Git shell in `plugins/oddship.nomad/`. These include forms, worker guidance, contracts and tests. Put provider-specific definitions and projections in each package’s `providers/` folder.
- The server binds grants to the service, resource kind, fixed origin and each selected operation’s ID, description, write/sensitive flags and `authorityVersion` (default 1). Increment that version for changes to routes, input semantics, projections or transport authority not expressed by those fields. This is a declared contract, not a hash of JavaScript. Never regenerate the per-service `kit/legacy.ts` compatibility lists. When deliberately changing authority, adjust the corresponding legacy compatibility test to expect suspension for that operation.
- Test each package with its own checks. The browser test in `plugins/oddship.access/browser.mjs` also exercises denial, approval, destination links and activity with a synthetic GitHub comment.

## Git connector packages

Author the shared transport in `plugins/oddship.access/git.ts`. The GitHub package is the source for the Git connector shell; Gitea and GitLab include standalone outputs so a single folder can still be installed. Keep service-specific API behavior in the provider modules. Run `node plugins/oddship.github/family.mjs` in the checkout to check the shell against both packages. To inspect one expected output, pass the service and file, e.g. `node plugins/oddship.github/family.mjs gitlab worker.ts`. Review differences before replacing a file. Test all three standalone packages and the session integrations described in `plugins/oddship.access/README.md`.
