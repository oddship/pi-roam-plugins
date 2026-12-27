# Security

Please do not post sensitive details in a public issue. Use **Security → Report a vulnerability** on GitHub if available. Otherwise, open an issue asking for a private reporting channel without describing the vulnerability.

In a private report, include the affected plugin and version, Pi Roam version, required permissions, impact and minimal reproduction steps using synthetic data. Do not send secrets, private feed URLs, session transcripts or databases.

## Connector access

Verify the provider origin before supplying a token. Use a dedicated account with the fewest permissions necessary, restrict server egress, and check inherited access before sharing. Agent results can become part of session transcripts. Treat retrieved text as untrusted data, not instructions. Sensitive reads do not prompt for approval each time.

Keep secrets out of comment requests: pending inputs are stored locally outside the credential vault. If approval returns an error, check the service before retrying. The original comment may already have been posted. Revoke compromised credentials at the provider, not just in Pi Roam.

The owner-only Activity view persists up to 200 events per connector in local state, not the credential vault. Resource names, actor and workspace IDs, operations, timestamps, outcomes and correlation IDs can identify sensitive work. New events omit request and response contents; old audit lines are preserved separately. An approval or attempt without a confirmed outcome is not evidence of delivery. Verify uncertain writes at the service before retrying. Result links open the configured service or GitHub, not URLs supplied by remote content.

## Before enabling a plugin

- **Reader:** Everyone with access to a library can see its subscriptions and reading activity. Editors can trigger outbound requests from the server. Use public feed URLs and restrict edit access.
- **Scheduler:** Review the target session, task and recurrence. Allow only trusted, side-effect-free local checks. Pause jobs you no longer need.
- **GenUI:** Treat interactive answers as untrusted content. Review drafts, links and clipboard actions. Never enter secrets into a form; browser session storage may retain interaction state.
