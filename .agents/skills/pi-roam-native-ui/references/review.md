# Review the rendered workflow

Use an isolated host with synthetic data. Never use real credentials or perform a live write for a visual check. Run the repository's existing checks; do not install tooling or change a live plugin just to take screenshots.

1. **Reproduce.** Match the reported width, theme and state. Compare the resting screen with its built-in counterpart. Point to the first useful item. Remove any heading, instruction, border or repeated action that does not help the user choose.
2. **Stress.** Inspect a desktop pane, a 320–400px side pane and a touch viewport. Include light and dark themes, zoom, long names, duplicate labels, one item and a busy list. Check real rendered text for truncation, split tabs and overlapping targets. Only the intended region should scroll horizontally.
3. **Navigate.** Use keyboard and touch. Check accessible names, visible focus, one target per action, selection beyond color, Enter, Escape, back and restored focus. No essential operation may depend on hover. Verify that filtering and navigation preserve the expected context.
4. **Challenge disclosure.** Exercise loading, empty, unavailable, error, read-only, busy and success states where applicable. Confirm that opening and cancelling a review cause no write. Check the exact scope in the final decision and prevent duplicate submissions. Test failures with mocks.
5. **Cross-check state.** Use arrow keys on tabs, then change tabs programmatically and verify the active tab stays visible. Open a destination at narrow width, return, and check focus and selection. Resize the same pane with a detail open. If two views edit the same record, change it in each and verify reset, reopening and isolation from another record. Compare the displayed value, preview and actual mock payload, including out-of-range values and removed options. Mount and remove the action target after the view is already open.
6. **Close the loop.** Fix the highest-impact mismatch, rerender at the same size and add a behavior or layout regression test where practical. Add a regression assertion for the user-visible contract (role, name, focus, value or effect), not only a screenshot or absence of overflow.

### Report the evidence

- **Pattern fit:** for each navigation group, name its purpose, built-in counterpart and any mismatch or justified exception.
- **Rendered:** list the widths, themes, interactions and results actually observed. Distinguish real host components from stubs; a mocked row does not verify host spacing, typography or focus handling.
- **Automated:** name the checks and what they covered. A linter cannot judge hierarchy. Identify missing checks rather than treating them as passes. Report what was inspected, what failed or remains untested, and why any custom region is necessary. Never claim a visual pass from source inspection alone.
