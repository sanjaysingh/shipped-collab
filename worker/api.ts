import type { FileRecord } from "../shared/events.ts";
import {
  ADMIN_COOKIE,
  ADMIN_MAX_MS,
  clearCookie,
  clientIp,
  EDITOR_COOKIE,
  EDITOR_MAX_MS,
  expiryIsCurrent,
  readCookie,
  readToken,
  secretsEqual,
  sessionCookie,
  sha256Hex,
  signToken,
  type AdminToken,
  type EditorToken,
  type WorkspaceRow,
} from "./auth.ts";
import { json, PayloadTooLarge, readJson } from "./http.ts";
import { makeCode, workspaceSlug } from "./names.ts";
import { contentTypeFor, isTextPath, normalizePath, objectKey } from "./paths.ts";
import { configuredHosts, publicOrigins } from "./route.ts";
import { STARTER_FILES } from "./starter.ts";

const TEXT_MAX = 200_000;
const BINARY_MAX = 1_000_000;
const MAX_FILES = 10;

type FileRow = {
  path: string;
  size: number;
  contentType: string;
  updatedAt: number;
};

export async function handleApi(
  request: Request,
  env: Env,
  pathname: string,
  slug: string | null,
  role: "admin" | "editor",
): Promise<Response> {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;

  if (role === "admin") {
    if (pathname === "/api/admin/login" && request.method === "POST") return loginAdmin(request, env);
    if (pathname === "/api/admin/logout" && request.method === "POST") return logoutAdmin(request);
    if ((pathname === "/api/websites" || pathname === "/api/workspaces") && request.method === "GET") return listWorkspaces(request, env);
    if ((pathname === "/api/websites" || pathname === "/api/workspaces") && request.method === "POST") return createWorkspace(request, env);
    if (pathname === "/api/websites/reset-code" && request.method === "POST") return resetWebsiteCode(request, env);
    if (pathname === "/api/websites/delete" && request.method === "POST") return deleteWebsite(request, env);
    return json({ error: "Not found" }, 404);
  }

  if (!slug) return json({ error: "Not found" }, 404);
  if (pathname === "/api/join" && request.method === "POST") return joinWorkspace(request, env, slug);
  if (pathname === "/api/logout" && request.method === "POST") return logoutEditor(slug);
  if (pathname === "/api/session" && request.method === "GET") return session(request, env, slug);
  if (pathname === "/api/files" && request.method === "GET") return list(request, env, slug);
  if (pathname === "/api/files" && request.method === "POST") return createFile(request, env, slug);
  if (pathname === "/api/files/content" && request.method === "GET") return readFile(request, env, slug);
  if (pathname === "/api/files/content" && request.method === "PUT") return writeFile(request, env, slug);
  if (pathname === "/api/files/rename" && request.method === "POST") return renameFile(request, env, slug);
  if (pathname === "/api/files/delete" && request.method === "POST") return deleteFile(request, env, slug);
  if (pathname === "/api/workspace/delete" && request.method === "POST") return deleteWorkspace(request, env, slug);

  return json({ error: "Not found" }, 404);
}

async function loginAdmin(request: Request, env: Env): Promise<Response> {
  const secrets = requireSecrets(env);
  if (secrets instanceof Response) return secrets;
  let passphrase = "";
  try {
    const body = (await readJson(request, 8_000)) as { passphrase?: unknown };
    passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return json({ error: "Enter the administrator password." }, 400);
  }
  if (passphrase.length < 4 || passphrase.length > 200 || !(await secretsEqual(passphrase, env.CREATOR_PASSPHRASE))) {
    return rejectAdmin(request, env);
  }
  const exp = Date.now() + ADMIN_MAX_MS;
  const token = await signToken(env.CREATOR_PASSPHRASE, { kind: "admin", exp });
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(ADMIN_COOKIE, token, "/", ADMIN_MAX_MS / 1000) });
}

function logoutAdmin(request: Request): Response {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  return json({ ok: true }, 200, { "set-cookie": clearCookie(ADMIN_COOKIE, "/") });
}

