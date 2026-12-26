# GenUI

Turn a compact `genui` JSON card or a custom `ui` block in a Pi Roam answer into an interactive preview. Try a price calculator, filter a table or explore a diagram without leaving the conversation.

## Install

Use Pi Roam 1.10 with `pi.sessions`, `pi.transcript`, `pi.harness` and `pi.files` enabled, Node.js 26.15.1 or later in the 26 series, and the matching Pi Roam development packages. If the host package is unavailable from your registry, follow Pi Roam’s **Writing plugins** guide to prepare a local release first.

From `plugins/oddship.genui/`:

```sh
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin install .
```

Review the plugin in **Plugins**, apply it and restart if prompted. Open **+ → GenUI gallery** in a session. Filter by group or component, open an example, choose **Edit example** and then **Preview changes**. **Reset** clears interaction state; **Restore example** discards your edits. Gallery replies are simulated.

## Try it

Try asking: “A seat costs $29 per month. Let me adjust the team size from 1 to 50 and see the monthly bill, starting at 10.” Ask for plain text to skip interactive controls.

Ask Pi to return the following example in a top-level `ui` fence. Alternatively, paste the contents of the block into the gallery editor.

```ui
$seats = 10
Card("Team plan", [Form([
  Stepper($seats, 1, 50, label: "Seats"),
  Metric("Monthly", "$" + fmt(29 * $seats))
])])
```

Change the number of seats to recalculate the total. In chat, **Add to reply** inserts text into the matching conversation’s draft. Review it before sending. GenUI does not submit the draft. Use **UI options** for source, copy and reset.

## Agent authoring

When enabled, GenUI adds a short guide to the agent prompt. The agent can look up the DSL and validate a block before including it in a reply. This is guidance, not a mandatory output filter.

- `oddship__genui__reference({})` returns component, action and function signatures and an example.
- `oddship__genui__decision({ title, questions })` builds a questionnaire with one to five independent questions. Supply `prompt` and two to six distinct `options` per question. Set `multiple: true` for a checklist. An optional `recommendation` gives an exact `option` and a `reason`, never a preselection. Each question accepts a choice, a custom answer or a deferral. A deferral cannot be combined with other picks.
- `oddship__genui__plan({ title, steps })` builds a review of one to six steps. Give each a unique short `id` and single-line `text`. Optional `dependsOn` lists earlier IDs; `previous` shows the former wording for comparison. Switch steps off to exclude them. Expand a step to edit or comment. Resolve missing prerequisites before drafting.
- `oddship__genui__research({ title, findings })` reviews one to five findings. Supply `claim`, `source`, optional `date`, `evidence` and `support` (`Direct`, `Inference`, `Disputed` or `Unknown`). A follow-up or comment includes that finding. Sources are supplied labels, not fetched or independently verified citations.
- `oddship__genui__analysis({ title, dimensions, measure, currency, rows })` charts a single monetary measure. Use one to five distinct dimensions, an uppercase currency code and up to 200 rows. Each row contains the dimension values in order, then the signed amount. All cells are strings. Use plain decimal amounts, up to 16 whole digits and two fractional digits. No currency conversion or rounding is performed.
- `oddship__genui__media({ source, path, alt })` describes an image or video. For `working`, name a relative file in the current conversation folder. For `uploads`, use just the filename in this session’s uploads, including its generated prefix. `alt` is optional. This tool does not check whether a file exists.
- `oddship__genui__validate({ source })` takes one unfenced DSL string. It runs the same compiler and initial evaluation as chat. On success, copy `fence` unchanged at the top level of the answer. On failure, use `error` to correct the block or answer in prose. Blocks that need pasted data cannot be previewed by the tool.

The structured tools return compact `genui` fences. Copy each one verbatim at the top level of the answer. The browser checks their shape again. Existing `ui` fences still work, and the gallery editor takes DSL as before.

## Review and combine

