import { useEffect, useState, type FormEvent } from "react";
import { ApiError, createWebsite, listWebsites, loginAdmin, logoutAdmin, resetWebsiteCode, type WebsiteSummary } from "./api";
import { Icon } from "./icons";
import { clientHosts } from "./hosts";
import { publicOrigins } from "../worker/route";

type Revealed = { slug: string; code: string; editorUrl: string; action: "created" | "reset" };

export function AdminHome({ themeLabel, onToggleTheme }: { themeLabel: string; onToggleTheme: () => void }) {
  const [phase, setPhase] = useState<"loading" | "out" | "in">("loading");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const [websites, setWebsites] = useState<WebsiteSummary[]>([]);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState("");
  const [createPending, setCreatePending] = useState(false);
  const [resetSlug, setResetSlug] = useState<string | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetPending, setResetPending] = useState(false);
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listWebsites()
      .then((rows) => {
        if (cancelled) return;
        setWebsites(rows);
        setPhase("in");
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (caught instanceof ApiError && (caught.status === 401 || caught.status === 404)) {
          setPhase("out");
          return;
        }
        setLoadError(caught instanceof Error ? caught.message : "Could not load websites.");
        setPhase("out");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    setLoginPending(true);
    setLoginError("");
    try {
      await loginAdmin(password);
      setPassword("");
      setWebsites(await listWebsites());
      setPhase("in");
    } catch (caught) {
      setLoginError(caught instanceof Error ? caught.message : "Could not log in.");
    } finally {
      setLoginPending(false);
    }
  }

  async function logout() {
    await logoutAdmin().catch(() => undefined);
    setWebsites([]);
    setRevealed(null);
    setResetSlug(null);
    setPhase("out");
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setCreatePending(true);
    setCreateError("");
    setCopied(null);
    try {
      const session = await createWebsite(name.trim());
      if (!session.code) {
        setCreateError("The website was created, but no website-edit-code was returned.");
        return;
      }
      setName("");
      setResetSlug(null);
      setRevealed({ slug: session.slug, code: session.code, editorUrl: session.editorUrl, action: "created" });
      setWebsites(await listWebsites());
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setPhase("out");
        return;
      }
      setCreateError(caught instanceof Error ? caught.message : "Could not create the website.");
    } finally {
      setCreatePending(false);
    }
  }

  async function reset(event: FormEvent) {
    event.preventDefault();
    if (!resetSlug) return;
    setResetPending(true);
    setResetError("");
    setCopied(null);
    try {
      const result = await resetWebsiteCode(resetSlug);
      setRevealed({ slug: result.slug, code: result.code, editorUrl: result.editorUrl, action: "reset" });
      setResetSlug(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setPhase("out");
        return;
      }
      setResetError(caught instanceof Error ? caught.message : "Could not reset the website-edit-code.");
    } finally {
      setResetPending(false);
    }
  }

  async function copy(value: string, kind: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="gate">
      <header className="gate-bar">
        <span>Shipped</span>
        <span className="gate-bar-actions">
          {phase === "in" ? (
            <button type="button" className="btn secondary" onClick={() => void logout()}>
              Log out
            </button>
          ) : null}
          <button type="button" className="gate-theme" onClick={onToggleTheme} title="Switch color theme">
            <Icon name="color-mode" />
            {themeLabel}
          </button>
        </span>
      </header>
      {phase === "loading" ? (
        <main className="gate-main">
          <p className="gate-kicker">Shipped</p>
        </main>
      ) : null}
      {phase === "out" ? (
        <main className="gate-main">
          <p className="gate-kicker">Shipped</p>
          <h1>A private address for every website.</h1>
          <p className="gate-lead">
            Create a website, then hand someone its editor address and a website-edit-code. They can change that website. The list of websites stays here.
          </p>
          <form className="gate-login" onSubmit={login}>
            <label>
              Administrator password
              <input
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <button className="btn" type="submit" disabled={loginPending}>
              {loginPending ? "Logging in…" : "Log in"}
            </button>
            {loginError ? <p className="form-error">{loginError}</p> : null}
            {loadError ? <p className="form-error">{loadError}</p> : null}
          </form>
        </main>
      ) : null}
      {phase === "in" ? (
        <main className="gate-main gate-console">
          <h1>Websites</h1>
          <form className="gate-create" onSubmit={create}>
            <label>
              Name
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="blue-otter"
                required
              />
            </label>
            <button className="btn" type="submit" disabled={createPending}>
              {createPending ? "Creating…" : "Create website"}
            </button>
          </form>
          {createError ? <p className="form-error">{createError}</p> : null}
          {websites.length === 0 ? <p className="gate-lead">No websites yet.</p> : null}
          {websites.length > 0 ? (
            <ul className="website-list">
              {websites.map((website) => {
                const urls = publicOrigins(location.href, clientHosts());
                const site = `${urls.sites}/${website.slug}/`;
                const editor = `${urls.editor}/${website.slug}`;
                return (
                  <li className="website-row" key={website.slug}>
                    <span className="website-name">{website.slug}</span>
                    <span className="website-actions">
                      <a className="btn secondary" href={site} target="_blank" rel="noreferrer">
                        Open
                      </a>
                      <button type="button" className="btn secondary" onClick={() => void copy(editor, `${website.slug}:editor`)}>
                        {copied === `${website.slug}:editor` ? "Copied" : "Copy editor address"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setRevealed(null);
                          setResetError("");
                          setResetSlug(website.slug);
                        }}
                      >
                        Reset
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {resetSlug ? (
            <form className="join-panel" onSubmit={reset}>
              <p className="welcome-status">Reset the website-edit-code for {resetSlug}. The previous one will stop working.</p>
              <button className="btn" type="submit" disabled={resetPending}>
                {resetPending ? "Resetting…" : "Reset website-edit-code"}
              </button>
              {resetError ? <p className="form-error">{resetError}</p> : null}
            </form>
          ) : null}
          {revealed ? (
            <div className="join-panel">
              <p className="welcome-status">
                {revealed.action === "created"
                  ? `Website ${revealed.slug} is ready. Save this website-edit-code; it is shown once.`
                  : `New website-edit-code for ${revealed.slug}. The previous one no longer works.`}
              </p>
              <p className="code-reveal">
                <code>{revealed.code}</code>
              </p>
              <p className="welcome-status">{revealed.editorUrl}</p>
              <div className="website-actions">
                <button type="button" className="btn secondary" onClick={() => void copy(revealed.code, "reveal:code")}>
                  {copied === "reveal:code" ? "Copied" : "Copy website-edit-code"}
                </button>
                <button type="button" className="btn secondary" onClick={() => void copy(revealed.editorUrl, "reveal:editor")}>
                  {copied === "reveal:editor" ? "Copied" : "Copy editor address"}
                </button>
              </div>
            </div>
          ) : null}
        </main>
      ) : null}
    </div>
  );
}
