import { useEffect, useState, useRef } from "react";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { Jobs as JobTools, messages, verbs } from "./agent.ts";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { CodingRailRows } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionParts, sidePart, type SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { CountHold, ProjectCount, TabName, refreshCounts } from "./indicators.tsx";
import { defineFacet, Translations, type Context, type SessionId } from "@earendil-works/pi-roam/v1";
import {
  type Held,
  pageHold,
  plugin,
  type AppProps,
  type RouteShape,
  appView,
  ArrowBackIcon,
  HistoryIcon,
  ChoiceRow,
  ChevronRightIcon,
  ExpandLessIcon,
  ExpandMoreIcon,
  ActionRow,
  AddIcon,
  RowList,
  RowNote,
  RowHeading,
  SwitchRow,
  ValueRow,
  useLinkHref,
  useLinks,
  homePath,
  navigate,
  ErrorLine,
  CheckRow,
  DescriptionIcon,
  ConfirmPopover,
  PiSettings,
  useAction,
  useHeld,
  useMe,
} from "@earendil-works/pi-roam/v1/web";
import {
  type Schedule,
  type Policy,
  type Target,
  type ScopeList,
  type Entry,
  Schedules,
  SchedulesApp,
  Dashboard,
  ProjectSchedules,
} from "./contract.ts";
import { ArchivePanel, PolicyPicker, status } from "./archive-ui.tsx";
import { TimingForm, cadence, date, busyLabels } from "./timing-ui.tsx";
import { Picker } from "./picker.tsx";
import { Button, Collapsible } from "./ui.tsx";
import styles from "./panel.module.css";
import { scheduler } from "./plugin.ts";

const Pane = plugin(scheduler.name).sidePart<string>("schedules");
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  switchesPage(self, JobTools, {
    makeRow: CheckRow,
    icon: DescriptionIcon,
    title: messages.message("title"),
    switches: verbs,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: {
      schedule: { label: messages.message("schedule") },
      run: { label: messages.message("run") },
      wait: { label: messages.message("wait") },
      list_probes: { label: messages.message("listProbes") },
      update: { label: messages.message("update") },
      list: { label: messages.message("list") },
      pause: { label: messages.message("pause") },
      remove: { label: messages.message("remove") },
    },
  });
  pageHold(self, CountHold);
  self.contribute(CodingRailRows, [{ kind: Project.name, line: ProjectCount }]);
  self.contribute(SessionParts, [
    sidePart({
      token: Pane,
      title: messages.message("appTitle"),
      icon: HistoryIcon,
      component: SchedulesPane,
      route: routes,
      tabName: TabName,
      placement: "beside",
      opens: "menu",
      tabs: "one",
    }),
  ]);
  appView(self, {
    id: SchedulesApp,
    listed: true,
    title: messages.message("appTitle"),
    icon: HistoryIcon,
    component: App,
    route: routes,
  });
  self.contribute(PiSettings, [
    { slot: "this-pi", part: scheduler.id("panel"), order: 35, component: Settings },
  ]);
});

