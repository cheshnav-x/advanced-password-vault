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

const FILE = path.resolve(__dirname, "../data/vault.json");

function readAll(): Record<string, UserRecord> {
  if (!fs.existsSync(FILE)) return {};
  // A damaged file throws here, so it never gets silently overwritten.
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

export function findUser(email: string): UserRecord | undefined {
  return readAll()[email];
}

export function saveUser(email: string, user: UserRecord): void {
  const all = readAll();
  all[email] = user;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  // Write a temporary file first, then swap it in, so a crash can't corrupt the vault.
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(all, null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.tmp`, FILE);
}