import "./monaco";
import EditorView, { type OnChange, type OnMount } from "@monaco-editor/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { FileRecord } from "../shared/events";
import { ApiError, createFile, deleteFile, deleteWorkspace, listFiles, readFile, renameFile, writeBinary, writeText } from "./api";
import { Icon } from "./icons";
import { isTextFile, languageFor } from "./language";
import type { ThemeName } from "./theme";

type Props = {
  slug: string;
  knownCode: string | null;
  files: FileRecord[];
  siteUrl: string;
  theme: ThemeName;
  onToggleTheme: () => void;
  onLeave: () => void;
};

type TreeNode = {
  name: string;
  path: string;
  kind: "file" | "folder";
  children: TreeNode[];
};

type Status = { text: string; kind: "info" | "error" };

type Composer = { kind: "file" | "folder"; parent: string; value: string } | null;

type MenuState = { x: number; y: number; path: string; kind: "file" | "folder" } | null;

type PendingNav = { type: "open"; path: string } | { type: "close" };

type DialogState =
  | { kind: "delete-file"; path: string }
  | { kind: "delete-workspace" }
  | { kind: "unsaved"; next: PendingNav }
  | null;

const saveHint = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘S" : "Ctrl+S";

export function Editor({ slug, knownCode, files: initialFiles, siteUrl, theme, onToggleTheme, onLeave }: Props) {
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  const [files, setFiles] = useState<FileRecord[]>(initialFiles);
  const [selected, setSelected] = useState("index.html");
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [binary, setBinary] = useState(false);
  const [status, setStatus] = useState<Status>({ text: "Ready", kind: "info" });
  const [conflict, setConflict] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(1);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 860px)").matches);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewWidth, setPreviewWidth] = useState(460);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [sectionOpen, setSectionOpen] = useState(true);
  const [composer, setComposer] = useState<Composer>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menu, setMenu] = useState<MenuState>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deleteName, setDeleteName] = useState("");
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [dragging, setDragging] = useState<"side" | "preview" | null>(null);
  const filesRef = useRef(files);
  const listEpoch = useRef(0);
  const view = useRef({ path: "index.html", dirty: false, saving: false });
  const saveRef = useRef<(force: boolean) => Promise<boolean>>(async () => false);
  const openSeq = useRef(0);
  const uploadRef = useRef<HTMLInputElement>(null);
  const composeToken = useRef(0);

  const dirty = !binary && draft !== saved;
  view.current = { path: selected, dirty, saving: view.current.saving };

  function replaceFiles(next: FileRecord[]) {
    listEpoch.current += 1;
    filesRef.current = next;
    setFiles(next);
  }

  const tree = useMemo(() => buildTree(files), [files]);
  const host = siteUrl.replace(/^https?:\/\//, "");

  useEffect(() => {
    document.title = `${slug} — Shipped`;
    return () => {
      document.title = "Shipped";
    };
  }, [slug]);

  useEffect(() => {
    void openFile("index.html");
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer = 0;

    const tick = async () => {
      if (stopped || document.visibilityState === "hidden") return;
      const epoch = listEpoch.current;
      let next: FileRecord[];
      try {
        next = await listFiles(slug);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          onLeaveRef.current();
          return;
        }
        if (!stopped && epoch === listEpoch.current) {
          fail(caught instanceof Error ? caught.message : "Could not refresh the file list.");
        }
        return;
      }
      if (stopped || epoch !== listEpoch.current) return;
      applyRemoteList(next);
    };

    const schedule = () => {
      timer = window.setTimeout(() => {
        void tick().finally(() => {
          if (!stopped) schedule();
        });
      }, 3000);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Polling reads the latest editor state through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current(false);
      }
      if (event.key === "Escape") {
        setMenu(null);
        setManageOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!menu && !manageOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-menu]")) return;
      setMenu(null);
      setManageOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [menu, manageOpen]);

  function info(text: string) {
    setStatus({ text, kind: "info" });
  }

  function fail(text: string) {
    setStatus({ text, kind: "error" });
  }

  function applyRemoteList(next: FileRecord[]) {
    const current = filesRef.current;
    if (sameFiles(current, next)) return;
    const openPath = view.current.path;
    const previous = current.find((file) => file.path === openPath);
    const remote = next.find((file) => file.path === openPath);
    replaceFiles(next);
    if (openPath && !remote) {
      clearEditor();
      info("File deleted");
    } else if (previous && remote && previous.updatedAt !== remote.updatedAt) {
      if (view.current.dirty && !view.current.saving) setConflict("Someone else saved this file.");
      else if (!view.current.dirty) void openFile(openPath);
    }
    setPreviewNonce((value) => value + 1);
  }

  async function openFile(path: string) {
    const seq = ++openSeq.current;
    setSelected(path);
    setConflict(null);
    setCursor({ line: 1, column: 1 });
    if (!isTextFile(path)) {
      setBinary(true);
      setDraft("");
      setSaved("");
      const file = filesRef.current.find((item) => item.path === path);
      setUpdatedAt(file?.updatedAt ?? null);
      info("Ready");
      return;
    }
    setBinary(false);
    info("Loading…");
    try {
      const file = await readFile(slug, path);
      if (seq !== openSeq.current) return;
      if ("binary" in file && file.binary) {
        setBinary(true);
        setDraft("");
        setSaved("");
        setUpdatedAt(file.updatedAt);
        info("Ready");
        return;
      }
      setDraft(file.content);
      setSaved(file.content);
      setUpdatedAt(file.updatedAt);
      info("Ready");
    } catch (caught) {
      if (seq !== openSeq.current) return;
      setDraft("");
      setSaved("");
      fail(caught instanceof Error ? caught.message : "Could not open that file.");
    }
  }

  function clearEditor() {
    openSeq.current += 1;
    setSelected("");
    setDraft("");
    setSaved("");
    setBinary(false);
    setUpdatedAt(null);
    setConflict(null);
  }

  async function requestOpen(path: string) {
    if (path === selected) return;
    if (dirty && selected) {
      setDialog({ kind: "unsaved", next: { type: "open", path } });
      return;
    }
    await openFile(path);
  }

  function requestClose() {
    if (!selected) return;
    if (dirty) {
      setDialog({ kind: "unsaved", next: { type: "close" } });
      return;
    }
    clearEditor();
  }

  async function save(force: boolean): Promise<boolean> {
    if (!selected || binary) return false;
    const path = selected;
    const content = draft;
    view.current.saving = true;
    info("Saving…");
    try {
      const result = await writeText(slug, path, content, updatedAt, force);
      if (view.current.path === path) {
        setSaved(content);
        setUpdatedAt(result.updatedAt);
        setConflict(null);
        view.current.dirty = false;
      }
      replaceFiles(upsertFile(filesRef.current, path, result.updatedAt));
      info("Saved");
      setPreviewNonce((value) => value + 1);
      return true;
    } catch (caught) {
      const error = caught as Error & { content?: string; updatedAt?: number };
      if (error.content !== undefined && error.updatedAt !== undefined) {
        setConflict(error.message);
        fail("This file changed");
        return false;
      }
      fail(error.message);
      return false;
    } finally {
      view.current.saving = false;
    }
  }

  saveRef.current = save;

  async function follow(next: PendingNav, saveFirst: boolean) {
    setDialog(null);
    if (saveFirst) {
      const ok = await save(false);
      if (!ok) return;
    }
    if (next.type === "open") await openFile(next.path);
    else clearEditor();
  }

  function openComposer(next: Composer) {
    composeToken.current += 1;
    setComposer(next);
  }

  async function commitNew(value: string, kind: "file" | "folder", parent: string) {
    const token = composeToken.current;
    const path = resolveNewPath(kind, parent, value);
    if (!path) {
      if (token === composeToken.current) setComposer(null);
      return;
    }
    try {
      const created = await createFile(slug, path);
      replaceFiles(upsertFile(filesRef.current, path, created.updatedAt));
      if (token !== composeToken.current) return;
      setComposer(null);
      await openFile(path);
      info("Created");
    } catch (caught) {
      if (token !== composeToken.current) return;
      fail(caught instanceof Error ? caught.message : "Could not create the file.");
    }
  }

  function startRename(path: string) {
    setMenu(null);
    setRenaming(path);
    setRenameValue(path);
  }

  async function commitRename() {
    if (!renaming) return;
    const from = renaming;
    const to = renameValue.trim();
    if (!to || to === from) {
      setRenaming(null);
      return;
    }
    try {
      await renameFile(slug, from, to);
      replaceFiles(filesRef.current.map((file) => (file.path === from ? { ...file, path: to } : file)));
      if (selected === from) setSelected(to);
      setRenaming(null);
      setPreviewNonce((value) => value + 1);
      info("Renamed");
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : "Could not rename.");
    }
  }

  async function removeFile(path: string) {
    try {
      await deleteFile(slug, path);
      replaceFiles(filesRef.current.filter((file) => file.path !== path));
      if (selected === path) clearEditor();
      setDialog(null);
      setPreviewNonce((value) => value + 1);
      info("Deleted");
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : "Could not delete.");
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    const safe = file.name.replace(/[^A-Za-z0-9._-]/g, "");
    if (!safe) {
      fail("Use a file name with letters, numbers, dots, or dashes.");
      return;
    }
    const path = `images/${safe}`;
    try {
      const existing = filesRef.current.find((item) => item.path === path);
      const result = await writeBinary(slug, path, file, existing?.updatedAt ?? null);
      replaceFiles(upsertFile(filesRef.current, path, result.updatedAt, file.size, file.type));
      info(`Uploaded ${path}`);
      setPreviewNonce((value) => value + 1);
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : "Could not upload.");
    }
  }

  function leave() {
    setManageOpen(false);
    onLeave();
  }

  async function destroy() {
    try {
      await deleteWorkspace(slug, deleteName.trim());
      onLeave();
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : "Could not delete the website.");
    }
  }

  async function copyText(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      info(message);
    } catch {
      fail("Could not copy.");
    }
  }

  function toggleFolder(path: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function collapseAll() {
    const next = new Set<string>();
    const walk = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.kind === "folder") {
          next.add(node.path);
          walk(node.children);
        }
      }
    };
    walk(tree);
    setCollapsed(next);
  }

  function beginResize(event: ReactPointerEvent, mode: "side" | "preview") {
    event.preventDefault();
    const origin = event.clientX;
    const start = mode === "side" ? sidebarWidth : previewWidth;
    setDragging(mode);
    const move = (pointer: PointerEvent) => {
      const delta = pointer.clientX - origin;
      if (mode === "side") setSidebarWidth(clamp(start + delta, 170, 520));
      else setPreviewWidth(clamp(start - delta, 240, 900));
    };
    const up = () => {
      setDragging(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const onChange: OnChange = (value) => setDraft(value ?? "");
  const onMount: OnMount = (editor) => {
    editor.onDidChangeCursorPosition((event) => {
      setCursor({ line: event.position.lineNumber, column: event.position.column });
    });
  };

  const fileName = selected ? (selected.split("/").pop() ?? selected) : "";

  return (
    <div className="workbench">
      <div className="titlebar">
        <span className="titlebar-label">{selected ? `${fileName} — ${slug}` : slug} — Shipped</span>
      </div>
      <div className="workbench-body">
        <nav className="activitybar" aria-label="Activity bar">
          <button
            type="button"
            className={sidebarOpen ? "activity-item active" : "activity-item"}
            title="Explorer"
            aria-label="Explorer"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <Icon name="files" />
          </button>
          <button
            type="button"
            className={previewOpen ? "activity-item active" : "activity-item"}
            title="Preview"
            aria-label="Preview"
            onClick={() => setPreviewOpen((open) => !open)}
          >
            <Icon name="open-preview" />
          </button>
          <div className="activity-spacer" />
          <button
            type="button"
            className={manageOpen ? "activity-item active" : "activity-item"}
            title="Manage"
            aria-label="Manage"
            aria-expanded={manageOpen}
            data-menu=""
            onClick={() => setManageOpen((open) => !open)}
          >
            <Icon name="gear" />
          </button>
        </nav>
        {sidebarOpen ? (
          <aside className="sidebar" style={{ width: sidebarWidth }} aria-label="Explorer">
            <div className="explorer-title">Explorer</div>
            <div className="section-header">
              <button type="button" className="section-toggle" onClick={() => setSectionOpen((open) => !open)}>
                <Icon name={sectionOpen ? "chevron-down" : "chevron-right"} />
                <span>{slug}</span>
              </button>
              <div className="section-actions">
                <button type="button" className="icon-button" title="New File" aria-label="New File" onClick={() => openComposer({ kind: "file", parent: "", value: "" })}>
                  <Icon name="new-file" />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title="New Folder"
                  aria-label="New Folder"
                  onClick={() => openComposer({ kind: "folder", parent: "", value: "" })}
                >
                  <Icon name="new-folder" />
                </button>
                <button type="button" className="icon-button" title="Upload Files…" aria-label="Upload Files" onClick={() => uploadRef.current?.click()}>
                  <Icon name="cloud-upload" />
                </button>
                <button type="button" className="icon-button" title="Collapse Folders" aria-label="Collapse Folders" onClick={collapseAll}>
                  <Icon name="collapse-all" />
                </button>
              </div>
            </div>
            {sectionOpen ? (
              <div className="tree-scroll">
                {tree.length === 0 && !composer ? <p className="tree-empty">This folder is empty.</p> : null}
                <FileTree
                  tree={tree}
                  depth={0}
                  parent=""
                  selected={selected}
                  collapsed={collapsed}
                  renaming={renaming}
                  renameValue={renameValue}
                  composer={composer}
                  onComposerChange={(value) => setComposer((current) => (current ? { ...current, value } : current))}
                  onComposerCommit={() => {
                    if (!composer) return;
                    void commitNew(composer.value, composer.kind, composer.parent);
                  }}
                  onComposerCancel={() => {
                    composeToken.current += 1;
                    setComposer(null);
                  }}
                  onToggle={toggleFolder}
                  onOpen={(path) => void requestOpen(path)}
                  onRenameValue={setRenameValue}
                  onRenameCommit={() => void commitRename()}
                  onRenameCancel={() => setRenaming(null)}
                  onContext={(state) => {
                    setManageOpen(false);
                    setMenu(state);
                  }}
                  onStartRename={startRename}
                  onAskDelete={(path) => setDialog({ kind: "delete-file", path })}
                />
              </div>
            ) : null}
            <input
              ref={uploadRef}
              className="hidden-input"
              type="file"
              accept="image/*,.svg,.woff,.woff2,.ico"
              onChange={(event) => {
                void upload(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </aside>
        ) : null}
        {sidebarOpen ? (
          <div
            className={dragging === "side" ? "sash sash-side dragging" : "sash sash-side"}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize explorer"
            onPointerDown={(event) => beginResize(event, "side")}
          />
        ) : null}
        <div className="editor-area">
          <section className="editor-group" aria-label="Editor">
            <div className="tabs">
              {selected ? (
                <div className={dirty ? "tab active dirty" : "tab active"} title={dirty ? `Unsaved changes — ${saveHint} to save` : selected}>
                  <FileGlyph path={selected} />
                  <span className="tab-label">{fileName}</span>
                  <span className="dirty-dot" />
                  <button type="button" className="tab-close" aria-label={`Close ${fileName}`} onClick={requestClose}>
                    <Icon name="close" />
                  </button>
                </div>
              ) : null}
            </div>
            <div className="editor-body">
              {!selected ? (
                <div className="empty-editor">
                  <strong>{slug}</strong>
                  <p>Select a file from the explorer.</p>
                </div>
              ) : binary ? (
                <div className="empty-editor">
                  <strong>{fileName}</strong>
                  <p>This file is binary and is shown on the live site.</p>
                </div>
              ) : (
                <EditorView
                  key={selected}
                  height="100%"
                  language={languageFor(selected)}
                  theme={theme === "dark" ? "vs-dark" : "light"}
                  value={draft}
                  onChange={onChange}
                  onMount={onMount}
                  options={{
                    fontSize: 14,
                    fontFamily: "Consolas, 'Courier New', monospace",
                    minimap: { enabled: true },
                    wordWrap: "off",
                    scrollBeyondLastLine: false,
                    tabSize: 2,
                    automaticLayout: true,
                    padding: { top: 8 },
                    smoothScrolling: true,
                    renderLineHighlight: "line",
                    overviewRulerBorder: false,
                    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
                  }}
                />
              )}
            </div>
          </section>
          {previewOpen ? (
            <>
              <div
                className={dragging === "preview" ? "sash sash-preview dragging" : "sash sash-preview"}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize preview"
                onPointerDown={(event) => beginResize(event, "preview")}
              />
              <section className="editor-group preview-group" style={{ width: previewWidth }} aria-label="Preview">
                <div className="tabs">
                  <div className="tab active">
                    <Icon name="globe" />
                    <span className="tab-label">Preview</span>
                  </div>
                  <div className="tabs-actions">
                    <button type="button" className="icon-button" title="Refresh preview" aria-label="Refresh preview" onClick={() => setPreviewNonce((value) => value + 1)}>
                      <Icon name="refresh" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      title="Open in browser"
                      aria-label="Open in browser"
                      onClick={() => window.open(siteUrl, "_blank", "noopener")}
                    >
                      <Icon name="link-external" />
                    </button>
                    <button type="button" className="icon-button" title="Close preview" aria-label="Close preview" onClick={() => setPreviewOpen(false)}>
                      <Icon name="close" />
                    </button>
                  </div>
                </div>
                <div className="editor-body">
                  <iframe
                    className="preview-frame"
                    title="Live site"
                    src={`${siteUrl}?t=${previewNonce}`}
                    sandbox="allow-scripts allow-forms allow-popups allow-modals"
                  />
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>
      <footer className="statusbar">
        <div className="statusbar-left">
          <span className={status.kind === "error" ? "status-item status-error" : "status-item"}>
            {status.kind === "error" ? <Icon name="warning" /> : null}
            {status.text}
          </span>
        </div>
        <div className="statusbar-right">
          <button type="button" className="status-item" title="Open site" onClick={() => window.open(siteUrl, "_blank", "noopener")}>
            <Icon name="globe" />
            {host}
          </button>
          {selected && !binary ? (
            <span className="status-item">
              Ln {cursor.line}, Col {cursor.column}
            </span>
          ) : null}
          {selected ? <span className="status-item">{languageLabel(selected)}</span> : null}
          <button type="button" className="status-item" title="Switch color theme" onClick={onToggleTheme}>
            <Icon name="color-mode" />
            {theme === "dark" ? "Dark" : "Light"}
          </button>
        </div>
      </footer>
      {manageOpen ? (
        <ul className="menu manage-menu" role="menu" data-menu="">
          <li>
            <button type="button" role="menuitem" onClick={() => window.open(siteUrl, "_blank", "noopener")}>
              <Icon name="link-external" /> Open Site
            </button>
          </li>
          {knownCode ? (
            <li>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void copyText(knownCode, "website-edit-code copied");
                  setManageOpen(false);
                }}
              >
                <Icon name="copy" /> Copy website-edit-code
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" role="menuitem" onClick={onToggleTheme}>
              <Icon name="color-mode" /> Color Theme: {theme === "dark" ? "Dark" : "Light"}
            </button>
          </li>
          <li>
            <button type="button" role="menuitem" onClick={() => void leave()}>
              <Icon name="sign-out" /> Leave website
            </button>
          </li>
          <li className="menu-sep" />
          <li>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setManageOpen(false);
                setDeleteName("");
                setDialog({ kind: "delete-workspace" });
              }}
            >
              <Icon name="trash" /> Delete website
            </button>
          </li>
        </ul>
      ) : null}
      {menu ? (
        <ul className="menu" role="menu" data-menu="" style={{ left: clamp(menu.x, 8, window.innerWidth - 220), top: clamp(menu.y, 8, window.innerHeight - 160) }}>
          {menu.kind === "folder" ? (
            <>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    openComposer({ kind: "file", parent: menu.path, value: "" });
                    setCollapsed((current) => {
                      const next = new Set(current);
                      next.delete(menu.path);
                      return next;
                    });
                    setMenu(null);
                  }}
                >
                  <Icon name="new-file" /> New File
                </button>
              </li>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    openComposer({ kind: "folder", parent: menu.path, value: "" });
                    setCollapsed((current) => {
                      const next = new Set(current);
                      next.delete(menu.path);
                      return next;
                    });
                    setMenu(null);
                  }}
                >
                  <Icon name="new-folder" /> New Folder
                </button>
              </li>
            </>
          ) : (
            <>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    void requestOpen(menu.path);
                  }}
                >
                  <Icon name="edit" /> Open
                </button>
              </li>
              <li>
                <button type="button" role="menuitem" onClick={() => startRename(menu.path)}>
                  <Icon name="edit" /> Rename
                </button>
              </li>
            </>
          )}
          <li>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void copyText(menu.path, "Path copied");
                setMenu(null);
              }}
            >
              <Icon name="copy" /> Copy Path
            </button>
          </li>
          {menu.kind === "file" ? (
            <>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    window.open(siteHref(siteUrl, menu.path), "_blank", "noopener");
                    setMenu(null);
                  }}
                >
                  <Icon name="link-external" /> Open on Site
                </button>
              </li>
              <li className="menu-sep" />
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setDialog({ kind: "delete-file", path: menu.path });
                    setMenu(null);
                  }}
                >
                  <Icon name="trash" /> Delete
                </button>
              </li>
            </>
          ) : null}
        </ul>
      ) : null}
      <div className="notifications">
        {conflict ? (
          <div className="notification" role="alert">
            <header>
              <span>File changed</span>
              <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setConflict(null)}>
                <Icon name="close" />
              </button>
            </header>
            <p>{conflict}</p>
            <div className="notification-actions">
              <button type="button" className="btn secondary" onClick={() => void openFile(selected)}>
                Load Theirs
              </button>
              <button type="button" className="btn" onClick={() => void save(true)}>
                Overwrite
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {dialog?.kind === "delete-file" ? (
        <div className="dialog-backdrop" onPointerDown={() => setDialog(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title" onPointerDown={(event) => event.stopPropagation()}>
            <h2 id="delete-title">Delete</h2>
            <p>Delete {dialog.path}? This removes it from the live site.</p>
            <div className="dialog-actions">
              <button type="button" className="btn secondary" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="btn" onClick={() => void removeFile(dialog.path)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {dialog?.kind === "delete-workspace" ? (
        <div className="dialog-backdrop" onPointerDown={() => setDialog(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="destroy-title" onPointerDown={(event) => event.stopPropagation()}>
            <h2 id="destroy-title">Delete website</h2>
            <p>This permanently deletes {slug} and its live site. Type the website name to confirm.</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void destroy();
              }}
            >
              <input className="input" value={deleteName} onChange={(event) => setDeleteName(event.target.value)} placeholder={slug} aria-label="Website name" autoFocus />
              <div className="dialog-actions">
                <button type="button" className="btn secondary" onClick={() => setDialog(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={deleteName.trim() !== slug}>
                  Delete
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {dialog?.kind === "unsaved" ? (
        <div className="dialog-backdrop">
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="unsaved-title">
            <h2 id="unsaved-title">Save changes</h2>
            <p>Do you want to save the changes to {selected}?</p>
            <div className="dialog-actions">
              <button type="button" className="btn secondary" onClick={() => void follow(dialog.next, false)}>
                Don't Save
              </button>
              <button type="button" className="btn secondary" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="btn" onClick={() => void follow(dialog.next, true)}>
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FileTree({
  tree,
  depth,
  parent,
  selected,
  collapsed,
  renaming,
  renameValue,
  composer,
  onComposerChange,
  onComposerCommit,
  onComposerCancel,
  onToggle,
  onOpen,
  onRenameValue,
  onRenameCommit,
  onRenameCancel,
  onContext,
  onStartRename,
  onAskDelete,
}: {
  tree: TreeNode[];
  depth: number;
  parent: string;
  selected: string;
  collapsed: Set<string>;
  renaming: string | null;
  renameValue: string;
  composer: Composer;
  onComposerChange: (value: string) => void;
  onComposerCommit: () => void;
  onComposerCancel: () => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
  onRenameValue: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onContext: (menu: MenuState) => void;
  onStartRename: (path: string) => void;
  onAskDelete: (path: string) => void;
}) {
  return (
    <ul className="tree" role="tree">
      {composer && composer.parent === parent ? (
        <ComposerRow composer={composer} depth={depth} onChange={onComposerChange} onCommit={onComposerCommit} onCancel={onComposerCancel} />
      ) : null}
      {tree.map((node) => {
        const paddingLeft = 8 + depth * 8;
        if (node.kind === "folder") {
          const open = !collapsed.has(node.path);
          return (
            <li key={node.path} role="none">
              <button
                type="button"
                className="tree-row"
                style={{ paddingLeft }}
                role="treeitem"
                aria-expanded={open}
                onClick={() => onToggle(node.path)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onContext({ x: event.clientX, y: event.clientY, path: node.path, kind: "folder" });
                }}
              >
                <span className="twistie">
                  <Icon name={open ? "chevron-down" : "chevron-right"} />
                </span>
                <span className="folder-icon">
                  <Icon name={open ? "folder-opened" : "folder"} />
                </span>
                <span className="tree-label">{node.name}</span>
              </button>
              {open ? (
                <FileTree
                  tree={node.children}
                  depth={depth + 1}
                  parent={node.path}
                  selected={selected}
                  collapsed={collapsed}
                  renaming={renaming}
                  renameValue={renameValue}
                  composer={composer}
                  onComposerChange={onComposerChange}
                  onComposerCommit={onComposerCommit}
                  onComposerCancel={onComposerCancel}
                  onToggle={onToggle}
                  onOpen={onOpen}
                  onRenameValue={onRenameValue}
                  onRenameCommit={onRenameCommit}
                  onRenameCancel={onRenameCancel}
                  onContext={onContext}
                  onStartRename={onStartRename}
                  onAskDelete={onAskDelete}
                />
              ) : null}
            </li>
          );
        }
        if (renaming === node.path) {
          return (
            <li key={node.path} role="none">
              <div className="tree-row" style={{ paddingLeft }}>
                <span className="twistie" />
                <FileGlyph path={node.path} />
                <NameInput
                  value={renameValue}
                  label={`Rename ${node.name}`}
                  selectPath={node.path}
                  onChange={onRenameValue}
                  onCommit={onRenameCommit}
                  onCancel={onRenameCancel}
                />
              </div>
            </li>
          );
        }
        return (
          <li key={node.path} role="none">
            <button
              type="button"
              className={node.path === selected ? "tree-row active" : "tree-row"}
              style={{ paddingLeft }}
              role="treeitem"
              aria-selected={node.path === selected}
              onClick={() => onOpen(node.path)}
              onContextMenu={(event) => {
                event.preventDefault();
                onContext({ x: event.clientX, y: event.clientY, path: node.path, kind: "file" });
              }}
              onKeyDown={(event) => {
                if (event.key === "F2") {
                  event.preventDefault();
                  onStartRename(node.path);
                }
                if (event.key === "Delete") {
                  event.preventDefault();
                  onAskDelete(node.path);
                }
              }}
            >
              <span className="twistie" />
              <FileGlyph path={node.path} />
              <span className="tree-label">{node.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ComposerRow({
  composer,
  depth,
  onChange,
  onCommit,
  onCancel,
}: {
  composer: Exclude<Composer, null>;
  depth: number;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <li role="none">
      <div className="tree-row" style={{ paddingLeft: 8 + depth * 8 }}>
        <span className="twistie" />
        {composer.kind === "folder" ? (
          <span className="folder-icon">
            <Icon name="folder" />
          </span>
        ) : (
          <FileGlyph path={composer.value || "untitled.txt"} />
        )}
        <NameInput
          value={composer.value}
          label={composer.kind === "folder" ? "New folder" : "New file"}
          onChange={onChange}
          onCommit={onCommit}
          onCancel={onCancel}
        />
      </div>
    </li>
  );
}

function NameInput({
  value,
  label,
  selectPath,
  onChange,
  onCommit,
  onCancel,
}: {
  value: string;
  label: string;
  selectPath?: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const skip = useRef(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus();
    if (!selectPath) {
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    const base = selectPath.split("/").pop() ?? selectPath;
    const dot = base.lastIndexOf(".");
    const start = selectPath.length - base.length;
    const end = dot > 0 ? start + dot : selectPath.length;
    input.setSelectionRange(start, end);
  }, [selectPath]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      skip.current = true;
      onCommit();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      skip.current = true;
      onCancel();
    }
  }

  return (
    <input
      ref={ref}
      className="tree-input"
      value={value}
      aria-label={label}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => {
        if (!skip.current) onCommit();
      }}
    />
  );
}

function FileGlyph({ path }: { path: string }) {
  const icon = fileIcon(path);
  return (
    <span style={{ color: icon.color, display: "inline-flex" }}>
      <Icon name={icon.name} />
    </span>
  );
}

function fileIcon(path: string): { name: string; color: string } {
  if (/\.(png|jpe?g|gif|webp|ico)$/i.test(path)) return { name: "file-media", color: "#a074c4" };
  if (/\.svg$/i.test(path)) return { name: "file-media", color: "#c5a3e0" };
  if (/\.woff2?$/i.test(path)) return { name: "file-binary", color: "#888888" };
  if (/\.html?$/i.test(path)) return { name: "file-code", color: "#e37933" };
  if (/\.css$/i.test(path)) return { name: "file-code", color: "#519aba" };
  if (/\.(js|mjs)$/i.test(path)) return { name: "file-code", color: "#cbcb41" };
  if (/\.json$/i.test(path) || path.endsWith(".map")) return { name: "json", color: "#cbcb41" };
  if (/\.md$/i.test(path)) return { name: "markdown", color: "#519aba" };
  return { name: "file", color: "#c5c5c5" };
}

function languageLabel(path: string): string {
  const language = languageFor(path);
  if (language === "html") return "HTML";
  if (language === "css") return "CSS";
  if (language === "javascript") return "JavaScript";
  if (language === "json") return "JSON";
  return "Plain Text";
}

function resolveNewPath(kind: "file" | "folder", parent: string, raw: string): string {
  const name = raw.trim().replace(/^\/+|\/+$/g, "");
  if (!name) return "";
  const joined = parent ? `${parent}/${name}` : name;
  if (kind === "folder" && !name.includes(".")) return `${joined}/untitled.txt`;
  return joined;
}

function siteHref(siteUrl: string, path: string): string {
  if (path === "index.html") return siteUrl;
  return `${siteUrl}${path}`;
}

function sameFiles(current: FileRecord[], next: FileRecord[]): boolean {
  if (current.length !== next.length) return false;
  for (let index = 0; index < current.length; index++) {
    if (current[index].path !== next[index].path || current[index].updatedAt !== next[index].updatedAt) return false;
  }
  return true;
}

function upsertFile(files: FileRecord[], path: string, updatedAt: number, size = 0, contentType = ""): FileRecord[] {
  const previous = files.find((file) => file.path === path);
  const next = files.filter((file) => file.path !== path);
  next.push({
    path,
    size: size || previous?.size || 0,
    contentType: contentType || previous?.contentType || "",
    updatedAt,
  });
  next.sort((a, b) => a.path.localeCompare(b.path));
  return next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildTree(files: FileRecord[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const file of files) {
    const parts = file.path.split("/");
    let level = root;
    let accumulated = "";
    parts.forEach((part, index) => {
      accumulated = accumulated ? `${accumulated}/${part}` : part;
      const kind = index === parts.length - 1 ? "file" : "folder";
      let node = level.find((item) => item.path === accumulated);
      if (!node) {
        node = { name: part, path: accumulated, kind, children: [] };
        level.push(node);
      }
      level = node.children;
    });
  }
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
    for (const node of nodes) sortNodes(node.children);
  };
  sortNodes(root);
  return root;
}

export default Editor;
