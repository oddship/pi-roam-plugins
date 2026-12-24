import { useEffect, useMemo, useState } from "react";
import { PickRow, RowList, RowNote, useAction, type Held } from "@earendil-works/pi-roam/v1/web";
import type { Draft, Schedules, Schedule, Target, Policy } from "./contract.ts";
import { Input, LocalDate, TextArea, Button } from "./ui.tsx";
import styles from "./panel.module.css";

const modes = [
  { value: "interval", label: "Interval" },
  { value: "at", label: "Once" },
  { value: "cron", label: "Calendar" },
  { value: "until", label: "Wait" },
] as const;
type Mode = (typeof modes)[number]["value"];
type Busy = NonNullable<Draft["whenBusy"]>;
export const busyLabels = {
  queue: "Queue each message",
  skip: "Skip busy slots",
  coalesce: "Combine busy slots into one pending run",
};
const busyChoices = [
  { value: "queue", label: "Queue" },
  { value: "skip", label: "Skip" },
  { value: "coalesce", label: "Coalesce" },
] as const;
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function localInput(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function date(at: number, timeZone = localZone) {
  return new Date(at).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  });
}
export function cadence(s: Schedule) {
  if (s.at) return `Once · ${date(Date.parse(s.at))}`;
  if (s.cron) return `${s.cron} · ${s.zone}`;
  const interval =
    s.minutes === 60
      ? "Hourly"
      : s.minutes === 1440
        ? "Every 24 hours"
        : s.minutes === 1
          ? "Every minute"
          : `Every ${s.minutes} min`;
  return s.until ? `${interval} until ${date(Date.parse(s.until))}` : interval;
}

type Props = {
  held: Held<typeof Schedules>;
  target?: Target;
  onArchive: Policy;
  pending: boolean;
  submit: (draft: Draft) => Promise<void>;
};

