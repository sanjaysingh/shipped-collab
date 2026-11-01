export type WorkspaceRow = {
  id: string;
  slug: string;
};

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(digest);
}

export async function secretsEqual(a: string, b: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.sign("HMAC", key, encoder.encode(a)),
    crypto.subtle.sign("HMAC", key, encoder.encode(b)),
  ]);
  const leftBytes = new Uint8Array(left);
  const rightBytes = new Uint8Array(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < leftBytes.length; i++) diff |= leftBytes[i] ^ rightBytes[i];
  return diff === 0;
}

export function readBearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  const code = match[1];
  if (code.length < 8 || code.length > 64) return null;
  return code;
}

export async function findWorkspaceByCode(env: Env, code: string): Promise<WorkspaceRow | null> {
  return env.DB.prepare("SELECT id, slug FROM workspaces WHERE code_hash = ?")
    .bind(await sha256Hex(code))
    .first<WorkspaceRow>();
}

export function clientIp(request: Request): string {
  return (request.headers.get("cf-connecting-ip") ?? "local").slice(0, 128);
}

export const ADMIN_COOKIE = "shipped_admin";
export const EDITOR_COOKIE = "shipped_edit";
export const ADMIN_MAX_MS = 8 * 60 * 60 * 1000;
export const EDITOR_MAX_MS = 30 * 24 * 60 * 60 * 1000;

export type AdminToken = { kind: "admin"; exp: number };
export type EditorToken = { kind: "editor"; exp: number; slug: string; codeHash: string };

export function sessionCookie(name: string, value: string, path: string, maxAge: number): string {
  return [`${name}=${value}`, "HttpOnly", "Secure", "SameSite=Strict", `Path=${path}`, `Max-Age=${maxAge}`].join("; ");
}

export function clearCookie(name: string, path: string): string {
  return sessionCookie(name, "", path, 0);
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

export function expiryIsCurrent(exp: unknown, maxMs: number, now = Date.now()): exp is number {
  return typeof exp === "number" && Number.isFinite(exp) && exp > now && exp - now <= maxMs + 5_000;
}

export async function signToken(secret: string, payload: AdminToken | EditorToken): Promise<string> {
  const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = bytesToBase64Url(await hmacBytes(secret, body));
  return `${body}.${signature}`;
}

export async function readToken<T>(secret: string, token: string): Promise<T | null> {
  const dot = token.indexOf(".");
  if (dot <= 0 || token.indexOf(".", dot + 1) !== -1) return null;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = bytesToBase64Url(await hmacBytes(secret, body));
  if (!(await secretsEqual(expected, signature))) return null;
  const bytes = base64UrlToBytes(body);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function hmacBytes(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array | null {
  try {
    const pad = (4 - (value.length % 4)) % 4;
    const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat(pad));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