const routes: RouteShape<string> = {
  parse: (segments) =>
    segments.length === 0
      ? { value: "", inner: [] }
      : segments.length === 1 && /^[a-zA-Z0-9-]{1,64}$/.test(segments[0])
        ? { value: segments[0], inner: [] }
        : undefined,
  format: (value) => (value ? [value] : []),
};
const path = (id = "") => homePath(routes.format(id), SchedulesApp);
function Settings() {
  const me = useMe();
  const href = useLinkHref();
  return me?.kind === "person" && me.owner ? (
    <ValueRow Icon={HistoryIcon} label="Scheduler" href={href(path())} />
  ) : null;
}
function App({ route }: AppProps<string>) {
  const me = useMe();
  const href = useLinkHref();
  if (!me) return null;
  return (
    <div className={styles.app}>
      <section className={styles.panel} aria-label="Scheduler" data-schedules="">
        {me.kind !== "person" || !me.owner ? (
          <RowNote>Scheduler is available to Pi owners.</RowNote>
        ) : (
          <>
            {route.value && (
              <RowList>
                <ActionRow
                  Icon={ArrowBackIcon}
                  label="All schedules"
                  href={href(path())}
                  data={{ "data-back": "" }}
                />
              </RowList>
            )}
            {route.value === "new" ? <NewJob /> : <Panel selected={route.value} />}
          </>
        )}
      </section>
    </div>
  );
}
function NewJob() {
  const hold = useHeld(Schedules, {}, []);
  if (hold.kind !== "ready")
    return <RowNote>{hold.kind === "loading" ? "Loading…" : "Schedules unavailable"}</RowNote>;
  return <Form held={hold.held} />;
}
function Form({ held }: { held: Held<typeof Schedules> }) {
  const api = held.plain;
  const write = useAction(api);
  const [onArchive, setPolicy] = useState<Policy>("pause");
  const saving = useRef(false);
  const [target, choose] = useState<Target>();
  return (
    <>
      <RowHeading>New personal schedule</RowHeading>
      <RowNote>Messages will go to the chosen session under your access.</RowNote>
      <div className={styles.selection} inert={write.pending}>
        <Picker target={target} choose={choose} />
        <PolicyPicker value={onArchive} onPick={setPolicy} />
      </div>
      <TimingForm
        held={held}
        target={target}
        onArchive={onArchive}
        pending={write.pending}
        submit={async (draft) => {
          if (saving.current) return;
          saving.current = true;
          try {
            const result = await write.run((ctx) => api.add(draft, ctx));
            if (result.kind === "done") {
              refreshCounts();
              navigate(path());
            }
          } finally {
            saving.current = false;
          }
        }}
      />
      <ErrorLine
        text={
          write.error
            ? "Could not create schedule. Check the session, timing, probe and schedule limit."
            : undefined
        }
      />
    </>
  );
}
function Panel({ selected }: { selected: string }) {
  const hold = useHeld(Dashboard, {}, []);
  if (hold.kind !== "ready")
    return <RowNote>{hold.kind === "loading" ? "Loading…" : "Schedules unavailable"}</RowNote>;
  return <Overview held={hold.held} selected={selected} />;
}
const next = (s: Schedule) => (s.completed ? "Completed" : !s.enabled ? "Paused" : `Next ${date(s.next)}`);
const title = (s: Schedule) => {
  const message = s.text.trim().replace(/\s+/g, " ");
  return s.name || (message.length > 100 ? `${Array.from(message).slice(0, 99).join("")}…` : message);
};
function compare(a: Entry, b: Entry) {
  const due = (s: Schedule) => (s.enabled && !s.completed ? s.next : Number.MAX_SAFE_INTEGER);
  return (
    due(a.schedule) - due(b.schedule) ||
    title(a.schedule).localeCompare(title(b.schedule)) ||
    a.schedule.id.localeCompare(b.schedule.id)
  );
}
const reasons = {
  timeout: "Timed out",
  permission: "Access denied",
  probe: "Probe error",
  unavailable: "Destination unavailable",
  delivery: "Delivery error",
  storage: "Storage error",
  busy: "Session busy",
};
function outcome(s: Schedule, r: Schedule["history"][number]) {
  const label = {
    started: "In progress",
    sent: "Message queued",
    quiet: s.until ? "Waiting" : "Checked · quiet (no change)",
    failed: "Failed",
    interrupted: "Interrupted",
    skipped: "Skipped",
    deferred: "Deferred",
    deadline: "Deadline reached",
    broken: "Stopped after repeated errors",
  }[r.result];
  return r.reason ? `${label} · ${reasons[r.reason]}` : label;
}
const last = (s: Schedule) =>
  s.history[0] ? `Last ${date(s.history[0].at)} · ${outcome(s, s.history[0])}` : "Not yet run";
