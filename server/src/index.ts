import "dotenv/config";
import crypto from "node:crypto";
import express, { NextFunction, Request, Response } from "express";
import { decrypt, deriveKey, encrypt, Entry } from "./crypto";
import { sendAccountExistsMail, sendCodeMail } from "./mail";
import { Attempts, closeStore, findUser, initStore, saveUser } from "./store";

const MINUTE = 60_000;
const SESSION_MS = 15 * MINUTE;
const MAX_TRIES = 5;

// Kept in memory only: restarting the server logs everyone out.
const codes = new Map<string, { code: string; sentAt: number; tries: number }>();
const signups = new Map<string, { email: string; expiresAt: number }>();
const sessions = new Map<string, { email: string; key: Buffer; expiresAt: number }>();
const unknownAttempts = new Map<string, Attempts>();

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const newToken = () => crypto.randomBytes(32).toString("hex");

function readText(value: unknown, name: string, max: number): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `${name} is required`);
  if (value.length > max) throw new HttpError(400, `${name} is too long`);
  return value;
}

function readEmail(value: unknown): string {
  const email = readText(value, "Email", 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email");
  return email;
}

function readPin(value: unknown): string {
  if (typeof value !== "string" || !/^\d{6}$/.test(value)) {
    throw new HttpError(400, "PIN must be exactly 6 digits");
  }
  return value;
}

function isWeakPin(pin: string): boolean {
  return /^(\d)\1{5}$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin);
}

function startSession(email: string, key: Buffer): string {
  const token = newToken();
  sessions.set(token, { email, key, expiresAt: Date.now() + SESSION_MS });
  return token;
}

function requireSession(req: Request) {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  const session = sessions.get(token);
  if (!session || Date.now() > session.expiresAt) {
    sessions.delete(token);
    throw new HttpError(401, "Session expired. Please log in again");
  }
  session.expiresAt = Date.now() + SESSION_MS;
  return { token, ...session };
}

function openVault(email: string, key: Buffer) {
  const user = findUser(email);
  if (!user) throw new HttpError(401, "Account not found");
  return { user, entries: decrypt(key, email, user) };
}

function storeVault(email: string, key: Buffer, entries: Entry[]): void {
  const { user } = openVault(email, key);
  saveUser(email, { ...user, ...encrypt(key, email, entries) });
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

type Handler = (req: Request, res: Response) => unknown;
const route = (handler: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await handler(req, res);
  } catch (err) {
    next(err);
  }
};

// ---------- Sign up: email -> code -> PIN ----------

app.post("/api/signup/send-code", route(async (req, res) => {
  const email = readEmail(req.body.email);
  const previous = codes.get(email);
  if (previous && Date.now() - previous.sentAt < MINUTE) {
    throw new HttpError(429, "Wait a minute before asking for another code");
  }

  const exists = Boolean(findUser(email));
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  // For an existing account no code can match, but the reply looks the same.
  codes.set(email, { code: exists ? "" : code, sentAt: Date.now(), tries: 0 });

  try {
    await (exists ? sendAccountExistsMail(email) : sendCodeMail(email, code));
  } catch (err) {
    codes.delete(email);
    console.error("Email failed:", (err as Error).message);
    throw new HttpError(502, "Could not send the email. Check SMTP_USER and SMTP_PASS in .env");
  }
  res.json({ ok: true });
}));

app.post("/api/signup/verify-code", route((req, res) => {
  const email = readEmail(req.body.email);
  const record = codes.get(email);
  if (!record || Date.now() - record.sentAt > 5 * MINUTE || record.tries >= MAX_TRIES) {
    throw new HttpError(400, "Code expired. Request a new one");
  }
  record.tries++;
  if (req.body.code !== record.code) throw new HttpError(400, "Wrong code");

  codes.delete(email);
  const signupToken = newToken();
  signups.set(signupToken, { email, expiresAt: Date.now() + 10 * MINUTE });
  res.json({ signupToken });
}));

