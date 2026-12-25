# Choose by interaction

Paths below are relative to the installed `@earendil-works/pi-roam` package. Check the installed declarations before coding. Host rows and icons come from `@earendil-works/pi-roam/v1/web`; Elanor controls come from `@earendil-works/elanor-react` via the local UI adapter. Let the host supply React, theme and runtime components.

| User intent | Inspect | Compose |
| --- | --- | --- |
| Find or open an item | `plugins/files/files-rows.tsx` | `RowList` with one `ChoiceRow` per destination. Name first, optional identifying detail, chevron for drill-in. Keep non-actions static. |
| Change a preference | `plugins/sessions/defaults-form.tsx` | `SwitchRow` for an immediate toggle, `CheckRow` for checklist membership, `PickRow` for one of several values, `ValueRow` for a fact or deeper setting. |
| Manage an account or resource | `plugins/things/workspace-settings.tsx` | Use a named More action for occasional operations. Put destructive actions in the management step, not beside every item. |
| Browse groups and inspect details | `plugins/prompt/skills-form.tsx` | `RowHeading` only for meaningful groups. `RowNote` for shared context. Open the selected detail instead of rendering every preview. |
| Switch sibling views | `plugins/debug/info-pane.tsx` | One Elanor `Tabs` strip. Keep labels intact and the active tab visible; scroll the strip, not the pane. Use back navigation for hierarchy. |

## Decide what a click means

- **Switches the main content without descending a level?** Use `Tabs.Root` with a named `Tabs.List`, one `Tabs.Tab` per sibling and matching `Tabs.Panel` values for local panels. Preserve the active view on resize. Don’t use a primary button as the selected tab.
- **Opens an item?** Use `RowList` and `ChoiceRow`. In a wide split view, mark the current row and show one adjacent detail. When both no longer fit the pane, show one level at a time with a named way back. Return focus to the originating row. Use a chevron for drill-in, not for a value change.
- **Changes a value in place?** Use a setting row or a labeled Elanor field. A short, mutually exclusive value can use a segmented control; it is not a tab strip.
- **Performs an action?** Use a verb-labeled button. A row can open a review, but selecting or focusing it must not confirm the action.

Choose by behavior, not by the number of buttons. A custom preview, editor or chart is not a reason to rebuild its surrounding navigation. Use the available pane width, not the device category, to decide whether details fit.

## Two transformations

- **Folder picker:** Instead of asking for a folder ID up front, list the folders the user can access. Let one field filter by name or accept an exact ID. Offer manual entry if the list fails to load. Say when search covers only the current page. Never expand permissions to populate a list.
- **Sharing a notebook:** Open a summary from the notebook’s settings. Show the complete notebook name, who will gain access, what they can do and when access expires. Use a separate **Share** button to confirm. Cancelling should restore focus to the settings row without changing access.

## When custom layout is necessary

Study `plugins/things/rows.module.css` for spacing and responsive targets, not selectors to copy. Keep the host grid, dividers, icons and typography intact. Use CSS Modules, semantic theme tokens and container width. Default to compact Button, Search and IconButton without scaling targets. Reserve primary emphasis for the next action in a group. A diff, board or chart may need custom structure; its surrounding navigation usually does not.
