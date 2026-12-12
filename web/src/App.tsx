import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, ApiError, Entry } from "./api";

const IDLE_LOCK_MS = 5 * 60_000;

export default function App() {
  // The token lives only in memory, so refreshing the page locks the vault.
  const [token, setToken] = useState("");
  const [notice, setNotice] = useState("");

  const lock = useCallback(
    (message: string) => {
      api("/logout", { method: "POST", token }).catch(() => {});
      setToken("");
      setNotice(message);
    },
    [token]
  );

  return token ? (
    <Vault token={token} onLock={lock} />
  ) : (
    <Auth
      notice={notice}
      onDone={(t) => {
        setNotice("");
        setToken(t);
      }}
    />
  );
}

function Auth({ notice, onDone }: { notice: string; onDone: (token: string) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [step, setStep] = useState<"email" | "code" | "pin">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [signupToken, setSignupToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function switchMode(next: "login" | "signup") {
    setMode(next);
    setStep("email");
    setCode("");
    setPin("");
    setConfirmPin("");
    setError("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api<{ token: string }>("/login", { body: { email, pin } });
        onDone(res.token);
      } else if (step === "email") {
        await api("/signup/send-code", { body: { email } });
        setStep("code");
      } else if (step === "code") {
        const res = await api<{ signupToken: string }>("/signup/verify-code", {
          body: { email, code },
        });
        setSignupToken(res.signupToken);
        setStep("pin");
      } else {
        if (pin !== confirmPin) throw new Error("The two PINs don't match");
        const res = await api<{ token: string }>("/signup/set-pin", { body: { signupToken, pin } });
        onDone(res.token);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const buttonText =
    mode === "login"
      ? "Log in"
      : step === "email"
        ? "Send code"
        : step === "code"
          ? "Verify code"
          : "Create vault";

  return (
    <main className="card narrow">
      <h1>Secure Vault</h1>
      <div className="tabs">
        <button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>
          Log in
        </button>
        <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => switchMode("signup")}>
          Sign up
        </button>
      </div>

      {notice && <p className="notice">{notice}</p>}

      <form onSubmit={submit}>
        {(mode === "login" || step === "email") && (
          <input
            type="email"
            placeholder="Email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        )}

        {mode === "signup" && step === "code" && (
          <>
            <p>Enter the 6-digit code sent to {email}.</p>
            <input
              key="code"
              inputMode="numeric"
              placeholder="6-digit code"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              maxLength={6}
              required
              autoFocus
            />
          </>
        )}

        {(mode === "login" || step === "pin") && (
          <PinInput placeholder={mode === "login" ? "6-digit PIN" : "Choose a 6-digit PIN"} value={pin} onChange={setPin} />
        )}

        {mode === "signup" && step === "pin" && (
          <PinInput placeholder="Type the PIN again" value={confirmPin} onChange={setConfirmPin} />
        )}

        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Please wait..." : buttonText}
        </button>

        {mode === "signup" && step !== "email" && (
          <button type="button" onClick={() => switchMode("signup")}>
            Start again
          </button>
        )}
      </form>

      {error && <p className="error">{error}</p>}
    </main>
  );
}

function PinInput(props: { placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="password"
      inputMode="numeric"
      autoComplete="off"
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ""))}
      minLength={6}
      maxLength={6}
      required
    />
  );
}

function Vault({ token, onLock }: { token: string; onLock: (message: string) => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState("");
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Runs a request and returns true if it worked.
  async function run(request: () => Promise<{ entries: Entry[] }>, success = "") {
    setError("");
    setStatus("");
    setBusy(true);
    try {
      setEntries((await request()).entries);
      setStatus(success);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onLock(err.message);
      else setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    run(() => api("/entries", { token }));
  }, [token]);

  // Lock after 5 minutes without any activity.
  useEffect(() => {
    let last = Date.now();
    const touch = () => (last = Date.now());
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"];
    events.forEach((name) => window.addEventListener(name, touch));
    const timer = setInterval(() => {
      if (Date.now() - last > IDLE_LOCK_MS) onLock("Locked after 5 minutes of inactivity.");
    }, 5000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, touch));
      clearInterval(timer);
    };
  }, [onLock]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => api("/entries", { token, body: { platform, label, password } }),
      "Password saved."
    );
    if (ok) {
      setPlatform("");
      setLabel("");
      setPassword("");
    }
  }

  function remove(item: Entry) {
    if (!window.confirm(`Delete the password for ${item.platform} (${item.label})?`)) return;
    run(() => api(`/entries/${item.id}`, { method: "DELETE", token }), "Deleted.");
  }

  async function copy(item: Entry) {
    try {
      await navigator.clipboard.writeText(item.password);
      setStatus(`Copied the password for ${item.platform}.`);
    } catch {
      setError("Could not copy. Use Show instead.");
    }
  }

  const query = search.toLowerCase();
  const filtered = entries.filter((item) => `${item.platform} ${item.label}`.toLowerCase().includes(query));

  return (
    <main className="card">
      <header>
        <h1>My passwords</h1>
        <button type="button" onClick={() => onLock("Vault locked.")}>
          Lock
        </button>
      </header>

      <form onSubmit={add} className="add">
        <input placeholder="Platform (e.g. GitHub)" value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={100} required />
        <input placeholder="Label / username" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} required />
        <input type="password" placeholder="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required />
        <button type="submit" className="primary" disabled={busy}>
          Add
        </button>
      </form>

      <input type="search" placeholder="Search by platform or label" value={search} onChange={(e) => setSearch(e.target.value)} />

      {status && <p className="notice">{status}</p>}
      {error && <p className="error">{error}</p>}
      {!busy && filtered.length === 0 && <p>{entries.length ? "No matches." : "No passwords saved yet."}</p>}

      <ul>
        {filtered.map((item) => (
          <li key={item.id}>
            <div className="info">
              <strong>{item.platform}</strong>
              <span>{item.label}</span>
              <code>{shown === item.id ? item.password : "••••••••"}</code>
            </div>
            <div className="actions">
              <button type="button" onClick={() => setShown(shown === item.id ? "" : item.id)}>
                {shown === item.id ? "Hide" : "Show"}
              </button>
              <button type="button" onClick={() => copy(item)}>
                Copy
              </button>
              <button type="button" onClick={() => remove(item)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}