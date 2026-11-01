import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, joinWebsite, loadEditor, logoutEditor, type SessionInfo } from "./api";
import { AdminHome } from "./AdminHome";
import { Icon } from "./icons";
import { clientHosts } from "./hosts";
import { editorSlug, hostRole } from "../worker/route";
import { useTheme } from "./theme";

const Editor = lazy(() => import("./Editor"));

export function App() {
  const { theme, toggle } = useTheme();
  const role = hostRole(location.hostname, clientHosts());
  const themeLabel = theme === "dark" ? "Dark" : "Light";
  if (role === "editor") return <EditorHost theme={theme} themeLabel={themeLabel} onToggleTheme={toggle} />;
  if (role === "admin") return <AdminHome themeLabel={themeLabel} onToggleTheme={toggle} />;
  return (
    <Gate>
      <p className="gate-kicker">Sites</p>
      <h1>Each website has its own address.</h1>
    </Gate>
  );
}

function EditorHost({
  theme,
  themeLabel,
  onToggleTheme,
}: {
  theme: "dark" | "light";
  themeLabel: string;
  onToggleTheme: () => void;
}) {
  const [path, setPath] = useState(() => location.pathname);

  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const slug = editorSlug(path);
  if (!slug) {
    return (
      <Gate themeLabel={themeLabel} onToggleTheme={onToggleTheme}>
        <p className="gate-kicker">Editor</p>
        <h1>Open a website from its editor address.</h1>
      </Gate>
    );
  }

  return <EditorGate slug={slug} theme={theme} themeLabel={themeLabel} onToggleTheme={onToggleTheme} />;
}

function EditorGate({
  slug,
  theme,
  themeLabel,
  onToggleTheme,
}: {
  slug: string;
  theme: "dark" | "light";
  themeLabel: string;
  onToggleTheme: () => void;
}) {
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined);
  const [knownCode, setKnownCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSession(undefined);
    setKnownCode(null);
    loadEditor(slug)
      .then((next) => {
        if (!cancelled) setSession(next);
      })
      .catch(() => {
        if (!cancelled) setSession(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    document.title = `${slug} — Shipped`;
  }, [slug]);

  async function leave() {
    await logoutEditor(slug).catch(() => undefined);
    setKnownCode(null);
    setSession(null);
  }

  if (session) {
    return (
      <Suspense fallback={<Gate themeLabel={themeLabel} onToggleTheme={onToggleTheme}><p className="gate-kicker">Opening editor…</p></Gate>}>
        <Editor
          slug={slug}
          knownCode={knownCode}
          files={session.files}
          siteUrl={session.siteUrl}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onLeave={() => void leave()}
        />
      </Suspense>
    );
  }

  return (
    <Gate themeLabel={themeLabel} onToggleTheme={onToggleTheme}>
      <p className="gate-kicker">Editor</p>
      <h1>{slug}</h1>
      {session === undefined ? <p className="gate-lead">Checking this website…</p> : <JoinForm slug={slug} onJoin={(code, next) => { setKnownCode(code); setSession(next); }} />}
    </Gate>
  );
}

function JoinForm({ slug, onJoin }: { slug: string; onJoin: (code: string, session: SessionInfo) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function join(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const trimmed = code.trim();
      const session = await joinWebsite(slug, trimmed);
      if (session.slug !== slug) {
        setError("That website-edit-code doesn't match this website.");
        return;
      }
      onJoin(trimmed, session);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Could not open the editor.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="gate-login" onSubmit={join}>
      <p className="gate-lead">Enter the website-edit-code to edit this website.</p>
      <label>
        website-edit-code for {slug}
        <input
          className="input"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          required
        />
      </label>
      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Joining…" : "Open editor"}
      </button>
      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}

function Gate({
  themeLabel,
  onToggleTheme,
  children,
}: {
  themeLabel?: string;
  onToggleTheme?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="gate">
      <header className="gate-bar">
        <span>Shipped</span>
        {themeLabel && onToggleTheme ? (
          <button type="button" className="gate-theme" onClick={onToggleTheme} title="Switch color theme">
            <Icon name="color-mode" />
            {themeLabel}
          </button>
        ) : null}
      </header>
      <main className="gate-main">{children}</main>
    </div>
  );
}
