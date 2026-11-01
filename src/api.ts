import type { FileRecord } from "../shared/events";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export type SessionInfo = {
  slug: string;
  siteUrl: string;
  editorUrl: string;
  files: FileRecord[];
  code?: string;
};

export type TextFile = {
  path: string;
  content: string;
  contentType: string;
  updatedAt: number;
  binary?: false;
};

export type BinaryFile = {
  path: string;
  binary: true;
  size: number;
  contentType: string;
  updatedAt: number;
};

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "Request failed.";
  } catch {
    return "Request failed.";
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const body = init?.body;
  const binary = body instanceof FormData || body instanceof Blob;
  if (!binary && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(path, { ...init, headers, credentials: "include" });
  if (!response.ok) throw new ApiError(response.status, await readError(response));
  return response;
}

function editorApi(slug: string, path: string): string {
  return `/${encodeURIComponent(slug)}${path}`;
}

export type WebsiteSummary = {
  slug: string;
};

export function loginAdmin(passphrase: string): Promise<void> {
  return send("/api/admin/login", { method: "POST", body: JSON.stringify({ passphrase }) }).then(() => undefined);
}

export function logoutAdmin(): Promise<void> {
  return send("/api/admin/logout", { method: "POST", body: "{}" }).then(() => undefined);
}

export function listWebsites(): Promise<WebsiteSummary[]> {
  return send("/api/websites", { method: "GET" }).then(async (response) => {
    const body = (await response.json()) as { websites: WebsiteSummary[] };
    return body.websites;
  });
}

export function createWebsite(name: string): Promise<SessionInfo> {
  return send("/api/websites", { method: "POST", body: JSON.stringify({ name }) }).then((response) => response.json());
}

export function resetWebsiteCode(name: string): Promise<{ slug: string; code: string; siteUrl: string; editorUrl: string }> {
  return send("/api/websites/reset-code", { method: "POST", body: JSON.stringify({ name }) }).then((response) => response.json());
}

export function deleteWebsite(name: string): Promise<void> {
  return send("/api/websites/delete", { method: "POST", body: JSON.stringify({ name }) }).then(() => undefined);
}

export function loadEditor(slug: string): Promise<SessionInfo> {
  return send(editorApi(slug, "/api/session"), { method: "GET" }).then((response) => response.json());
}

export function joinWebsite(slug: string, code: string): Promise<SessionInfo> {
  return send(editorApi(slug, "/api/join"), { method: "POST", body: JSON.stringify({ code }) }).then((response) => response.json());
}

export function logoutEditor(slug: string): Promise<void> {
  return send(editorApi(slug, "/api/logout"), { method: "POST", body: "{}" }).then(() => undefined);
}

export function listFiles(slug: string): Promise<FileRecord[]> {
  return send(editorApi(slug, "/api/files"), { method: "GET" }).then(async (response) => {
    const body = (await response.json()) as { files: FileRecord[] };
    return body.files;
  });
}

export function createFile(slug: string, path: string): Promise<{ path: string; updatedAt: number }> {
  return send(editorApi(slug, "/api/files"), { method: "POST", body: JSON.stringify({ path }) }).then((response) => response.json());
}

export function readFile(slug: string, path: string): Promise<TextFile | BinaryFile> {
  return send(editorApi(slug, `/api/files/content?path=${encodeURIComponent(path)}`), { method: "GET" }).then((response) => response.json());
}

export async function writeText(
  slug: string,
  path: string,
  content: string,
  baseUpdatedAt: number | null,
  force = false,
): Promise<{ updatedAt: number }> {
  const response = await fetch(editorApi(slug, `/api/files/content?path=${encodeURIComponent(path)}`), {
    method: "PUT",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content, baseUpdatedAt, force }),
  });
  const body = (await response.json()) as { error?: string; updatedAt?: number; content?: string };
  if (response.status === 409) {
    const error = new Error(body.error ?? "This file changed.") as Error & { updatedAt?: number; content?: string };
    error.updatedAt = body.updatedAt;
    error.content = body.content;
    throw error;
  }
  if (!response.ok) throw new ApiError(response.status, body.error ?? "Could not save.");
  return { updatedAt: body.updatedAt ?? Date.now() };
}

export function writeBinary(slug: string, path: string, file: File, baseUpdatedAt: number | null): Promise<{ updatedAt: number }> {
  const headers: Record<string, string> = { "content-type": file.type || "application/octet-stream" };
  if (baseUpdatedAt !== null) headers["x-base-updated-at"] = String(baseUpdatedAt);
  return send(editorApi(slug, `/api/files/content?path=${encodeURIComponent(path)}`), {
    method: "PUT",
    body: file,
    headers,
  }).then((response) => response.json());
}

export function renameFile(slug: string, from: string, to: string): Promise<void> {
  return send(editorApi(slug, "/api/files/rename"), { method: "POST", body: JSON.stringify({ from, to }) }).then(() => undefined);
}

export function deleteFile(slug: string, path: string): Promise<void> {
  return send(editorApi(slug, "/api/files/delete"), { method: "POST", body: JSON.stringify({ path }) }).then(() => undefined);
}

export function deleteWorkspace(slug: string, name: string): Promise<void> {
  return send(editorApi(slug, "/api/workspace/delete"), { method: "POST", body: JSON.stringify({ slug: name }) }).then(() => undefined);
}
