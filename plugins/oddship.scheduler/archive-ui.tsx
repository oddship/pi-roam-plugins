import { useEffect, useState } from "react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
  ConfirmPopover,
  ErrorLine,
  PickRow,
  RowList,
  RowNote,
  RowHeading,
  ValueRow,
  type Held,
  useAction,
  useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { ArchiveActions, type Notice, type Policy, type Entry, type Schedule } from "./contract.ts";
import { cadence, busyLabels } from "./timing-ui.tsx";
import { Button } from "./ui.tsx";
import styles from "./panel.module.css";

const choices = [
  { value: "pause", label: "Pause" },
  { value: "notify", label: "Notify" },
  { value: "continue", label: "Continue" },
] as const;
const descriptions = {
  pause: "Stay paused after the session is restored.",
  notify: "Pause and show a reassignment notice in Scheduler.",
  continue:
    "Create a fresh private session. Requires approval in the job details before archive, then confirmation in Scheduler. Only for sessions directly in a project.",
};
export function PolicyPicker({
  value,
  onPick,
  pending = false,
}: {
  value: Policy;
  onPick?: (p: Policy) => void;
  pending?: boolean;
}) {
  return (
    <>
      <RowList>
        <PickRow<Policy>
          label="On archive"
          presentation="dropdown"
          options={choices}
          value={value}
          onPick={onPick}
          pending={pending}
          data={{ "data-policy": "" }}
        />
      </RowList>
      <RowNote>{descriptions[value]}</RowNote>
    </>
  );
}
export function status(s: Schedule) {
  switch (s.archiveStatus) {
    case "approval-required":
      return "Continuation needs approval";
    case "approved":
      return "Continuation authorized · final confirmation required";
    case "archived":
      return "Paused by archive";
    case "reassign":
      return "Needs reassignment";
    case "confirm":
      return "Continuation pending";
    case "uncertain":
      return "Creation uncertain. Check for a Scheduled follow-up session, then replace this job manually.";
  }
}
type Props = { session?: SessionId; entry?: Entry; refresh: () => void };
export function ArchivePanel(props: Props) {
  const hold = useHeld(ArchiveActions, {}, []);
  if (hold.kind !== "ready")
    return hold.kind === "loading" ? null : <RowNote>Archive settings unavailable.</RowNote>;
  return <Actions {...props} held={hold.held} />;
}
function Actions({ session, entry, refresh, held }: Props & { held: Held<typeof ArchiveActions> }) {
  const api = held.plain;
  const write = useAction(api);
  const read = useAction(api);
  const [alerts, setAlerts] = useState<readonly Notice[]>();
  const [version, bump] = useState(0);
  const scope = session === undefined ? {} : { session };
  const id = entry?.schedule.id;
  useEffect(() => {
    if (id) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const result = await read.overlap((ctx) => api.notices(session === undefined ? {} : { session }, ctx));
      if (!active) return;
      setAlerts(result.kind === "done" ? result.value : undefined);
      timer = setTimeout(load, 15000);
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session, id, version, api, read.overlap]);
  if (entry) {
    const s = entry.schedule;
    const project = entry.projectId;
    return (
      <>
        <PolicyPicker
          value={s.onArchive ?? "pause"}
          pending={write.pending}
          onPick={
            entry.canRun && s.archiveStatus !== "uncertain"
              ? async (onArchive) => {
                  await write.run((ctx) => api.policy({ ...scope, id: s.id, onArchive }, ctx));
                  refresh();
                }
              : undefined
          }
        />
        {status(s) && <RowNote>{status(s)}</RowNote>}
        {s.archiveStatus === "approval-required" && entry.canRun && project && (
          <ConfirmPopover
            trigger={<Button data-approve="">Authorize continuation</Button>}
            title="Authorize this schedule?"
            text={
              <span
                className={styles.review}
                tabIndex={0}
              >{`Project: ${entry.projectName} (${project})\nSession: ${entry.sessionName} (${s.session})\nTask: ${s.text}\n${cadence(s)} · ${busyLabels[s.whenBusy ?? "queue"]} · Probe: ${s.probe || "none"}\nAfter archive, only you can confirm creating a private session here. The job will become your personal schedule. No transcript is copied. Editing clears approval.`}</span>
            }
            act="Authorize"
            onConfirm={async (ctx) => {
              await api.approve(
                {
                  ...scope,
                  id: s.id,
                  expected: s,
                  project,
                  projectName: entry.projectName,
                  sessionName: entry.sessionName,
                },
                ctx,
              );
              refresh();
            }}
          />
        )}
        <ErrorLine text={write.error} />
      </>
    );
  }
  if (!alerts?.length) return read.error ? <RowNote>Archive notices unavailable.</RowNote> : null;
  return (
    <>
      <RowHeading>Archived sessions</RowHeading>
      {alerts.map((row) => {
        const fresh = row.status === "confirm" && row.review;
        const label = fresh ? "Create private session and continue" : "Restore session for review";
        const summary = {
          archived: "Personal schedule paused",
          confirm: "Confirmation required",
          uncertain: "Creation uncertain. Check for Scheduled follow-up before taking action.",
          reassign: "Reassignment requested. Restore to review the paused job.",
        }[row.status];
        const afterAction = () => {
          setAlerts(undefined);
          bump((n) => n + 1);
          refresh();
        };
        const scopeText = `Parent: ${row.project} (${row.parent})\nSession: ${row.name} (${row.session})\nSchedule: ${row.id}\n`;
        return (
          <div key={row.id} data-archive-notice="">
            <RowList>
              <ValueRow
                label={row.personalTask ?? row.name}
                description={[row.project, row.personalTask !== undefined && row.name, summary]
                  .filter(Boolean)
                  .join(" · ")}
              />
            </RowList>
            {row.status !== "archived" && (
              <ConfirmPopover
                trigger={<Button>{label}</Button>}
                title={label + "?"}
                text={
                  <span className={styles.review} tabIndex={0}>
                    {scopeText}
                    {fresh
                      ? `Task: ${fresh.text}\n${cadence(fresh)} · ${busyLabels[fresh.whenBusy ?? "queue"]} · Probe: ${fresh.probe || "none"}\nCreate a new private session under this project using its defaults. This becomes your personal schedule, with existing history and a fresh probe baseline. No transcript is copied. The next archive pauses it.`
                      : "Restore the entire session, including its access and history. This schedule stays paused. Review before resuming or replacing it."}
                  </span>
                }
                act={fresh ? "Create and continue" : "Restore"}
                onConfirm={async (ctx) => {
                  await api.resolve({ ...scope, expected: row, action: fresh ? "continue" : "restore" }, ctx);
                  afterAction();
                }}
              />
            )}
            {row.personalTask !== undefined && (
              <ConfirmPopover
                trigger={
                  <Button semantic="negative" data-remove-archived="">
                    Delete archived schedule
                  </Button>
                }
                title="Delete archived schedule?"
                text={
                  <span data-archived-review="" className={styles.review} tabIndex={0}>
                    {scopeText}Task: <bdi>{row.personalTask}</bdi>
                    {
                      "\n\nDelete only your personal schedule and its history. The session stays archived and delivered messages remain."
                    }
                  </span>
                }
                act="Delete"
                onConfirm={async (ctx) => {
                  await api.resolve({ ...scope, expected: row, action: "remove" }, ctx);
                  afterAction();
                }}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
