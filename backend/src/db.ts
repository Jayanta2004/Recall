import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { sampleDeck } from "./sample.js";
import type { Database } from "./types.js";

/**
 * Where each user's data is kept: one JSON document per user, plus the daily AI counts.
 * Locally that's files in backend/data; when DATABASE_URL is set (e.g. Neon), it's Postgres.
 */
export interface Backend {
  readonly kind: "files" | "database";
  read(id: string): Promise<Database | null>;
  write(id: string, data: Database): Promise<void>;
  exists(id: string): Promise<boolean>;
  /** Count one AI request for this visitor today. False if they're already at the limit. */
  chargeAi(visitor: string, limit: number): Promise<boolean>;
  /** Give back a request that failed. */
  refundAi(visitor: string): Promise<void>;
}

const today = () => new Date().toISOString().slice(0, 10);

/** A user ID is a random UUID. Anything else is rejected, so it is always safe in a file path or query. */
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isUserId = (s: unknown): s is string => typeof s === "string" && USER_ID.test(s);

// ---------- files (local use) ----------

export class FileBackend implements Backend {
  readonly kind = "files";
  private aiUse = new Map<string, { day: string; count: number }>();

  constructor(private dir: string) {}

  private file(id: string) {
    if (!isUserId(id)) throw new Error("Invalid user ID");
    return path.join(this.dir, `${id}.json`);
  }

  async read(id: string) {
    try {
      return JSON.parse(await readFile(this.file(id), "utf8")) as Database;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  /** Written via a temp file + rename, so a crash mid-write can't corrupt it. */
  async write(id: string, data: Database) {
    const file = this.file(id);
    await mkdir(this.dir, { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(data));
    await rename(tmp, file);
  }

  async exists(id: string) {
    if (!isUserId(id)) return false;
    try {
      await access(this.file(id));
      return true;
    } catch {
      return false;
    }
  }

  async chargeAi(visitor: string, limit: number) {
    const day = today();
    const u = this.aiUse.get(visitor);
    const entry = u && u.day === day ? u : { day, count: 0 };
    if (entry.count >= limit) return false;
    entry.count++;
    this.aiUse.set(visitor, entry);
    if (this.aiUse.size > 50_000) this.aiUse.clear();
    return true;
  }

  async refundAi(visitor: string) {
    const u = this.aiUse.get(visitor);
    if (u && u.count > 0) u.count--;
  }

  /**
   * One-time upgrade: the single shared db.json from earlier versions becomes one
   * user's data. Returns that user's key so its owner can open it, or null.
   */
  async migrateLegacy(legacyFile: string): Promise<string | null> {
    try {
      await access(legacyFile);
    } catch {
      return null;
    }
    const id = randomUUID();
    await mkdir(this.dir, { recursive: true });
    await rename(legacyFile, this.file(id));
    return id;
  }
}

// ---------- Postgres (deployed, e.g. Neon) ----------

export class PgBackend implements Backend {
  readonly kind = "database";
  readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({
      connectionString,
      max: 5,
      // Close idle connections before Neon suspends, so none go stale while it sleeps.
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
    // A dropped idle connection must not crash the server; the pool replaces it.
    this.pool.on("error", (err) => console.error("Database connection error:", err.message));
  }

  /** Create the tables on first run. */
  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS recall_users (
        id uuid PRIMARY KEY,
        data jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS recall_ai_usage (
        visitor text NOT NULL,
        day date NOT NULL,
        count integer NOT NULL,
        PRIMARY KEY (visitor, day)
      );
      DELETE FROM recall_ai_usage WHERE day < current_date - 2;
    `);
    return this;
  }

  async read(id: string) {
    if (!isUserId(id)) throw new Error("Invalid user ID");
    const r = await this.pool.query<{ data: Database }>("SELECT data FROM recall_users WHERE id = $1", [id]);
    return r.rows[0]?.data ?? null;
  }

  async write(id: string, data: Database) {
    if (!isUserId(id)) throw new Error("Invalid user ID");
    await this.pool.query(
      `INSERT INTO recall_users (id, data, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [id, JSON.stringify(data)],
    );
  }

  /** Add a user only if that key isn't in the database yet. True if it was added. */
  async insertIfMissing(id: string, data: Database) {
    const r = await this.pool.query("INSERT INTO recall_users (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING", [
      id,
      JSON.stringify(data),
    ]);
    return r.rowCount === 1;
  }

  async exists(id: string) {
    if (!isUserId(id)) return false;
    const r = await this.pool.query("SELECT 1 FROM recall_users WHERE id = $1", [id]);
    return r.rowCount === 1;
  }

  async chargeAi(visitor: string, limit: number) {
    // One atomic statement: add 1 unless the visitor is already at the limit.
    const r = await this.pool.query(
      `INSERT INTO recall_ai_usage (visitor, day, count) VALUES ($1, $2, 1)
       ON CONFLICT (visitor, day) DO UPDATE SET count = recall_ai_usage.count + 1
       WHERE recall_ai_usage.count < $3
       RETURNING count`,
      [visitor, today(), limit],
    );
    return r.rowCount === 1;
  }

  async refundAi(visitor: string) {
    await this.pool.query("UPDATE recall_ai_usage SET count = count - 1 WHERE visitor = $1 AND day = $2 AND count > 0", [visitor, today()]);
  }
}

// ---------- per-user cache ----------

/**
 * One user's data, held in memory and saved after each change.
 * Saves are queued so they never overlap. A new user's data isn't saved until
 * they change something, so visitors who only look around leave nothing behind.
 */
export class Store {
  private data!: Database;
  private writing: Promise<void> = Promise.resolve();

  constructor(private backend: Backend, private id: string) {}

  async load() {
    this.data = (await this.backend.read(this.id)) ?? { version: 1, decks: [sampleDeck()], reviews: [] };
    return this;
  }

  get db(): Database {
    return this.data;
  }

  /** Run a change, then persist it. */
  async mutate<T>(fn: (db: Database) => T): Promise<T> {
    const result = fn(this.data);
    await this.save();
    return result;
  }

  private save() {
    // Keep the queue going even if one save fails; the caller still sees the error.
    const next = this.writing.catch(() => {}).then(() => this.backend.write(this.id, this.data));
    this.writing = next;
    return next;
  }
}

/** Keeps one Store per user, loading each on first use and keeping the most recent ones in memory. */
export class UserStores {
  private cache = new Map<string, Promise<Store>>();

  constructor(readonly backend: Backend, private maxCached = 500) {}

  get(id: string): Promise<Store> {
    if (!isUserId(id)) throw new Error("Invalid user ID");
    let store = this.cache.get(id);
    if (store) {
      // Mark as recently used.
      this.cache.delete(id);
    } else {
      store = new Store(this.backend, id).load();
      store.catch(() => this.cache.delete(id));
    }
    this.cache.set(id, store);
    if (this.cache.size > this.maxCached) this.cache.delete(this.cache.keys().next().value!);
    return store;
  }

  /** True if this user has saved anything (checks storage, not the cache). */
  exists(id: string) {
    return this.backend.exists(id);
  }
}

export const uid = () => randomUUID();