app.post("/api/signup/set-pin", route(async (req, res) => {
  const signupToken = String(req.body.signupToken);
  const signup = signups.get(signupToken);
  if (!signup || Date.now() > signup.expiresAt) {
    throw new HttpError(401, "Sign-up expired. Start again");
  }
  const pin = readPin(req.body.pin);
  if (isWeakPin(pin)) throw new HttpError(400, "That PIN is too easy to guess");

  const salt = crypto.randomBytes(16);
  const key = await deriveKey(pin, salt);
  if (findUser(signup.email)) throw new HttpError(409, "Account already exists. Log in instead");

  saveUser(signup.email, {
    salt: salt.toString("base64"),
    ...encrypt(key, signup.email, []),
    failed: 0,
    lockouts: 0,
    lockedUntil: 0,
  });
  signups.delete(signupToken);
  res.json({ token: startSession(signup.email, key) });
}));

// ---------- Log in ----------

app.post("/api/login", route(async (req, res) => {
  const email = readEmail(req.body.email);
  const pin = readPin(req.body.pin);
  const user = findUser(email);
  const attempts: Attempts =
    user ?? unknownAttempts.get(email) ?? { failed: 0, lockouts: 0, lockedUntil: 0 };

  const wait = Math.ceil((attempts.lockedUntil - Date.now()) / MINUTE);
  if (wait > 0) throw new HttpError(429, `Too many wrong PINs. Try again in ${wait} min`);

  // Count the attempt BEFORE the slow step, so parallel guesses can't slip past.
  attempts.failed++;
  if (attempts.failed >= MAX_TRIES) {
    attempts.failed = 0;
    attempts.lockouts++;
    const minutes = Math.min(15 * 2 ** (attempts.lockouts - 1), 24 * 60);
    attempts.lockedUntil = Date.now() + minutes * MINUTE;
  }
  if (user) saveUser(email, user);
  else unknownAttempts.set(email, attempts);

  const salt = user ? Buffer.from(user.salt, "base64") : crypto.randomBytes(16);
  const key = await deriveKey(pin, salt);
  const fresh = findUser(email);
  try {
    if (!user || !fresh) throw new Error("no account");
    decrypt(key, email, fresh); // only succeeds with the right PIN
  } catch {
    throw new HttpError(401, "Wrong email or PIN");
  }

  saveUser(email, { ...fresh, failed: 0, lockouts: 0, lockedUntil: 0 });
  res.json({ token: startSession(email, key) });
}));

app.post("/api/logout", route((req, res) => {
  sessions.delete(requireSession(req).token);
  res.json({ ok: true });
}));

// ---------- Saved passwords ----------

app.get("/api/entries", route((req, res) => {
  const { email, key } = requireSession(req);
  res.json({ entries: openVault(email, key).entries });
}));

app.post("/api/entries", route((req, res) => {
  const { email, key } = requireSession(req);
  const entry: Entry = {
    id: crypto.randomUUID(),
    platform: readText(req.body.platform, "Platform", 100).trim(),
    label: readText(req.body.label, "Label", 100).trim(),
    password: readText(req.body.password, "Password", 200),
  };
  const { entries } = openVault(email, key);
  if (entries.length >= 500) throw new HttpError(400, "Vault is full");
  entries.push(entry);
  storeVault(email, key, entries);
  res.json({ entries });
}));

app.delete("/api/entries/:id", route((req, res) => {
  const { email, key } = requireSession(req);
  const entries = openVault(email, key).entries.filter((e) => e.id !== req.params.id);
  storeVault(email, key, entries);
  res.json({ entries });
}));

app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status ?? 500;
  if (status === 500) console.error(err.message);
  res.status(status).json({ error: status === 500 ? "Something went wrong on the server" : err.message });
});

// Open the database before accepting requests (also imports an old vault.json once).
initStore();

const port = Number(process.env.PORT || 3001);
app.listen(port, "127.0.0.1", () => console.log(`Vault server running on http://127.0.0.1:${port}`));

// Close the database cleanly on Ctrl+C or when the process is stopped.
function shutdown(): void {
  closeStore();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);