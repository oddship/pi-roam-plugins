# Contributing

Start with a small, reproducible example. Include the plugin version, Pi Roam version, expected behavior and what happened instead. For suspected vulnerabilities, follow [SECURITY.md](SECURITY.md).

Keep each change focused on one plugin unless it fixes a shared issue. Follow that plugin’s README for setup and tests. Include a regression test when fixing a bug and update its changelog for user-visible changes.

- Use fictional feeds, sessions, schedules and example data. Do not submit private exports, credentials or logs from a live installation.
- Explain new permissions, network requests, persistent data and changes to existing installations.
- For UI changes, check keyboard navigation and narrow screens. Include a screenshot with synthetic data and note which workflows you tested.
- Identify the source and license of third-party material and preserve required notices.

List the checks you ran and any you could not run in the pull request.

## Git connector packages

Author the shared transport in `plugins/oddship.access/git.ts`. The GitHub package is the source for the Git connector shell; Gitea and GitLab include standalone outputs so a single folder can still be installed. Keep service-specific API behavior in the provider modules. Run `node plugins/oddship.github/family.mjs` in the checkout to check the shell against both packages. To inspect one expected output, pass the service and file, e.g. `node plugins/oddship.github/family.mjs gitlab worker.ts`. Review differences before replacing a file. Test all three standalone packages and the session integrations described in `plugins/oddship.access/README.md`.
