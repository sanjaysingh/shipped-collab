const TEXT_EXTENSIONS = new Set([
  "html",
  "htm",
  "css",
  "js",
  "mjs",
  "json",
  "svg",
  "txt",
  "md",
  "map",
]);

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  map: "application/json; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
};

const ALLOWED = new Set(Object.keys(CONTENT_TYPES));

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extensionOf(path)] ?? "application/octet-stream";
}

export function isTextPath(path: string): boolean {
  return TEXT_EXTENSIONS.has(extensionOf(path));
}

export function normalizePath(input: string): string | null {
  if (input.length === 0 || input.length > 200) return null;
  if (input.includes("\\") || input.includes("\0")) return null;
  const raw = input.startsWith("/") ? input.slice(1) : input;
  if (raw.length === 0 || raw.endsWith("/")) return null;
  const parts = raw.split("/");
  if (parts.length > 12) return null;
  for (const part of parts) {
    if (!/^[A-Za-z0-9._-]+$/.test(part)) return null;
    if (part === "." || part === "..") return null;
    if (part.length > 80) return null;
  }
  const path = parts.join("/");
  if (!ALLOWED.has(extensionOf(path))) return null;
  return path;
}

export function objectKey(workspaceId: string, path: string): string {
  return `${workspaceId}/${path}`;
}
