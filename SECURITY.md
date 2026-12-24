# Security

Please do not post sensitive details in a public issue. Use **Security → Report a vulnerability** on GitHub if available. Otherwise, open an issue asking for a private reporting channel without describing the vulnerability.

In a private report, include the affected plugin and version, Pi Roam version, required permissions, impact and minimal reproduction steps using synthetic data. Do not send secrets, private feed URLs, session transcripts or databases.

## Before enabling a plugin

- **Reader:** Everyone with access to a library can see its subscriptions and reading activity. Editors can trigger outbound requests from the server. Use public feed URLs and restrict edit access.
- **Scheduler:** Review the target session, task and recurrence. Allow only trusted, side-effect-free local checks. Pause jobs you no longer need.
- **GenUI:** Treat interactive answers as untrusted content. Review drafts, links and clipboard actions. Never enter secrets into a form; browser session storage may retain interaction state.