async function listWorkspaces(request: Request, env: Env): Promise<Response> {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const result = await env.DB.prepare("SELECT slug FROM workspaces ORDER BY slug").all<{ slug: string }>();
  const websites = result.results.map((row) => ({ slug: row.slug }));
  return json({ websites });
}

async function createWorkspace(request: Request, env: Env): Promise<Response> {
  const allowed = await env.JOIN_LIMIT.getByName(`create:${clientIp(request)}`).attempt(10, 60 * 60 * 1000);
  if (!allowed) return json({ error: "Too many new websites. Wait an hour and try again." }, 429);

  const created = await readNamedBody(request);
  if (created instanceof Response) return created;
  const { passphrase, slug } = created;
  const admin = await adminCookie(request, env);
  if (admin instanceof Response) return admin;
  if (!admin) {
    if (!passphrase) return json({ error: "Log in." }, 401);
    const secrets = requireSecrets(env);
    if (secrets instanceof Response) return secrets;
    if (passphrase.length < 4 || passphrase.length > 200 || !(await secretsEqual(passphrase, env.CREATOR_PASSPHRASE))) {
      return json({ error: "That administrator password is wrong." }, 401);
    }
  }

  const taken = await env.DB.prepare("SELECT id FROM workspaces WHERE slug = ?").bind(slug).first();
  if (taken) return json({ error: "That website name is already used." }, 409);

  const allocated = await allocateCode(env);
  if (allocated instanceof Response) return allocated;
  const { code, codeHash } = allocated;

  const id = crypto.randomUUID();
  const now = Date.now();
  const written: string[] = [];
  try {
    for (const file of STARTER_FILES) {
      await env.FILES.put(objectKey(id, file.path), file.content, {
        httpMetadata: { contentType: contentTypeFor(file.path) },
      });
      written.push(file.path);
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO workspaces (id, slug, code_hash, created_at) VALUES (?, ?, ?, ?)").bind(
        id,
        slug,
        codeHash,
        now,
      ),
      ...STARTER_FILES.map((file) =>
        env.DB.prepare(
          "INSERT INTO files (workspace_id, path, size, content_type, updated_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(id, file.path, new TextEncoder().encode(file.content).byteLength, contentTypeFor(file.path), now),
      ),
    ]);
  } catch (error) {
    if (written.length > 0) await env.FILES.delete(written.map((path) => objectKey(id, path)));
    console.log(JSON.stringify({ event: "create_failed", message: error instanceof Error ? error.message : "unknown" }));
    return json({ error: "Could not create the website." }, 500);
  }

  return json(await workspacePayload(request, env, { id, slug }, code), 201);
}

async function joinWorkspace(request: Request, env: Env, slug: string): Promise<Response> {
  let code = "";
  try {
    const body = (await readJson(request, 4_000)) as { code?: unknown };
    code = typeof body.code === "string" ? body.code.trim() : "";
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return rejectJoin(request, env);
  }
  if (code.length < 8 || code.length > 64) return rejectJoin(request, env);

  const codeHash = await sha256Hex(code);
  const website = await workspaceBySlug(env, slug);
  if (!website || !(await secretsEqual(website.codeHash, codeHash))) return rejectJoin(request, env);
  const secrets = requireSecrets(env);
  if (secrets instanceof Response) return secrets;
  const exp = Date.now() + EDITOR_MAX_MS;
  const token = await signToken(env.CREATOR_PASSPHRASE, { kind: "editor", exp, slug, codeHash });
  return json(await workspacePayload(request, env, website), 200, {
    "set-cookie": sessionCookie(EDITOR_COOKIE, token, `/${slug}`, EDITOR_MAX_MS / 1000),
  });
}

function logoutEditor(slug: string): Response {
  return json({ ok: true }, 200, { "set-cookie": clearCookie(EDITOR_COOKIE, `/${slug}`) });
}

async function session(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  return json(await workspacePayload(request, env, user));
}

