# Advanced Password Vault

A password vault built two ways:

- **Web app** (`server/` + `web/`): sign up with an email code, protect your vault with a 6-digit PIN, and store passwords encrypted in a SQLite database.
- **Command-line app** (C, in the project root): a small terminal vault that saves entries to a local file.

This is a learning project. The web app uses standard, well-tested cryptography. The C version uses a simple home-made cipher and is **not** secure (see [Security notes](#security-notes)).

---

## Web app

### Features

- Sign up with email verification (6-digit code, expires after 5 minutes, limited tries)
- Log in with email and a 6-digit PIN
- Add, search, show, copy and delete saved passwords
- Vault is encrypted with **AES-256-GCM**; the key is derived from your PIN with **scrypt** plus a secret server-side key (`secret.key`)
- Accounts and encrypted vaults are stored in **SQLite** (`better-sqlite3`), so nothing is lost when the server restarts
- Brute-force protection: 5 wrong PINs lock the account, and each lockout is longer than the last (15 minutes, doubling, up to 24 hours)
- Weak PINs (like `111111` or `123456`) are rejected
- Sign-up replies look the same whether or not an email already has an account
- Sessions expire after 15 minutes, and the page locks itself after 5 minutes of inactivity
- The session token is kept in memory only, so refreshing the page locks the vault

### Tech stack

| Part | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript (run with `tsx`) |
| Database | SQLite via `better-sqlite3` |
| Email | Nodemailer (SMTP, for example Gmail with an app password) |
| Crypto | Node `crypto`: scrypt, HMAC-SHA256, AES-256-GCM |

### Project structure

```
advanced-password-vault/
├── main.c, vault_store.c, vault.h   C command-line version
├── server/
│   ├── src/
│   │   ├── index.ts     API routes, sessions, lockouts
│   │   ├── crypto.ts    key derivation, encrypt/decrypt, secret.key
│   │   ├── store.ts     SQLite storage
│   │   └── mail.ts      verification emails
│   ├── data/            vault.db is created here (not committed)
│   └── secret.key       created on first run (not committed)
└── web/
    └── src/             React app (App.tsx, api.ts, styles.css)
```

### Getting started

You need **Node.js 22** (LTS) and npm.

**1. Install the server and create its settings file**

```bash
cd server
npm install
```

Create `server/.env`:

```
SMTP_USER=your@gmail.com
SMTP_PASS=your-app-password
PORT=3001
```

Use a Gmail [app password](https://myaccount.google.com/apppasswords), not your normal password. If you leave the SMTP values out, the verification codes are printed in the server console instead of being emailed, which is handy for testing.

**2. Run in development**

```bash
# terminal 1
cd server
npm run dev

# terminal 2
cd web
npm install
npm run dev
```

Open http://localhost:5173. Vite forwards `/api` requests to the server on port 3001.

**3. Run as one app (production style)**

```bash
cd web
npm run build

cd ../server
npm run dev
```

The server serves the built website from `web/dist`, so everything is available at http://127.0.0.1:3001.

### Making it reachable from the internet (free)

You can share the app from your own computer with [Tailscale Funnel](https://tailscale.com/kb/1223/funnel):

1. Install Tailscale and sign in. In the admin console, turn on MagicDNS and HTTPS certificates.
2. Start the server as shown above.
3. Run:

```bash
tailscale funnel --bg 3001
```

Tailscale prints a public `https://...ts.net` address. The vault is only reachable while your computer is on and the server is running.

### Backups

Everything you need to restore a vault is in two places:

- `server/data/vault.db`
- `server/secret.key`

Keep copies of **both** somewhere safe. Without `secret.key`, the database cannot be decrypted. Never commit either one to Git.

---

## Command-line app (C)

A simple terminal vault with sign-up and login prompts, plus add, list, search and delete. Entries can be saved to a file (`vault.dat`) with an atomic save, so a crash can't leave a half-written file.

Build and run:

```bash
gcc main.c vault_store.c -o vault
./vault          # on Windows: vault.exe
```

---

## Security notes

- **Web app:** your passwords are encrypted in the database, and the key is never stored. Security depends on `secret.key` staying private. A 6-digit PIN has only a million possible values, so if someone steals both `vault.db` and `secret.key`, they could guess it offline. Keep them apart and keep `secret.key` out of Git, backups you share, and screenshots.
- **C version:** it hashes with FNV-1a and encrypts with a simple XOR keystream. That is fine for learning, but it is not real encryption. Don't store real passwords in it.
- Sessions and email codes live in memory, so restarting the server logs everyone out.
- This project has not had a professional security review. Use it for learning and personal projects, and treat anything you put in it accordingly.

## Suggested `.gitignore`

```
node_modules/
dist/
.env
secret.key
data/
*.exe
```
