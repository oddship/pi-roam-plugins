# Changelog

## [0.3.1]

- Honor exact, single-update release gates with connector credentials. Unknown pre-push hooks still block publication.

## [0.3.0]

- Support explicit, branch-scoped direct push sessions. Existing grants do not gain push authority.

## [0.2.0]

- Add one shared, reviewed Git transport for GitHub, Gitea and GitLab. Direct pushes are disabled.

## [0.1.0]

- Discover requestable connectors and review scoped session access in chat.
- Prefill the requested mode; allow narrowing, expiry and immediate revocation.