async function resetWebsiteCode(request: Request, env: Env): Promise<Response> {
  const allowed = await env.JOIN_LIMIT.getByName(`reset:${clientIp(request)}`).attempt(10, 60 * 60 * 1000);
  if (!allowed) return json({ error: "Too many website-edit-code resets. Wait an hour and try again." }, 429);

  const created = await readNamedBody(request);
  if (created instanceof Response) return created;
  const { passphrase, slug } = created;
  const admin = await adminCookie(request, env);
  if (admin instanceof Response) return admin;
  if (!admin) {
    if (!passphrase) return json({ error: "Log in." }, 401);
    const secrets = requireSecrets(env);
    if (secrets instanceof Response) return secrets;
    if (passphrase.length < 4 || passphrase.length > 200 || !(await secretsEqual(passphrase, env.CREATOR_PASSPHRASE))) {
      return json({ error: "That administrator password is wrong." }, 401);
    }
  }

  const website = await workspaceBySlug(env, slug);
  if (!website) return json({ error: "That website does not exist." }, 404);

  const allocated = await allocateCode(env);
  if (allocated instanceof Response) return allocated;
  await env.DB.prepare("UPDATE workspaces SET code_hash = ? WHERE id = ?").bind(allocated.codeHash, website.id).run();
  const urls = publicUrls(request.url, env, website.slug);
  return json({ slug: website.slug, code: allocated.code, siteUrl: urls.siteUrl, editorUrl: urls.editorUrl });
}

async function deleteWebsite(request: Request, env: Env): Promise<Response> {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const allowed = await env.JOIN_LIMIT.getByName(`delete:${clientIp(request)}`).attempt(30, 60 * 60 * 1000);
  if (!allowed) return json({ error: "Too many website deletions. Wait an hour and try again." }, 429);

  const named = await readNamedBody(request);
  if (named instanceof Response) return named;
  const website = await workspaceBySlug(env, named.slug);
  if (!website) return json({ error: "That website does not exist." }, 404);

  await deleteStoredFiles(env.FILES, website.id);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM files WHERE workspace_id = ?").bind(website.id),
    env.DB.prepare("DELETE FROM workspaces WHERE id = ?").bind(website.id),
  ]);
  return json({ ok: true });
}

async function list(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  return json({ files: await listFiles(env, user.id) });
}

async function createFile(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  let path = "";
  try {
    const body = (await readJson(request, 4_000)) as { path?: unknown };
    path = typeof body.path === "string" ? (normalizePath(body.path) ?? "") : "";
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return json({ error: "Give the file a name like index.html or css/site.css." }, 400);
  }
  if (!path) return json({ error: "Use letters, numbers, dots, and dashes. Include a known extension." }, 400);

  const existing = await fileRow(env, user.id, path);
  if (existing) return json({ error: "That file already exists." }, 409);
  const count = await fileCount(env, user.id);
  if (count >= MAX_FILES) return json({ error: `A website can have at most ${MAX_FILES} files.` }, 400);

  const now = Date.now();
  const contentType = contentTypeFor(path);
  await env.FILES.put(objectKey(user.id, path), "", { httpMetadata: { contentType } });
  await upsertFile(env, user.id, path, 0, contentType, now);
  return json({ path, updatedAt: now }, 201);
}

async function readFile(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  const path = pathFrom(new URL(request.url));
  if (!path) return json({ error: "Unknown file." }, 404);
  const row = await fileRow(env, user.id, path);
  if (!row) return json({ error: "Unknown file." }, 404);
  if (!isTextPath(path)) {
    return json({ path, binary: true, size: row.size, contentType: row.contentType, updatedAt: row.updatedAt });
  }
  const object = await env.FILES.get(objectKey(user.id, path));
  return json({
    path,
    content: object ? await object.text() : "",
    contentType: row.contentType,
    updatedAt: row.updatedAt,
  });
}