export function TimingForm({ held, target, onArchive, pending, submit }: Props) {
  const [mode, setMode] = useState<Mode>("interval");
  const [whenBusy, setBusy] = useState<Busy>("queue");
  const [minutes, setMinutes] = useState("60");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [zone, setZone] = useState(localZone);
  const [at, setAt] = useState(() => localInput(new Date(Date.now() + 3600000)));
  const [until, setUntil] = useState(() => localInput(new Date(Date.now() + 86400000)));
  const [changeProbe, setChangeProbe] = useState("");
  const [waitProbe, setWaitProbe] = useState("");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const wait = mode === "until";
  const recurring = mode === "interval" || wait;
  const probe = (wait ? waitProbe : changeProbe).trim();
  const clock = wait ? until : at;
  const problem = (() => {
    if (recurring && (!/^[1-9]\d{0,5}$/.test(minutes) || Number(minutes) > 525600))
      return "Use a whole number from 1 to 525600 minutes.";
    if (mode === "at" || wait) {
      const d = new Date(clock);
      if (!Number.isFinite(d.getTime()) || localInput(d) !== clock || d.getTime() <= Date.now())
        return `Choose a valid future ${wait ? "deadline" : "time"} in ${localZone}.`;
    }
    if (mode === "cron") {
      if (cron.trim().split(/\s+/).length !== 5) return "Enter five cron fields, starting with minutes.";
      try {
        new Intl.DateTimeFormat(undefined, { timeZone: zone.trim() });
        if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(zone.trim())) throw Error();
      } catch {
        return "Use an IANA time zone, such as Europe/Berlin.";
      }
    }
    if (wait && new Date(clock).getTime() <= Date.now() + Number(minutes) * 60000)
      return "Choose a later deadline or shorter interval so there is time for a check.";
    if (wait && !probe) return "Enter the installed probe name to wait for.";
    if (probe && !/^[a-z][a-z0-9_-]{0,47}$/.test(probe))
      return "Start with a lowercase letter. Use lowercase letters, digits, underscores or hyphens.";
  })();
  // Never send the message or name for a preview. Changing modes drops all inactive fields.
  const preview = useMemo((): Draft | undefined => {
    if (!target || problem) return;
    return {
      session: target.session,
      text: "Preview",
      onArchive,
      whenBusy,
      probe,
      minutes: recurring ? Number(minutes) : 1,
      ...(mode === "cron" ? { cron: cron.trim(), zone: zone.trim() } : {}),
      ...(mode === "at" ? { at: new Date(clock).toISOString() } : {}),
      ...(wait ? { until: new Date(clock).toISOString() } : {}),
    };
  }, [target, problem, onArchive, whenBusy, probe, recurring, minutes, mode, cron, zone, clock, wait]);
  const api = held.plain;
  const { overlap } = useAction(api);
  const [result, setResult] = useState<{ draft: Draft; times?: readonly number[] }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!preview) return;
    let current = true;
    const timer = setTimeout(async () => {
      const r = await overlap((ctx) => api.preview(preview, ctx));
      if (current) setResult({ draft: preview, times: r.kind === "done" ? r.value : undefined });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, overlap, preview, retry]);
  // A preview can go stale while the form stays open. Refresh before showing a past slot.
  useEffect(() => {
    const first = result?.times?.[0];
    if (!result || result.draft !== preview || first === undefined) return;
    const timer = setTimeout(
      () => {
        setResult(undefined);
        setRetry((n) => n + 1);
      },
      Math.max(1000, Math.min(first - Date.now(), 60000)),
    );
    return () => clearTimeout(timer);
  }, [result, preview]);
  const ready = result?.draft === preview && !!result?.times?.length;
  return (
    <form
      inert={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!preview || pending || !text.trim()) return;
        if (!ready) return;
        void submit({ ...preview, text: text.trim(), ...(name.trim() ? { name: name.trim() } : {}) });
      }}
    >
      <label>
        Name (optional)
        <Input name="name" value={name} maxLength={100} onValueChange={setName} />
      </label>
      <label>
        Message
        <TextArea
          required
          name="text"
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <RowList>
        <PickRow<Mode>
          label="Timing"
          presentation="dropdown"
          options={modes}
          value={mode}
          onPick={setMode}
          data={{ "data-timing": "" }}
        />
      </RowList>
      {recurring && (
        <label>
          Every (minutes)
          <Input name="minutes" inputMode="numeric" required value={minutes} onValueChange={setMinutes} />
        </label>
      )}
      {(mode === "at" || wait) && (
        <>
          <label>
            {wait ? "Deadline" : "Run at"}
            <LocalDate name={mode} value={clock} change={wait ? setUntil : setAt} />
          </label>
          <RowNote>Local time · {localZone}</RowNote>
        </>
      )}
      {mode === "cron" && (
        <>
          <label>
            Cron
            <Input name="cron" required maxLength={180} value={cron} onValueChange={setCron} />
          </label>
          <RowNote>Minute, hour, day, month, weekday. For weekdays at 09:00 use 0 9 * * 1-5.</RowNote>
          <label>
            IANA time zone
            <Input name="zone" required maxLength={100} value={zone} onValueChange={setZone} />
          </label>
        </>
      )}
      <label>
        {wait ? "Ready probe" : "Change probe"}
        <Input
          name="probe"
          required={wait}
          placeholder={wait ? "Installed name" : "Blank: always send"}
          maxLength={48}
          value={wait ? waitProbe : changeProbe}
          onValueChange={wait ? setWaitProbe : setChangeProbe}
        />
      </label>
      <RowNote>
        {wait
          ? "A trusted server probe checks until ready (exit 0) or the deadline. Exit 3 keeps waiting. Readiness sends the task. A deadline or persistent error sends only a status notice."
          : "Optional trusted server probe. Send only when its output changes."}
      </RowNote>
      <RowList>
        <PickRow<Busy>
          label="When busy"
          presentation="dropdown"
          options={busyChoices}
          value={whenBusy}
          onPick={setBusy}
          data={{ "data-busy": "" }}
        />
      </RowList>
      <RowNote>{busyLabels[whenBusy]} when the session is busy.</RowNote>
      <div role="status" data-preview="" className={styles.lines}>
        {problem ||
          (!preview ? (
            "Choose a session to preview times."
          ) : result?.draft !== preview ? (
            "Checking times…"
          ) : !result.times ? (
            <>
              Cannot preview. Check timing, probe and session access.{" "}
              <Button
                onClick={() => {
                  setResult(undefined);
                  setRetry((n) => n + 1);
                }}
              >
                Retry
              </Button>
            </>
          ) : (
            <>
              {wait ? "Upcoming checks" : "Upcoming runs"}
              {result.times.length
                ? result.times.map((t) => <span key={t}>{date(t, preview.zone)}</span>)
                : " · No upcoming times"}
            </>
          ))}
      </div>
      <Button
        type="submit"
        disabled={!ready || !text.trim() || pending}
        hierarchy="primary"
        pending={pending}
      >
        Create schedule
      </Button>
    </form>
  );
}
