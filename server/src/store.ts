import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { Sealed } from "./crypto";

export interface Attempts {
  failed: number;
  lockouts: number;
  lockedUntil: number;
}

export interface UserRecord extends Sealed, Attempts {
  salt: string;
}

const DATA_DIR = path.resolve(__dirname, "../data");
const DB_FILE = path.join(DATA_DIR, "vault.db");
// The old JSON store. If it exists, its accounts are imported once.
const LEGACY_JSON = path.join(DATA_DIR, "vault.json");

interface Row {
  email: string;
  salt: string;
  iv: string;
  tag: string;
  data: string;
  failed: number;
  lockouts: number;
  locked_until: number;
}

interface Store {
  db: Database.Database;
  select: Database.Statement;
  upsert: Database.Statement;
}

let store: Store | undefined;

function toParams(email: string, user: UserRecord) {
  return {
    email,
    salt: user.salt,
    iv: user.iv,
    tag: user.tag,
    data: user.data,
    failed: user.failed,
    lockouts: user.lockouts,
    lockedUntil: user.lockedUntil,
  };
}

// The database only ever holds the encrypted vault (iv + tag + data), never a
// readable password. Opening it is lazy so that crypto.ts can check for an
// existing database before this file creates one.
function getStore(): Store {
  if (store) return store;

  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const db = new Database(DB_FILE);
  try {
    fs.chmodSync(DB_FILE, 0o600);
  } catch {
    // Not supported on every system (e.g. Windows). Safe to ignore.
  }

  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        email        TEXT PRIMARY KEY,
        salt         TEXT NOT NULL,
        iv           TEXT NOT NULL,
        tag          TEXT NOT NULL,
        data         TEXT NOT NULL,
        failed       INTEGER NOT NULL DEFAULT 0,
        lockouts     INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0
      )
    `);

    const next: Store = {
      db,
      select: db.prepare(
        "SELECT email, salt, iv, tag, data, failed, lockouts, locked_until FROM users WHERE email = ?"
      ),
      upsert: db.prepare(`
        INSERT INTO users (email, salt, iv, tag, data, failed, lockouts, locked_until)
        VALUES (@email, @salt, @iv, @tag, @data, @failed, @lockouts, @lockedUntil)
        ON CONFLICT(email) DO UPDATE SET
          salt = excluded.salt,
          iv = excluded.iv,
          tag = excluded.tag,
          data = excluded.data,
          failed = excluded.failed,
          lockouts = excluded.lockouts,
          locked_until = excluded.locked_until
      `),
    };

    importLegacyJson(next);
    store = next;
    return next;
  } catch (err) {
    db.close();
    throw err;
  }
}

// One-time move of accounts from data/vault.json into the database.
function importLegacyJson({ db }: Store): void {
  if (!fs.existsSync(LEGACY_JSON)) return;

  // A damaged file throws here, so the server refuses to start instead of losing accounts.
  const legacy = JSON.parse(fs.readFileSync(LEGACY_JSON, "utf8")) as Record<string, UserRecord>;
  const insertMissing = db.prepare(`
    INSERT OR IGNORE INTO users (email, salt, iv, tag, data, failed, lockouts, locked_until)
    VALUES (@email, @salt, @iv, @tag, @data, @failed, @lockouts, @lockedUntil)
  `);

  const entries = Object.entries(legacy);
  db.transaction(() => {
    for (const [email, user] of entries) {
      insertMissing.run(
        toParams(email, {
          ...user,
          failed: user.failed ?? 0,
          lockouts: user.lockouts ?? 0,
          lockedUntil: user.lockedUntil ?? 0,
        })
      );
    }
  })();

  // Keep the old file as a backup, but make sure it is not imported again.
  fs.renameSync(LEGACY_JSON, `${LEGACY_JSON}.migrated`);
  console.log(`Imported ${entries.length} account(s) from vault.json into vault.db`);
}

/** Opens the database now, so problems show up at startup instead of on the first request. */
export function initStore(): void {
  getStore();
}

/** Closes the database cleanly. Call this when the server shuts down. */
export function closeStore(): void {
  store?.db.close();
  store = undefined;
}

export function findUser(email: string): UserRecord | undefined {
  const row = getStore().select.get(email) as Row | undefined;
  if (!row) return undefined;
  return {
    salt: row.salt,
    iv: row.iv,
    tag: row.tag,
    data: row.data,
    failed: row.failed,
    lockouts: row.lockouts,
    lockedUntil: row.locked_until,
  };
}

// Inserts a new account or updates an existing one. SQLite commits each statement
// atomically, so a crash can't leave a half-written vault.
export function saveUser(email: string, user: UserRecord): void {
  getStore().upsert.run(toParams(email, user));
}