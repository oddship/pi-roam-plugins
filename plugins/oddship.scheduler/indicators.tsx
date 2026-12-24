import { useEffect, useSyncExternalStore } from "react";
import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { HistoryIcon, useAction, useHeld, useMe, type Held } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import type { SideTabNameProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { ProjectSchedules, type Counts } from "./contract.ts";
import styles from "./panel.module.css";

// One count-only request per page, not a dashboard load per project. Effects own all subscriptions.
const readers = new Set<() => void>();
const listeners = new Set<() => void>();
const tabs = new Map<SessionId, number>();
let revision = 0;
let snapshot: { person: PersonId; counts: Counts } | undefined;
function publish(value: typeof snapshot) {
  snapshot = value;
  for (const reader of readers) reader();
}
export function refreshCounts() {
  revision++;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function read(listener: () => void) {
  readers.add(listener);
  if (readers.size === 1) refreshCounts();
  return () => {
    readers.delete(listener);
    if (!readers.size) {
      snapshot = undefined;
      refreshCounts();
    }
  };
}
function useCounts() {
  const me = useMe();
  const result = useSyncExternalStore(read, () => snapshot);
  return me?.kind === "person" && me.owner && me.person === result?.person ? result.counts : undefined;
}
export function CountHold() {
  const me = useMe();
  const version = useSyncExternalStore(subscribe, () => revision);
  if (!readers.size || me?.kind !== "person" || !me.owner) return null;
  return <CountSource key={me.person} person={me.person} version={version} />;
}
function CountSource({ person, version }: { person: PersonId; version: number }) {
  const hold = useHeld(ProjectSchedules, {}, []);
  return hold.kind === "ready" ? <Poll held={hold.held} person={person} version={version} /> : null;
}
function Poll({
  held,
  person,
  version,
}: {
  held: Held<typeof ProjectSchedules>;
  person: PersonId;
  version: number;
}) {
  const api = held.plain;
  const { overlap } = useAction(api);
  useEffect(() => () => publish(undefined), [person, api]);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const result = await overlap((ctx) => api.counts({ sessions: [...tabs.keys()] }, ctx));
      if (!alive) return;
      publish(result.kind === "done" ? { person, counts: result.value } : undefined);
      timer = setTimeout(load, 15000);
    }
    timer = setTimeout(load, 40);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, overlap, version, person]);
  return null;
}
export function ProjectCount({ row }: { row: RailRow }) {
  const counts = useCounts();
  if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
  const count = counts?.projects.find((p) => p.project === row.workspace)?.count;
  if (!count) return null;
  const label = `${count} ${count === 1 ? "schedule" : "schedules"}, including paused`;
  return (
    <span
      className={styles.count}
      role="img"
      aria-label={label}
      title={label}
      data-schedule-count={row.workspace}
    >
      <HistoryIcon />
      {count}
    </span>
  );
}
export function TabName({ session, onName }: SideTabNameProps<string>) {
  const counts = useCounts();
  useEffect(() => {
    tabs.set(session, (tabs.get(session) ?? 0) + 1);
    refreshCounts();
    return () => {
      const remaining = (tabs.get(session) ?? 1) - 1;
      if (remaining) tabs.set(session, remaining);
      else tabs.delete(session);
      refreshCounts();
    };
  }, [session]);
  const n = counts?.sessions.find((s) => s.session === session)?.count;
  useEffect(() => {
    onName(n === undefined ? undefined : `Scheduler · ${n}`);
  }, [n, onName]);
  return null;
}
