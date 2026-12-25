---
name: pi-roam-native-ui
description: Design, simplify or audit Pi Roam plugin views using host rows, compact Elanor controls and progressive disclosure. Use for new screens, screenshot feedback and UI reviews.
---

# Make the next action obvious

Start with the user's task, not a component list. What should they be able to do on the first screen? What can wait until they choose an item? What must they know before acting?

1. **Match.** For design **and review**, read [patterns](references/patterns.md). Classify each navigation group as sibling views, destinations, values or actions. Inspect the closest installed built-in workflow for each distinct interaction. Use public exports, not plugin internals.
2. **Simplify.** Show useful content immediately. Let a row open details; reveal occasional actions there. Keep identity, scope, consequences and the way back clear. Selecting an item must never silently approve a write.
3. **Reuse.** Prefer host behavior, then the plugin's shared adapter, then a small custom region. Centralize defaults, not one-off layouts. Keep local policy, test commands and exceptions in the repository, not in this skill.
4. **Verify.** For review or before sign-off, use the [render check](references/review.md). Report automated checks, manual pattern fit and rendered behavior separately. A clean checker cannot tell whether a group of buttons should be tabs or rows. Name the built-in comparison, any justified deviations and unverified states. For an audit-only request, give prioritized findings instead of editing.

Resolve links relative to this skill. Skip references unrelated to the task.
