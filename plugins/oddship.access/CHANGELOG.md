# Changelog

## Unreleased

- Report which push step failed and common Git errors without exposing raw output or credentials.
- Inspect request details before deciding, see why a request closed and get recovery instructions for unavailable access. Session history is now structured and still memory-only.
- Guide agents to replace pending requests, reuse grants and distinguish project trust from unlimited duration.
- Allow the requesting conversation to withdraw a pending request and immediately submit a corrected one.

- Let the owner share indefinite GitHub push trust across matching sessions in one coding project. Session scope remains the default.

- Add optional, revocable trust across restarts for direct GitHub pushes in a single session. Timed grants remain the default.
- Guide agents to reuse scoped access and distinguish a proposal from a verified push.

## [0.3.1]

- Honor exact, single-update release gates with connector credentials. Unknown pre-push hooks still block publication.

## [0.3.0]

- Support explicit, branch-scoped direct push sessions. Existing grants do not gain push authority.

## [0.2.0]

- Add one shared, reviewed Git transport for GitHub, Gitea and GitLab. Direct pushes are disabled.

## [0.1.0]

- Discover requestable connectors and review scoped session access in chat.
- Prefill the requested mode; allow narrowing, expiry and immediate revocation.
