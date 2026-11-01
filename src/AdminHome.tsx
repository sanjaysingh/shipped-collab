import { useEffect, useState, type FormEvent } from "react";
import { ApiError, createWebsite, deleteWebsite, listWebsites, loginAdmin, logoutAdmin, resetWebsiteCode, type WebsiteSummary } from "./api";
import { Gate } from "./Gate";
import { IconButton, IconLink } from "./icons";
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
  const [deleteSlug, setDeleteSlug] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletePending, setDeletePending] = useState(false);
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
    setDeleteSlug(null);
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
      setDeleteSlug(null);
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

  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!deleteSlug) return;
    const slug = deleteSlug;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deleteWebsite(slug);
      setDeleteSlug(null);
      setRevealed((current) => (current?.slug === slug ? null : current));
      setWebsites((current) => current.filter((website) => website.slug !== slug));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setPhase("out");
        return;
      }
      setDeleteError(caught instanceof Error ? caught.message : "Could not delete the website.");
    } finally {
      setDeletePending(false);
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
    <Gate
      themeLabel={themeLabel}
      onToggleTheme={onToggleTheme}
      trailing={phase === "in" ? <IconButton name="sign-out" label="Log out" onClick={() => void logout()} /> : null}
    >
      {phase === "loading" ? <p className="gate-status">Loading</p> : null}
      {phase === "out" ? (
        <div className="gate-hero">
          <h1>A private address for every website.</h1>
          <p className="gate-lead">
            Create a website, then hand someone its editor address and a website-edit-code. They can change that website. The list of websites stays here.
          </p>
          <form className="gate-card" onSubmit={login}>
            <label htmlFor="admin-password">Administrator password</label>
            <div className="field">
              <input
                id="admin-password"
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
              <IconButton
                className="icon-btn-solid"
                type="submit"
                name={loginPending ? "loading" : "arrow-right"}
                spin={loginPending}
                label={loginPending ? "Logging in" : "Log in"}
                disabled={loginPending}
              />
            </div>
            {loginError ? <p className="form-error">{loginError}</p> : null}
            {loadError ? <p className="form-error">{loadError}</p> : null}
          </form>
        </div>
      ) : null}
      {phase === "in" ? (
        <div className="gate-console">
          <h1>Websites</h1>
          <form className="gate-create" onSubmit={create}>
            <label htmlFor="website-name">New website</label>
            <div className="field">
              <input
                id="website-name"
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="blue-otter"
                required
              />
              <IconButton
                className="icon-btn-solid"
                type="submit"
                name={createPending ? "loading" : "add"}
                spin={createPending}
                label={createPending ? "Creating website" : "Create website"}
                disabled={createPending}
              />
            </div>
          </form>
          {createError ? <p className="form-error">{createError}</p> : null}
          {websites.length === 0 ? <p className="gate-status">No websites yet.</p> : null}
          {websites.length > 0 ? (
            <ul className="website-list">
              {websites.map((website) => {
                const urls = publicOrigins(location.href, clientHosts());
                const site = `${urls.sites}/${website.slug}/`;
                const editor = `${urls.editor}/${website.slug}`;
                const resetting = resetSlug === website.slug;
                const deleting = deleteSlug === website.slug;
                return (
                  <li className={resetting || deleting ? "website-item editing" : "website-item"} key={website.slug}>
                    <div className="website-row">
                      <span className="website-name">{website.slug}</span>
                      <span className="website-actions">
                        <IconLink name="link-external" label={`Open ${website.slug}`} href={site} />
                        <IconLink name="edit" label={`Edit ${website.slug}`} href={editor} />
                        <IconButton
                          name="key"
                          label={`Reset website-edit-code for ${website.slug}`}
                          aria-pressed={resetting}
                          onClick={() => {
                            setRevealed(null);
                            setResetError("");
                            setDeleteSlug(null);
                            setResetSlug(resetting ? null : website.slug);
                          }}
                        />
                        <IconButton
                          name="trash"
                          label={`Delete ${website.slug}`}
                          aria-pressed={deleting}
                          onClick={() => {
                            setRevealed(null);
                            setDeleteError("");
                            setResetSlug(null);
                            setDeleteSlug(deleting ? null : website.slug);
                          }}
                        />
                      </span>
                    </div>
                    {resetting ? (
                      <form className="website-reset" onSubmit={reset}>
                        <p>
                          Reset the website-edit-code for <strong>{website.slug}</strong>. The previous code will stop working.
                        </p>
                        <div className="website-reset-actions">
                          <button className="btn" type="submit" disabled={resetPending}>
                            {resetPending ? "Resetting…" : "Reset code"}
                          </button>
                          <button className="btn secondary" type="button" onClick={() => setResetSlug(null)}>
                            Close
                          </button>
                        </div>
                        {resetError ? <p className="form-error">{resetError}</p> : null}
                      </form>
                    ) : null}
                    {deleting ? (
                      <form className="website-reset" onSubmit={remove}>
                        <p>
                          Delete <strong>{website.slug}</strong> and its live site. This cannot be undone.
                        </p>
                        <div className="website-reset-actions">
                          <button className="btn" type="submit" disabled={deletePending}>
                            {deletePending ? "Deleting…" : "Delete website"}
                          </button>
                          <button className="btn secondary" type="button" onClick={() => setDeleteSlug(null)}>
                            Close
                          </button>
                        </div>
                        {deleteError ? <p className="form-error">{deleteError}</p> : null}
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {revealed ? (
            <div className="gate-card gate-note">
              <p>
                {revealed.action === "created"
                  ? `Website ${revealed.slug} is ready. Save this website-edit-code. It is shown once.`
                  : `New website-edit-code for ${revealed.slug}. The previous one no longer works.`}
              </p>
              <p className="code-reveal">
                <code>{revealed.code}</code>
                <IconButton
                  name={copied === "reveal:code" ? "check" : "copy"}
                  label={copied === "reveal:code" ? "Copied website-edit-code" : "Copy website-edit-code"}
                  onClick={() => void copy(revealed.code, "reveal:code")}
                />
              </p>
              <p className="gate-url">
                <a href={revealed.editorUrl} target="_blank" rel="noreferrer">
                  {revealed.editorUrl}
                </a>
                <IconButton
                  name={copied === "reveal:editor" ? "check" : "copy"}
                  label={copied === "reveal:editor" ? "Copied editor address" : "Copy editor address"}
                  onClick={() => void copy(revealed.editorUrl, "reveal:editor")}
                />
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </Gate>
  );
}
