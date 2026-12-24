# GenUI

Turn a fenced `ui` block in a Pi Roam answer into an interactive preview. Try a price calculator, filter a table or explore a diagram without leaving the conversation.

## Install

Use Pi Roam 1.10 with `pi.sessions` and `pi.transcript` enabled, Node.js 26.15.1 or later in the 26 series, and the matching Pi Roam development packages. If the host package is unavailable from your registry, follow Pi Roam’s **Writing plugins** guide to prepare a local release first.

From `plugins/oddship.genui/`:

```sh
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin install .
```

Review the plugin in **Plugins**, apply it and restart if prompted. Open **+ → GenUI gallery** in a session. Filter by group or component, open an example, choose **Edit example** and then **Preview changes**. **Reset** clears interaction state; **Restore example** discards your edits. Gallery replies are simulated.

## Try it

Ask Pi to return the following example in a top-level `ui` fence. Alternatively, paste the contents of the block into the gallery editor.

```ui
$seats = 10
Card("Team plan", [Form([
  Stepper($seats, 1, 50, label: "Seats"),
  Metric("Monthly", "$" + fmt(29 * $seats))
])])
```

Change the number of seats to recalculate the total. In chat, **Add to reply** inserts text into the matching conversation’s draft. Review it before sending. GenUI does not submit the draft. Use **UI options** for source, copy and reset.

## Permissions and privacy

- This is a browser plugin. It uses your existing conversation read access to follow assistant output and the host composer to insert draft text. Treat generated forms, links and clipboard actions as untrusted. Review destinations before opening links.
- The preview and its state can be stored in unencrypted browser session storage, scoped by person, session, conversation and block. They may survive session restore. Do not enter secrets. Explicit draft and clipboard actions can transfer visible content.
- Project views use supplied snapshots, not live repositories or accounts. `Load` requests pasted data. File selection and pasted data are local to the preview; remove the preview or close it to release local input. GenUI does not automatically fetch URLs, read files or upload selections.
- Maps use approximate offline illustrations, not navigation data. Following a map link sends the chosen coordinates to OpenStreetMap. Image search uses local illustrations. Report and evidence views summarize supplied data; they do not verify claims.

## Limits and testing

The interpreter accepts a constrained expression language, not JavaScript. Declare `$state` before views. Graphics support is limited to bounded scenes, single-mesh GLB geometry and a numeric shader subset. Diagrams use the host’s Pele engine when available.

Transcript integration is experimental and depends on Pi Roam 1.10’s answer markup. Only closed top-level assistant fences are eligible. Unmatched blocks may remain as Markdown. Limits include 12 blocks per answer, 20,000 characters per block, a 200,000-step budget and additional size and depth checks.

`npm test` exercises the interpreter and gallery examples. For browser smoke tests, set `CHROMIUM_BIN` to a Chromium executable and run `npm run test:browser`. The fixture uses Elanor controls, mocked Pi Roam contracts and intercepted requests. It does not test installation or a live session.

## Acknowledgements

GenUI builds on [ComicBit’s Generative UI for BB](https://github.com/ComicBit/bb-plugin-genui). Original contributions use the [MIT license](../../LICENSE). See [NOTICE](NOTICE) and [Apache License 2.0](LICENSE-APACHE-2.0) for the included third-party work and modifications.