const creator = (e: Entry) => (e.creator === "agent" ? "Session agent" : "You");
const sessionLabel = (e: Entry) => e.sessionName || "Untitled session";
function Technical({ schedule }: { schedule: Schedule }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger
        data-technical=""
        render={<Button hierarchy="tertiary" iconStart={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} />}
      >
        Technical details
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <RowList>
          <ValueRow
            label="Session ID"
            description={<span className={styles.task}>{schedule.session}</span>}
          />
          <ValueRow label="Schedule ID" description={<span className={styles.task}>{schedule.id}</span>} />
        </RowList>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
function SchedulesPane({ session, route }: SidePartProps<string>) {
  const me = useMe();
  const hold = useHeld(ProjectSchedules, me?.kind === "person" && me.owner ? {} : undefined, []);
  return (
    <div className={styles.pane} data-schedules-pane="">
      <section className={styles.panel}>
        {route.value && (
          <RowList>
            <ActionRow
              Icon={ArrowBackIcon}
              label="Back to schedules"
              data={{ "data-pane-back": "" }}
              onChoose={() => route.go("")}
            />
          </RowList>
        )}
        {me?.kind !== "person" || !me.owner ? (
          <RowNote>Scheduler is available to Pi owners.</RowNote>
        ) : hold.kind !== "ready" ? (
          <RowNote>{hold.kind === "loading" ? "Loading…" : "Schedules unavailable"}</RowNote>
        ) : (
          <Overview key={session} held={hold.held} selected={route.value} side={{ session, route }} />
        )}
      </section>
    </div>
  );
}
type OverviewProps = { selected: string } & (
  | { held: Held<typeof Dashboard>; side?: undefined }
  | { held: Held<typeof ProjectSchedules>; side: Pick<SidePartProps<string>, "session" | "route"> }
);
function Overview({ held, selected, side }: OverviewProps) {
  const api = held.plain;
  const read = useAction(api);
  const write = useAction(api);
  const href = useLinkHref();
  const [page, setPage] = useState<ScopeList | undefined>();
  const links = useLinks();
  const rows = page?.rows;
  const session = side?.session;
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef("");
  useEffect(() => {
    if (selected) previous.current = selected;
    else if (rows && previous.current) {
      const job = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-job]") ?? []).find(
        (el) => el.dataset.job === previous.current,
      );
      (job ?? list.current?.querySelector<HTMLElement>("[data-job], [data-create]") ?? list.current)?.focus();
      previous.current = "";
    }
  }, [selected, rows]);
  const change = (action: "run" | "pause" | "resume" | "remove", ctx: Context) =>
    side
      ? held.plain.act({ id: selected, action, session: side.session }, ctx)
      : held.plain.act({ id: selected, action }, ctx);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await read.overlap(async (ctx): Promise<ScopeList> => {
        if (side) return held.plain.list({ session: side.session }, ctx);
        return { kind: "session", name: "", rows: await held.plain.list({}, ctx) };
      });
      if (!current) return;
      setPage(r.kind === "done" ? r.value : undefined);
      timer = setTimeout(poll, 15000);
    };
    void poll();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, read.overlap, revision, selected, session]);
  if (!rows)
    return read.error ? (
      <>
        <RowNote>Schedules unavailable.</RowNote>
        <Button onClick={() => refresh((n) => n + 1)}>Retry</Button>
      </>
    ) : (
      <RowNote>Loading schedules…</RowNote>
    );
  if (!selected)
    return (
      <>
        <RowHeading>
          {side && page
            ? `${page.kind === "project" ? "Project" : "Session"} · ${page.name} (${rows.length})`
            : "Schedules"}
        </RowHeading>
        <ArchivePanel
          session={session}
          refresh={() => {
            refreshCounts();
            refresh((n) => n + 1);
          }}
        />
        <div ref={list} tabIndex={-1}>
          {!rows.length && <RowNote>No schedules in sessions you can manage.</RowNote>}
          {rows.length > 0 && (
            <RowList>
              {[...rows].sort(compare).map((e) => (
                <ChoiceRow
                  key={e.schedule.id}
                  end={<ChevronRightIcon />}
                  Icon={HistoryIcon}
                  {...(side
                    ? { onChoose: () => side.route.go(e.schedule.id) }
                    : { href: href(path(e.schedule.id)) })}
                  data={{ "data-job": e.schedule.id }}
                  name={title(e.schedule)}
                  description={
                    <span className={styles.lines}>
                      <span>
                        {[
                          !side && e.projectName,
                          (!side || page?.kind !== "session") && `Session: ${sessionLabel(e)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span>
                        {side && e.schedule.enabled ? "Active · " : ""}
                        {cadence(e.schedule)} · {next(e.schedule)}
                        {e.canRun ? "" : " · Grant unavailable"}
                      </span>
                      <span>{last(e.schedule)}</span>
                      {status(e.schedule) && <span>{status(e.schedule)}</span>}
                      <span>{e.creator === "agent" ? "Agent schedule" : "Personal schedule"}</span>
                    </span>
                  }
                />
              ))}
            </RowList>
          )}
          {!side && (
            <RowList>
              <ChoiceRow
                Icon={AddIcon}
                end={<ChevronRightIcon />}
                name="New personal schedule"
                href={href(path("new"))}
                data={{ "data-create": "" }}
              />
            </RowList>
          )}
        </div>
      </>
    );
  const e = rows.find((r) => r.schedule.id === selected);
  if (!e) return <RowNote>Schedule unavailable.</RowNote>;
  const s = e.schedule;
  const uncertain = s.archiveStatus === "uncertain";
  const busy = write.pending || s.history[0]?.result === "started";
  const act = async (action: "run" | "pause" | "resume") => {
    await write.run((ctx) => change(action, ctx));
    refreshCounts();
    refresh((n) => n + 1);
  };
  return (
    <>
      <RowHeading>{s.name || "Schedule"}</RowHeading>
      <RowList>
        <ValueRow label="Task" description={<span className={styles.task}>{s.text}</span>} />
        {e.projectName && <ValueRow label="Project" description={e.projectName} />}
        <ValueRow
          label="Open session"
          description={sessionLabel(e)}
          data={{ "data-open-session": "" }}
          href={links.href(
            { kind: "workspace", workspace: s.session as SessionId },
            { kind: "app", app: CodingApp },
          )}
        />
        <ValueRow label="Created by" value={creator(e)} />
        <ValueRow label="Timing" description={<span className={styles.lines}>{cadence(s)}</span>} />
        {s.probe && <ValueRow label={s.until ? "Wait for readiness" : "On change"} description={s.probe} />}
        <ValueRow label="When busy" description={busyLabels[s.whenBusy ?? "queue"]} />
        {s.completed ? (
          <ValueRow label="Completed" description={last(s)} />
        ) : (
          <>
            <SwitchRow
              label={s.enabled ? "Active" : "Paused"}
              checked={s.enabled}
              disabled={uncertain || write.pending || (!s.enabled && !e.canRun)}
              onChange={(on) => void act(on ? "resume" : "pause")}
              description={
                s.enabled
                  ? next(s)
                  : s.at
                    ? "Resume keeps the original time"
                    : s.cron
                      ? "Resume at the next calendar time"
                      : "Resume starts a new interval"
              }
              data={{ "data-enabled": "" }}
            />
            <ActionRow
              label={busy ? "Working…" : "Run now"}
              disabled={uncertain || busy || !e.canRun}
              onChoose={() => void act("run")}
              data={{ "data-run": "" }}
            />
          </>
        )}
      </RowList>
      {!s.completed && (
        <RowNote>
          {!e.canRun
            ? "Original delivery grant unavailable. You can still pause or delete this job."
            : s.until
              ? "Run now checks readiness. Only readiness sends the task. A deadline or persistent error sends a status notice."
              : s.probe
                ? "Run now checks for a change without moving the next run."
                : "Run now sends a message without moving the next run."}
        </RowNote>
      )}
      <ErrorLine
        text={write.error ? "Action failed. Check access and schedule status, then retry." : undefined}
      />
      {!s.completed && (
        <ArchivePanel
          key={`policy-${s.id}`}
          entry={e}
          session={session}
          refresh={() => refresh((n) => n + 1)}
        />
      )}
      <RowHeading>Run history</RowHeading>
      <div role="status" className={styles.lines}>
        {s.history.length ? (
          <RowList>
            {s.history.map((r, i) => (
              <ValueRow key={`${r.at}-${i}`} label={date(r.at)} description={outcome(s, r)} />
            ))}
          </RowList>
        ) : (
          <RowNote>Not yet run</RowNote>
        )}
      </div>
      <Technical key={s.id} schedule={s} />
      <div className={styles.manage}>
        <ConfirmPopover
          trigger={
            <Button disabled={write.pending} semantic="negative" data-delete="">
              Delete schedule
            </Button>
          }
          title="Delete schedule?"
          text={
            <span className={styles.review} data-delete-review="" tabIndex={0}>
              <strong>Task</strong>
              {"\n"}
              <bdi>{s.text}</bdi>
              {"\n\n"}
              {[
                s.name && `Name: ${s.name}`,
                `Timing: ${cadence(s)}`,
                e.projectName && `Project: ${e.projectName}`,
                `Session: ${sessionLabel(e)}`,
                `Created by: ${creator(e)}`,
                `Session ID: ${s.session}`,
                `Schedule ID: ${s.id}`,
                "The schedule and its history will be deleted. Delivered messages will remain.",
              ]
                .filter(Boolean)
                .join("\n")}
            </span>
          }
          act="Delete"
          onConfirm={async (ctx) => {
            try {
              await change("remove", ctx);
            } catch {
              throw Error("Could not delete this schedule. Check access and try again.");
            }
            setPage(undefined);
            refreshCounts();
            if (side) side.route.replace("");
            else navigate(path());
            refresh((n) => n + 1);
          }}
        />
      </div>
    </>
  );
}
