import { useEffect, useState } from "react";
import {
  ChoiceRow,
  RowNote,
  RowList,
  SearchField,
  useHeld,
  useAction,
  type Held,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SessionPicker, type Target } from "./contract.ts";
import { Button, Input } from "./ui.tsx";
import styles from "./panel.module.css";

export function Picker({ target, choose }: { target?: Target; choose: (target?: Target) => void }) {
  const hold = useHeld(SessionPicker, {}, []);
  const [manual, setManual] = useState(false);
  const [id, setId] = useState("");
  if (target)
    return (
      <>
        <RowList>
          <ValueRow label="Session" description={target.name || "Untitled session"} />
          {target.project && <ValueRow label="Project" description={target.project} />}
        </RowList>
        <Button
          onClick={() => {
            choose();
            setManual(false);
          }}
        >
          Change session
        </Button>
      </>
    );
  if (manual)
    return (
      <>
        <label className={styles.manual}>
          Session ID
          <Input autoFocus name="session" maxLength={128} value={id} onValueChange={setId} />
        </label>
        <Button
          disabled={!/^[a-zA-Z0-9_-]+$/.test(id.trim())}
          onClick={() => choose({ session: id.trim() as Target["session"], name: id.trim(), project: "" })}
        >
          Use this ID
        </Button>
        <Button hierarchy="tertiary" onClick={() => setManual(false)}>
          Search recent sessions
        </Button>
      </>
    );
  return (
    <>
      {hold.kind === "ready" ? (
        <Recent held={hold.held} choose={choose} />
      ) : (
        <RowNote>{hold.kind === "loading" ? "Loading sessions…" : "Session list unavailable."}</RowNote>
      )}
      <Button hierarchy="tertiary" data-manual="" onClick={() => setManual(true)}>
        Enter session ID instead
      </Button>
    </>
  );
}
function Recent({ held, choose }: { held: Held<typeof SessionPicker>; choose: (target: Target) => void }) {
  const api = held.plain;
  const { overlap, error } = useAction(api);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<readonly Target[]>();
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const r = await overlap((ctx) => api.recent({}, ctx));
      if (!active) return;
      setRows(r.kind === "done" ? r.value : undefined);
      timer = setTimeout(load, 15000);
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, overlap]);
  const term = query.trim().toLowerCase();
  const matches = rows?.filter((t) =>
    [t.name, t.project, t.session].some((v) => v.toLowerCase().includes(term)),
  );
  return (
    <>
      <SearchField
        placeholder="Search recent sessions"
        value={query}
        onChange={setQuery}
        clearLabel="Clear search"
        data={{ "data-search-sessions": "" }}
      />
      {!matches ? (
        <RowNote>{error ? "Session list unavailable." : "Loading sessions…"}</RowNote>
      ) : !matches.length ? (
        <RowNote>No matching recent sessions.</RowNote>
      ) : (
        <div className={styles.targets}>
          <RowList>
            {matches.map((t) => {
              const duplicate = rows?.some(
                (x) => x.session !== t.session && x.name === t.name && x.project === t.project,
              );
              return (
                <ChoiceRow
                  Icon={undefined}
                  key={t.session}
                  data={{ "data-session-choice": t.session }}
                  name={t.name || "Untitled session"}
                  description={[t.project, duplicate && t.session].filter(Boolean).join(" · ")}
                  onChoose={() => choose(duplicate ? { ...t, name: `${t.name} · ${t.session}` } : t)}
                />
              );
            })}
          </RowList>
        </div>
      )}
    </>
  );
}