Try “Give me an interactive questionnaire about the audience and formats for a weekly report” or “Show me an editable three-step plan for preparing that report.” Use **Preview reply** to inspect the combined feedback for that card. **Add to reply** only inserts a draft. No choice authorizes an action.

In a finished answer with multiple cards, choose **Include in combined reply** on a decision, plan or research review. Use **Include slice in preview** on a chart. The last card shows the selected snapshots in answer order. You can remove individual snapshots or include a card again to replace its text. Changing filters or notes does not silently change a snapshot. **Add preview to draft** inserts the displayed text once into the matching composer. Snapshots are local to the mounted answer and disappear when it closes.

For example, ask Pi for a chart using this synthetic data. Select a region to filter the totals and inspect the underlying rows. Change **Pivot by** and **Split columns** to compare dimensions. More than 12 distinct column values falls back to grouped totals, without truncation. Totals use integer cents; only chart geometry uses floating point.

```genui
{"kind":"analysis","title":"Sample sales","dimensions":["Region","Channel"],"measure":"Revenue","currency":"USD","rows":[["East","Shop","0.10"],["East","Web","0.20"],["West","Shop","-0.05"]]}
```

Validation does not verify factual claims, browser layout or later interactions.

## Permissions and privacy

- The authoring tools run locally in the session worker. They do not execute UI actions, access files or send messages. Use only shareable data in tool arguments and answers.
- Media is click-to-load. Review the source and path before **Load preview**. The browser requests the file through Pi Files as the viewer, on the conversation’s current machine. A changed location or file can change the preview. Absolute paths, hidden paths, external URLs, SVG and paths resolving elsewhere are rejected. Session uploads require a standard Pi machine layout with sibling scratch and uploads folders. Videos use controls, not autoplay; playback depends on browser codecs. Reload after a signed playback address expires.
- All chart rows, citations and filenames in an answer are visible to conversation readers even when the preview is collapsed. Do not include private data.
- The browser renderer uses your existing conversation read access to follow assistant output and the host composer to insert draft text. Treat generated forms, links and clipboard actions as untrusted. Review destinations before opening links.
- The preview and its state can be stored in unencrypted browser session storage, scoped by person, session, conversation and block. They may survive session restore. Do not enter secrets. Explicit draft and clipboard actions can transfer visible content.
- Project views use supplied snapshots, not live repositories or accounts. `Load` requests pasted data. File selection and pasted data are local to the preview; remove the preview or close it to release local input. GenUI does not automatically fetch URLs, read files or upload selections.
- Maps use approximate offline illustrations, not navigation data. Following a map link sends the chosen coordinates to OpenStreetMap. Image search uses local illustrations. Report and evidence views summarize supplied data; they do not verify claims.

## Limits and testing

The interpreter accepts a constrained expression language, not JavaScript. Declare `$state` before views. Graphics support is limited to bounded scenes, single-mesh GLB geometry and a numeric shader subset. Diagrams use the host’s Pele engine when available.

Transcript integration is experimental and depends on Pi Roam 1.10’s answer markup. Only closed top-level assistant fences are eligible. Unmatched blocks may remain as Markdown. Limits include 12 blocks per answer, 20,000 characters per block, a 200,000-step budget and additional size and depth checks.

`npm test` exercises worker registration, compact cards, exact aggregation, path validation, the interpreter and gallery examples. For browser smoke tests, set `CHROMIUM_BIN` to a Chromium executable and run `npm run test:browser`. The fixture uses Elanor controls, mocked Pi Roam contracts and intercepted requests. It does not test installation or a live session.

## Acknowledgements

GenUI builds on [ComicBit’s Generative UI for BB](https://github.com/ComicBit/bb-plugin-genui). Original contributions use the [MIT license](../../LICENSE). See [NOTICE](NOTICE) and [Apache License 2.0](LICENSE-APACHE-2.0) for the included third-party work and modifications.
