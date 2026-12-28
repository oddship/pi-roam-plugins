# Changelog

## Unreleased

- Report which push step failed and common Git errors without exposing raw output or credentials.
- Show operation summaries, trusted service links and owner-only structured activity. Preserve earlier audit entries.
- Suspend grants when selected operation definitions change. Explain how to renew or correct access.
- Show the full proposed change and expandable request details before approving a write.
- Guide agents to check checkout history, distinguish reviewed and direct pushes, and verify the remote tip.
- Let the owner share indefinite GitHub push trust across matching sessions in one coding project. Session scope remains the default.

- Review a GitHub push in chat with owner-only Deny and Approve and push actions.
- Add an owner-only publishing form in project chat and prefilled fine-grained token links. Existing connections are unchanged.

## [0.4.0]

- Support explicit, branch-scoped direct push sessions. Existing grants do not gain push authority.

## [0.3.0]

- Add opt-in, owner-reviewed session pushes with Connector access 0.2.0. Existing grants and queued comments are preserved.

## [0.2.0]

- Support opt-in, scoped session requests through Connector access. Existing grants are unchanged.

## [0.1.1]

- Show session agents how to use the connector and which operations their active grant allows.

## [0.1.0]

- Connect one resource with expiring, scoped permissions and optional session-agent access.
- Suspend usage on policy or placement changes.
- Require a separate, single-use owner approval for each comment.
