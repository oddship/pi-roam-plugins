# Scheduler

Send a reminder to a Pi Roam session, schedule a recurring task or wait for a local check to report a change. The Pi server must be running; the browser can be closed. Checks run without calling a model. Delivering a message can start an agent and incur model costs.

## Install

Use a fresh Pi Roam 1.10 instance with Node.js 26.15.1 or later in the 26 series. This is not an upgrade for `clockwork.scheduler`: the plugin IDs, switches and grants are separate. Scheduler refuses to start if it detects that older data directory. Do not move existing data between plugins or enable two schedulers for the same work.

From this folder, with the Pi running and the matching Pi Roam package available to npm (or a local release as described in Pi Roam’s plugin guide):

```sh
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin install .
```

Review and apply the change in **Plugins**. The host supplies React and Elanor. [Croner](https://www.npmjs.com/package/croner) 11.2.0 calculates calendar times on the server. The Scheduler code is licensed under the [MIT License](../../LICENSE).

## First reminder

As a Pi owner, open **Switch app → Scheduler → New personal schedule**. Pick a session you can send to, enter a message, choose **Once** and review the local time. Leave the change probe blank. Select **Create schedule**. Open the schedule to pause it, run it now, inspect delivery history or delete it.

Alternatively, ask the main agent in a session: “Remind me here in one hour to review the draft.” Agent jobs can only target their own session. A successful delivery means the message was accepted, not that the agent finished the task.

## Agent tools

In Code Mode, `api("oddship__scheduler__jobs")` lists the available tools. For example:

```js
const job = await tools.oddship__scheduler__jobs__schedule({
  name: "Weekly review",
  cron: "0 9 * * MON",
  zone: "Europe/Berlin",
  whenBusy: "coalesce",
  text: "Review open tasks and summarize them here."
});
return job.id;
```

### Timing and delivery

Choose one timing mode. `text` is the message; `name` is an optional short title.

- `minutes` is elapsed time, 1–525600. `at` is a single future ISO timestamp with an offset or Z. `cron` requires five fields and a separate IANA `zone`; omit minutes for `at` and `cron`. Ordinary lists, ranges, steps and three-letter day/month names are supported. Fixed local times run once during a repeated hour and at the end of a daylight-saving gap. Wildcards may repeat. The personal form previews up to three future occurrences. It converts local date/time inputs to absolute timestamps.
- `whenBusy`: `queue` (default) places a follow-up, `skip` drops a busy occurrence, `coalesce` defers one pending occurrence and checks again each minute while busy. Manual checks do not wait for idle. Delivery means an input was accepted, not that the agent completed the task. A skipped one-off is finished. Edit the timing and resume or replace it to schedule another.
- `wait({minutes: 5, probe: "ready", until: deadlineISO, text: "Review the result."})` checks a readiness condition until a future deadline. Exit 0 with nonempty output means ready, exit 3 means still waiting. Readiness sends the task once and completes the wait. A deadline or a probe still failing after an hour sends a status-only notice, never the task or check output. Choose an interval shorter than the wait. Only use trusted, side-effect-free checks. A change detector is not necessarily a readiness condition.
- `list_probes({})` lists eligible local executable names. `run({id})` checks now without bypassing probes. `update({id, ...changes})` keeps identity and history. Omit timing fields to keep the cadence. To switch modes supply the new timing fields together (include `until` to retain a deadline when changing minutes). Changing a completed job's timing leaves it paused until resumed.

Omit `probe` for unconditional reminders. `list({})` returns `{ jobs }` for this session’s agents only. Use `pause({ id })`, `pause({ id, paused: false })` or `remove({ id })` with an ID from that list. Pausing or removing a job does not require device Work. Creation and resumption do. Delivery is plugin-authored and starts the main conversation, not a subagent.

The **Session scheduler** tool switches start enabled. Upgrading the stored switches to v3 preserves disabled switches from v1 and v2, including Manage. Update starts enabled but also requires Schedule. Refresh older clients after upgrading; older builds cannot read the upgraded switch store. Only the main conversation gets these tools. The server checks the authenticated session’s Configure permission, scheduler Use and the corresponding switch. Creation and delivery also require Work on This device, even for plain reminders. The scheduler checks these permissions again before a probe and before sending. An admin can turn off **Schedule and deliver** in the native tool switches, hide the thing, or override it closer to a session. An existing job cannot use a different grant. Revocation blocks future runs, not messages already accepted; restoring the same grant can allow future runs again. Pause or remove unwanted jobs before restoring access. Agent-created jobs are separate from personal jobs.

## When a session is archived

Set `onArchive` on `schedule`, or call `update({ id, onArchive: "notify" })`. `update` also accepts `minutes`, `text` and `probe` (empty clears). It preserves identity, history and paused state. Changing the interval starts a new interval; changing the probe clears its baseline. Any edit revokes prior continuation approval. Update requires both Update and Schedule permissions and the original grant. `list` includes `enabled`, `onArchive` and any `archiveStatus`. The same policies are available in the creation form and schedule details.

- `pause` (default, including existing jobs): an active job stops and stays paused after restoration.
- `notify`: pause and leave an actionable notice in Scheduler. A Pi owner who can see the archived session and administer its parent can confirm restoration to review and replace the job. Personal notices are only for their creator. No notification goes to an archived worker. Restoring restores the whole session with its access and history, not just the job.
- `continue`: request a **new private session directly in the same project**. This is not unattended: while the original session is live, a Pi owner must authorize the precise job in its details. The scheduler stores the approver and project IDs. After archive that same owner must review the task and confirm creation in Scheduler. The native workspace call runs as the current signed-in person with current creation rights; the plugin never invents a caller. Without advance approval it falls back to reassignment. No eligible project or lost rights means no creation. A project archived as a whole must be restored first.

On confirmation the job becomes the approving owner's personal schedule with its ID and history intact. A fresh interval starts, the probe baseline resets and future archives default to pause. No conversation, session settings or old delivery grants are copied. The project supplies defaults. A failed or interrupted creation can leave an empty **Scheduled follow-up** session; the scheduler records a claim before creation and never retries an uncertain result. Check the project before replacing that job manually.

The clock checks actual archive state independently every minute and when reading notices. Sessions confirmed permanently removed in two authoritative reads are retired with their schedules, including paused jobs. Owners can delete their own archived personal jobs from the notice after review. A missing session, access denial or disabled tool is not an archive. An archive restored between scans may not be observed. Already paused jobs stay paused. Archived targets are not counted as live schedules. Notices are only shown while the caller can see the corresponding archive entry; they are separate from the live list.

## Scheduler app

Open the command menu (Ctrl+K or Cmd+K), choose **Switch app → Scheduler**, or follow **Scheduler** from This Pi settings. The app is for Pi owners. It shows your own personal jobs where you still have Send, and agent-created jobs only where you also have session Admin and Configure. Names are read with your workspace permissions. Another person’s personal schedules are never included.

In a session, choose **+ → Scheduler** to see jobs in the nearest readable project, or just this session if there is no readable project. Projects are matched by workspace ID, not name. The sidebar clock counts accessible jobs including paused jobs; zero and unavailable counts are hidden. The tab and sidebar refresh every 15 seconds. Use the global app to create personal schedules.

Select a task to see its full text, target, cadence, last 20 attempts and controls. Expand **Technical details** for the session and schedule IDs. The deletion review includes both IDs and the task text. **Run now** performs one check with the original delivery grant, even while paused; it respects the change probe, retains the next interval and does not resume the job. A plain job sends immediately. Up to four different schedules may run concurrently, never two attempts for the same schedule. If an agent grant is unavailable, you can still pause or delete the job but cannot resume or run it. Deleting a schedule also deletes its history, not previous messages. The app refreshes every 15 seconds. The app does not need to be open for jobs to run.

## Personal schedules

In Scheduler, choose **New personal schedule**. Search the first page of recent sessions by name, project or ID and choose one. Only sessions where you have Send are offered. For an older session or if the list is unavailable, choose **Enter session ID instead**, paste its ID (not a URL) and select **Use this ID**. Choose a timing mode, review the preview and enter a message, for example “Review the pending tasks and summarize them here.” Leave the probe blank to send every time. Create schedules only for agents whose permissions and model costs you understand. For intervals the first run is one interval after creation. Pause, resume or delete in the same panel; resuming starts a new interval, finds the next calendar time or keeps a future one-off time. To change the message or destination, replace the schedule.

- Only owners can manage personal schedules, and each sees their own. Both ownership and Send on the chosen session are required at creation and checked again for each run. Delivery identifies the plugin, not a person. By default, busy sessions get a follow-up. Sent means accepted, not completed.
- Intervals are elapsed minutes (1–525600), not local calendar times. A re-armable timer follows the earliest due job; a full worker pool delays additional jobs. A stopped server runs nothing. After restart, missed intervals coalesce into one run. The next due time is saved before delivery; a crash can lose an occurrence. No immediate retries. Pausing cannot retract an accepted message.
- The last 20 attempts per schedule are retained. Failed can mean lost permissions, a failed probe or unavailable delivery. Interrupted can mean cancellation, timeout or a restart mid-run. Up to 32 non-archived, non-completed schedules per owner, including manually paused schedules.
- State is stored transactionally in `oddship.scheduler/jobs.sqlite` under the server data directory. On first use the plugin imports a validated legacy `jobs.json`, preserving grants, due times, history and digests. After migration the legacy file is not updated. Protect both; they contain plaintext tasks and identifiers. Back up state and tool switches before upgrading. Do not downgrade in place or remove the database and restart against a stale legacy file. Use one server per data directory.

## Optional change probes (POSIX)

A server administrator may place trusted executables under `oddship.scheduler/probes/` in that data directory. Keep this directory and its parents private and non-writable by untrusted users. Every owner and every agent session authorized to schedule can invoke these programs. They execute as the server OS user, **not in a sandbox**. Never let a less trusted project supply executable code. Use read-only, bounded, idempotent checks that leave no children behind.

Enter just the executable's basename (a lowercase letter, then up to 47 lowercase letters, digits, `_` or `-`). No shell expansion, arguments or inherited environment; only a system search path. Working directory: `oddship.scheduler`. Use an absolute interpreter path. Time limit 60 seconds; keep both output streams under 64 KiB each.

- Exit 0 with stable, nonempty stdout: the first result or a changed SHA-256 digest triggers the fixed message. Exclude clocks and random values. Identical results are quiet. Only successful delivery advances the digest.
- Exit 3 when clear: quiet and reset the fingerprint so the same condition can recur.
- Other exit, empty success or timeout: failure, no message. Probe output is never forwarded. Check history for failures.

For example, an administrator can install an executable named `pending` that reads a trusted local marker in the scheduler directory:

```sh
#!/bin/sh
[ -s pending.txt ] || exit 3
exec cat pending.txt
```

Set the interval to 60 and probe to `pending`. A new marker value wakes the chosen session once, not hourly while the marker stays unchanged.

## Tests

`npm test` uses temporary servers, synthetic sessions and a test model. Allow at least a minute for real timer delivery. To include the browser workflows, set `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN` to a Chromium executable. Use a clean test environment; do not point tests at an existing Pi data directory.
