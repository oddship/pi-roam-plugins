import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Job } from "./engine.ts";

type Rows = Map<string, { position: number; body: string }>;
type Snapshot = { revision: number; rows: Rows; legacy?: string };

function legacyText(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function identify(job: Job) {
  const id = job?.schedule?.id;
  if (typeof id !== "string" || !id || id.includes("\0")) throw Error("Invalid scheduler job ID");
  return id;
}

// One store per engine, in the server's trusted private data directory. Engine
// validates the full job schema before saving (including on legacy import).
export class JobStore {
  private readonly db: DatabaseSync;
  private readonly legacy: string;
  private snapshot: Snapshot | undefined;

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    this.legacy = join(folder, "jobs.json");
    const path = join(folder, "jobs.sqlite");
    closeSync(openSync(path, "a", 0o600));
    this.db = new DatabaseSync(path);
  }

  private transaction<T>(write: boolean, work: () => T): T {
    this.db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private metadata() {
    if (!this.db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) return { revision: 0, size: 0 };
    const records = this.db.prepare("SELECT version, revision, size FROM scheduler_state").all();
    const row = records[0];
    if (
      records.length !== 1 ||
      row?.version !== 3 ||
      typeof row.revision !== "number" ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 1 ||
      typeof row.size !== "number"
    )
      throw Error("Invalid scheduler metadata");
    return { revision: row.revision, size: row.size };
  }

  read(): unknown {
    this.snapshot = undefined;
    const result = this.transaction(false, () => {
      const { revision, size } = this.metadata();
      const rows: Rows = new Map();
      if (!revision) {
        const legacy = legacyText(this.legacy);
        const state = legacy === undefined ? undefined : JSON.parse(legacy);
        if (legacy !== undefined && (!Array.isArray(state?.jobs) || ![1, 2, 3].includes(state.version)))
          throw Error("Invalid legacy scheduler state");
        return { state, snapshot: { revision, rows, ...(legacy === undefined ? {} : { legacy }) } };
      }
      const jobs: unknown[] = [];
      for (const { id, position, body } of this.db
        .prepare("SELECT * FROM jobs ORDER BY position")
        .iterate()) {
        if (typeof id !== "string" || position !== rows.size || typeof body !== "string" || rows.has(id))
          throw Error("Invalid scheduler row");
        const job = JSON.parse(body);
        if (identify(job) !== id) throw Error("Mismatched scheduler job ID");
        rows.set(id, { position, body });
        jobs.push(job);
      }
      if (size !== jobs.length) throw Error("Incomplete scheduler state");
      return { state: { version: 3, jobs }, snapshot: { revision, rows } };
    });
    this.snapshot = result.snapshot;
    return result.state;
  }

  save(jobs: readonly Job[]): void {
    const previous = this.snapshot;
    if (!previous) throw Error("Read scheduler state before saving");
    const rows: Rows = new Map();
    for (const job of jobs) {
      const id = identify(job);
      if (rows.has(id)) throw Error("Duplicate scheduler job ID");
      rows.set(id, { position: rows.size, body: JSON.stringify(job) });
    }
    this.snapshot = this.transaction(true, () => {
      const { revision } = this.metadata();
      if (revision !== previous.revision || (!revision && legacyText(this.legacy) !== previous.legacy))
        throw Error("Stale scheduler state; reload before saving");
      if (!revision) {
        this.db.exec(`
          CREATE TABLE jobs(id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL) STRICT;
          CREATE TABLE scheduler_state(version INTEGER, revision INTEGER, size INTEGER) STRICT;
          INSERT INTO scheduler_state VALUES(3, 0, 0);
        `);
      }
      let changed = !revision;
      const remove = this.db.prepare("DELETE FROM jobs WHERE id = ?");
      const put = this.db.prepare(`INSERT INTO jobs VALUES(?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET position = excluded.position, body = excluded.body`);
      for (const id of previous.rows.keys()) {
        if (rows.has(id)) continue;
        remove.run(id);
        changed = true;
      }
      for (const [id, { position, body }] of rows) {
        const old = previous.rows.get(id);
        if (old?.position === position && old.body === body) continue;
        put.run(id, position, body);
        changed = true;
      }
      if (!changed) return previous;
      this.db.prepare("UPDATE scheduler_state SET revision = revision + 1, size = ?").run(rows.size);
      return { revision: revision + 1, rows };
    });
  }

  close(): void {
    this.db.close();
  }
}