async function writeFile(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  const path = pathFrom(new URL(request.url));
  if (!path) return json({ error: "Use letters, numbers, dots, and dashes. Include a known extension." }, 400);

  const contentTypeHeader = request.headers.get("content-type") ?? "";
  let bytes: Uint8Array;
  let baseUpdatedAt: number | null = null;
  let force = false;

  if (contentTypeHeader.includes("application/json")) {
    if (!isTextPath(path)) return json({ error: "Upload this file as binary." }, 400);
    let body: { content?: unknown; baseUpdatedAt?: unknown; force?: unknown };
    try {
      body = (await readJson(request, TEXT_MAX + 20_000)) as typeof body;
    } catch (error) {
      if (error instanceof PayloadTooLarge) return json({ error: "File is too large." }, 413);
      if (error instanceof SyntaxError) return json({ error: "Could not read that file." }, 400);
      return json({ error: "Could not read that file." }, 400);
    }
    if (typeof body.content !== "string" || body.content.length > TEXT_MAX) {
      return json({ error: "File is too large." }, 413);
    }
    bytes = new TextEncoder().encode(body.content);
    baseUpdatedAt = typeof body.baseUpdatedAt === "number" ? body.baseUpdatedAt : null;
    force = body.force === true;
  } else {
    const advertised = Number(request.headers.get("content-length") ?? "0");
    if (advertised > BINARY_MAX) return json({ error: "File is too large." }, 413);
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > BINARY_MAX) return json({ error: "File is too large." }, 413);
    bytes = new Uint8Array(buffer);
    const headerTime = request.headers.get("x-base-updated-at");
    baseUpdatedAt = headerTime ? Number(headerTime) : null;
    if (baseUpdatedAt !== null && Number.isNaN(baseUpdatedAt)) baseUpdatedAt = null;
    force = request.headers.get("x-force") === "1";
  }

  const existing = await fileRow(env, user.id, path);
  if (!existing && (await fileCount(env, user.id)) >= MAX_FILES) {
    return json({ error: `A website can have at most ${MAX_FILES} files.` }, 400);
  }
  if (existing && baseUpdatedAt !== existing.updatedAt && !force) {
    const latest = isTextPath(path) ? await textContent(env, user.id, path) : undefined;
    return json({ error: "This file changed.", updatedAt: existing.updatedAt, content: latest }, 409);
  }

  const now = Date.now();
  const contentType = contentTypeFor(path);
  await env.FILES.put(objectKey(user.id, path), bytes, { httpMetadata: { contentType } });
  await upsertFile(env, user.id, path, bytes.byteLength, contentType, now);
  return json({ path, updatedAt: now });
}

async function renameFile(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  let from = "";
  let to = "";
  try {
    const body = (await readJson(request, 4_000)) as { from?: unknown; to?: unknown };
    from = typeof body.from === "string" ? (normalizePath(body.from) ?? "") : "";
    to = typeof body.to === "string" ? (normalizePath(body.to) ?? "") : "";
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return json({ error: "Could not rename that file." }, 400);
  }
  if (!from || !to) return json({ error: "Use letters, numbers, dots, and dashes. Include a known extension." }, 400);
  if (from === to) return json({ path: to });
  const source = await fileRow(env, user.id, from);
  if (!source) return json({ error: "Unknown file." }, 404);
  if (await fileRow(env, user.id, to)) return json({ error: "That file already exists." }, 409);

  const object = await env.FILES.get(objectKey(user.id, from));
  if (!object) return json({ error: "Unknown file." }, 404);
  await env.FILES.put(objectKey(user.id, to), object.body, {
    httpMetadata: { contentType: contentTypeFor(to) },
  });
  await env.FILES.delete(objectKey(user.id, from));
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM files WHERE workspace_id = ? AND path = ?").bind(user.id, from),
    env.DB.prepare(
      "INSERT INTO files (workspace_id, path, size, content_type, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(user.id, to, source.size, contentTypeFor(to), now),
  ]);
  return json({ path: to, updatedAt: now });
}

