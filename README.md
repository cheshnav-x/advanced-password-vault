# Advanced Password Vault

A password manager I made to learn how these things actually work. There are two versions in this repo: a web app (React + Express + SQLite) and a small command-line one written in C.

## Web version

You sign up with your email, get a 6-digit code, and then pick a 6-digit PIN. After that you can save passwords for different sites, search them, copy them, show/hide them and delete them.

What it does to keep your stuff safe:

- passwords are encrypted with AES-256-GCM before they go into the database
- the key comes from your PIN (scrypt) mixed with a secret key file on the server, and the key itself is never saved anywhere
- 5 wrong PINs locks the account, and every lockout is longer than the last one
- the vault locks itself after 5 minutes of no activity, and refreshing the page locks it too
- everything is saved in SQLite, so restarting the server doesn't wipe your data

Made with React 19, Vite and TypeScript for the frontend, and Node, Express, better-sqlite3 and Nodemailer for the backend.

```
server/   API, encryption, SQLite, emails
web/      React app
main.c, vault_store.c, vault.h   the C version
```

### Running it

You need Node 22.

First the server:

```
cd server
npm install
```

Then make a file called `server/.env`:

```
SMTP_USER=youremail@gmail.com
SMTP_PASS=your-gmail-app-password
PORT=3001
```

The password has to be a Gmail app password, not your normal one. If you skip the SMTP lines the codes just get printed in the server terminal, which is enough for testing.

Start the server and the web app in two terminals:

```
cd server
npm run dev
```

```
cd web
npm install
npm run dev
```

Then open http://localhost:5173.

To run it as a single app, build the web part first. The server will serve it by itself:

```
cd web
npm run build
cd ../server
npm run dev
```

That gives you the whole thing at http://127.0.0.1:3001.

### Putting it online for free

I didn't deploy it yet, but we can use Tailscale Funnel so we don't need a server or a domain. We can install Tailscale, turn on MagicDNS and HTTPS in its admin page, start the server, then run:

```
tailscale funnel --bg 3001
```

It gives you a public `https://....ts.net` link. It only works while your PC is on and the server is running.

### Backups

Two things matter: `server/data/vault.db` and `server/secret.key`. You need both to get your data back, and neither should ever go on GitHub.

## C version

A simple terminal version with sign up / login, add, list, search and delete, and it can save to a file.

```
gcc main.c vault_store.c -o vault
./vault
```

On Windows run `vault.exe`.

## Security stuff to know

- The web version's safety depends on `secret.key` staying private. A 6-digit PIN only has a million possibilities, so if someone gets both `vault.db` and `secret.key` they could guess it.
- The C version uses a basic XOR cipher I wrote for practice. It isn't real encryption, so don't put real passwords in it.
- Nobody has security-reviewed this. It's a learning project, so use it like one.
