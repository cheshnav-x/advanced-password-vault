import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface Entry {
  id: string;
  platform: string;
  label: string;
  password: string;
}

export interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

// A random key kept outside the data folder. Without it, a stolen vault.db
// cannot be used to guess PINs.
const SECRET_FILE = path.resolve(__dirname, "../secret.key");
// If either of these exists, accounts were already created with the current secret.key.
const DATA_FILES = [
  path.resolve(__dirname, "../data/vault.db"),
  path.resolve(__dirname, "../data/vault.json"), // older versions stored accounts here
];

function loadSecret(): Buffer {
  if (!fs.existsSync(SECRET_FILE)) {
    if (DATA_FILES.some((file) => fs.existsSync(file))) {
      throw new Error("secret.key is missing. Restore it, or delete the data folder to start over.");
    }
    fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32), { mode: 0o600 });
  }
  const secret = fs.readFileSync(SECRET_FILE);
  if (secret.length !== 32) throw new Error("secret.key is damaged");
  return secret;
}

const SECRET = loadSecret();

// Turns the PIN into a 256-bit encryption key (deliberately slow).
export function deriveKey(pin: string, salt: Buffer): Promise<Buffer> {
  const peppered = crypto.createHmac("sha256", SECRET).update(pin).digest();
  const options = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  return new Promise((resolve, reject) => {
    crypto.scrypt(peppered, salt, 32, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export function encrypt(key: Buffer, email: string, entries: Entry[]): Sealed {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(email));
  const data = Buffer.concat([cipher.update(JSON.stringify(entries), "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

// Throws if the key is wrong or the file was tampered with.
export function decrypt(key: Buffer, email: string, sealed: Sealed): Entry[] {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(email));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(sealed.data, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(plain.toString("utf8")) as Entry[];
}