async function deleteFile(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  let path = "";
  try {
    const body = (await readJson(request, 4_000)) as { path?: unknown };
    path = typeof body.path === "string" ? (normalizePath(body.path) ?? "") : "";
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return json({ error: "Could not delete that file." }, 400);
  }
  if (!path) return json({ error: "Unknown file." }, 404);
  await env.FILES.delete(objectKey(user.id, path));
  await env.DB.prepare("DELETE FROM files WHERE workspace_id = ? AND path = ?").bind(user.id, path).run();
  return json({ ok: true });
}

async function deleteWorkspace(request: Request, env: Env, slug: string): Promise<Response> {
  const user = await requireUser(request, env, slug);
  if (user instanceof Response) return user;
  let confirm = "";
  try {
    const body = (await readJson(request, 4_000)) as { slug?: unknown };
    confirm = typeof body.slug === "string" ? body.slug.trim() : "";
  } catch {
    return json({ error: "Type the website name to delete it." }, 400);
  }
  if (confirm !== user.slug) return json({ error: "Type the website name to delete it." }, 400);

  await deleteStoredFiles(env.FILES, user.id);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM files WHERE workspace_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM workspaces WHERE id = ?").bind(user.id),
  ]);
  return json({ ok: true }, 200, { "set-cookie": clearCookie(EDITOR_COOKIE, `/${slug}`) });
}

async function requireUser(request: Request, env: Env, slug: string): Promise<WorkspaceRow | Response> {
  const secrets = requireSecrets(env);
  if (secrets instanceof Response) return secrets;
  const token = readCookie(request, EDITOR_COOKIE);
  if (!token) return json({ error: "Enter the website-edit-code." }, 401);
  const payload = await readToken<EditorToken>(env.CREATOR_PASSPHRASE, token);
  if (!payload || payload.kind !== "editor" || payload.slug !== slug || !expiryIsCurrent(payload.exp, EDITOR_MAX_MS)) {
    return json({ error: "Enter the website-edit-code." }, 401);
  }
  const website = await workspaceBySlug(env, slug);
  if (!website || !(await secretsEqual(website.codeHash, payload.codeHash))) {
    return json({ error: "Enter the website-edit-code." }, 401);
  }
  return website;
}

async function rejectJoin(request: Request, env: Env): Promise<Response> {
  const allowed = await env.JOIN_LIMIT.getByName(`join:${clientIp(request)}`).attempt(30, 10 * 60 * 1000);
  if (!allowed) return json({ error: "Too many attempts. Wait a few minutes." }, 429);
  return json({ error: "That website-edit-code doesn't match a website." }, 401);
}

function requireSecrets(env: Env): true | Response {
  if (!env.CREATOR_PASSPHRASE) return json({ error: "The server is missing its secrets." }, 500);
  return true;
}

async function readNamedBody(request: Request): Promise<{ passphrase: string | null; slug: string } | Response> {
  try {
    const body = (await readJson(request, 8_000)) as { passphrase?: unknown; name?: unknown };
    const passphrase = typeof body.passphrase === "string" ? body.passphrase : null;
    const name = typeof body.name === "string" ? body.name : "";
    const named = workspaceSlug(name);
    if ("error" in named) return json({ error: named.error }, 400);
    return { passphrase, slug: named.slug };
  } catch (error) {
    if (error instanceof PayloadTooLarge) return json({ error: error.message }, 413);
    return json({ error: "Enter a website name." }, 400);
  }
}

function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-site" || site === "cross-site") return json({ error: "Not found" }, 404);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Not found" }, 404);
  return null;
}

async function rejectAdmin(request: Request, env: Env): Promise<Response> {
  const allowed = await env.JOIN_LIMIT.getByName(`admin:${clientIp(request)}`).attempt(30, 10 * 60 * 1000);
  if (!allowed) return json({ error: "Too many attempts. Wait a few minutes." }, 429);
  return json({ error: "That administrator password is wrong." }, 401);
}

async function requireAdmin(request: Request, env: Env): Promise<true | Response> {
  const admin = await adminCookie(request, env);
  if (admin instanceof Response) return admin;
  if (!admin) return json({ error: "Log in." }, 401);
  return true;
}

async function adminCookie(request: Request, env: Env): Promise<true | false | Response> {
  const secrets = requireSecrets(env);
  if (secrets instanceof Response) return secrets;
  const token = readCookie(request, ADMIN_COOKIE);
  if (!token) return false;
  const payload = await readToken<AdminToken>(env.CREATOR_PASSPHRASE, token);
  if (!payload || payload.kind !== "admin" || !expiryIsCurrent(payload.exp, ADMIN_MAX_MS)) return false;
  return true;
}

async function workspaceBySlug(env: Env, slug: string): Promise<(WorkspaceRow & { codeHash: string }) | null> {
  return env.DB.prepare("SELECT id, slug, code_hash AS codeHash FROM workspaces WHERE slug = ?")
    .bind(slug)
    .first<WorkspaceRow & { codeHash: string }>();
}

async function allocateCode(env: Env): Promise<{ code: string; codeHash: string } | Response> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const codeHash = await sha256Hex(code);
    const existingCode = await env.DB.prepare("SELECT id FROM workspaces WHERE code_hash = ?").bind(codeHash).first();
    if (!existingCode) return { code, codeHash };
  }
  return json({ error: "Could not allocate a website-edit-code. Try again." }, 503);
}

async function workspacePayload(request: Request, env: Env, workspace: WorkspaceRow, code?: string) {
  const urls = publicUrls(request.url, env, workspace.slug);
  const payload: {
    slug: string;
    siteUrl: string;
    editorUrl: string;
    files: FileRecord[];
    code?: string;
  } = {
    slug: workspace.slug,
    siteUrl: urls.siteUrl,
    editorUrl: urls.editorUrl,
    files: await listFiles(env, workspace.id),
  };
  if (code) payload.code = code;
  return payload;
}

async function listFiles(env: Env, workspaceId: string): Promise<FileRecord[]> {
  const result = await env.DB.prepare(
    "SELECT path, size, content_type AS contentType, updated_at AS updatedAt FROM files WHERE workspace_id = ? ORDER BY path",
  )
    .bind(workspaceId)
    .all<FileRow>();
  return result.results.map((row) => ({
    path: row.path,
    size: row.size,
    contentType: row.contentType,
    updatedAt: row.updatedAt,
  }));
}

async function fileRow(env: Env, workspaceId: string, path: string): Promise<FileRow | null> {
  return env.DB.prepare(
    "SELECT path, size, content_type AS contentType, updated_at AS updatedAt FROM files WHERE workspace_id = ? AND path = ?",
  )
    .bind(workspaceId, path)
    .first<FileRow>();
}

async function fileCount(env: Env, workspaceId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM files WHERE workspace_id = ?")
    .bind(workspaceId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

async function upsertFile(
  env: Env,
  workspaceId: string,
  path: string,
  size: number,
  contentType: string,
  updatedAt: number,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO files (workspace_id, path, size, content_type, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, path) DO UPDATE SET
       size = excluded.size,
       content_type = excluded.content_type,
       updated_at = excluded.updated_at`,
  )
    .bind(workspaceId, path, size, contentType, updatedAt)
    .run();
}

async function textContent(env: Env, workspaceId: string, path: string): Promise<string> {
  const object = await env.FILES.get(objectKey(workspaceId, path));
  return object ? object.text() : "";
}

function publicUrls(requestUrl: string, env: Env, slug: string): { siteUrl: string; editorUrl: string } {
  const origins = publicOrigins(requestUrl, configuredHosts(env));
  return {
    siteUrl: `${origins.sites}/${slug}/`,
    editorUrl: `${origins.editor}/${slug}`,
  };
}

function pathFrom(url: URL): string | null {
  const raw = url.searchParams.get("path");
  if (!raw) return null;
  return normalizePath(raw);
}

async function deleteStoredFiles(bucket: R2Bucket, workspaceId: string): Promise<void> {
  const prefix = `${workspaceId}/`;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 200 });
    if (page.objects.length > 0) await bucket.delete(page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
