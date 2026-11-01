import { workspaceSlug } from "./names.ts";
import { normalizePath } from "./paths.ts";

export type HostRole = "admin" | "editor" | "sites";

export type Route =
  | { kind: "app" }
  | { kind: "editor"; slug: string }
  | { kind: "editor-api"; slug: string; pathname: string }
  | { kind: "admin-api"; pathname: string }
  | { kind: "asset" }
  | { kind: "pass" }
  | { kind: "redirect"; to: string }
  | { kind: "site"; slug: string; file: string }
  | { kind: "sites-home" }
  | { kind: "unknown" };

const ADMIN_API = new Set(["/api/admin/login", "/api/admin/logout", "/api/websites", "/api/workspaces", "/api/websites/reset-code", "/api/websites/delete"]);

export type HostNames = {
  admin: string;
  editor: string;
  sites: string;
};

export function configuredHosts(env: { ADMIN_HOST?: string; EDITOR_HOST?: string; SITES_HOST?: string }): HostNames {
  return {
    admin: (env.ADMIN_HOST ?? "").trim().toLowerCase(),
    editor: (env.EDITOR_HOST ?? "").trim().toLowerCase(),
    sites: (env.SITES_HOST ?? "").trim().toLowerCase(),
  };
}

export function hostRole(hostname: string, hosts: HostNames): HostRole | null {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "127.0.0.1" || host === "localhost" || host === "shipped.localhost" || (hosts.admin !== "" && host === hosts.admin)) return "admin";
  if (host === "edit.localhost" || (hosts.editor !== "" && host === hosts.editor)) return "editor";
  if (host === "sites.localhost" || (hosts.sites !== "" && host === hosts.sites)) return "sites";
  return null;
}

export function publicOrigins(requestUrl: string, hosts: HostNames): { sites: string; editor: string } {
  const url = new URL(requestUrl);
  const port = url.port ? `:${url.port}` : "";
  const host = url.hostname.toLowerCase();
  const local = host === "127.0.0.1" || host === "localhost" || host.endsWith(".localhost");
  if (local) {
    return {
      sites: `${url.protocol}//sites.localhost${port}`,
      editor: `${url.protocol}//edit.localhost${port}`,
    };
  }
  return {
    sites: `${url.protocol}//${hosts.sites}`,
    editor: `${url.protocol}//${hosts.editor}`,
  };
}

export function classify(role: HostRole, pathname: string): Route {
  if (!pathname.startsWith("/") || pathname.includes("\\") || pathname.includes("\0") || pathname.includes("//")) {
    return { kind: "unknown" };
  }

  if (role === "admin") return classifyAdmin(pathname);
  if (role === "editor") return classifyEditor(pathname);
  return classifySites(pathname);
}

export function editorSlug(pathname: string): string | null {
  const route = classify("editor", pathname);
  if (route.kind !== "editor") return null;
  return route.slug;
}

function classifyAdmin(pathname: string): Route {
  if (pathname === "/" || pathname === "/index.html") return { kind: "app" };
  if (pathname.startsWith("/assets/")) return { kind: "asset" };
  if (isDevModule(pathname)) return { kind: "pass" };
  if (ADMIN_API.has(pathname)) return { kind: "admin-api", pathname };
  return { kind: "unknown" };
}

function classifyEditor(pathname: string): Route {
  if (pathname === "/" || pathname === "/index.html") return { kind: "app" };
  if (pathname.startsWith("/assets/")) return { kind: "asset" };
  if (isDevModule(pathname)) return { kind: "pass" };

  const editorApi = /^\/([^/]+)\/api(\/.*)?$/.exec(pathname);
  if (editorApi) {
    const slug = normalizeWorkspaceSlug(editorApi[1]);
    if (!slug) return { kind: "unknown" };
    const suffix = editorApi[2] ?? "";
    return { kind: "editor-api", slug, pathname: `/api${suffix}` };
  }

  const editor = /^\/([^/]+)\/?$/.exec(pathname);
  if (editor) {
    const slug = normalizeWorkspaceSlug(editor[1]);
    if (!slug) return { kind: "unknown" };
    return { kind: "editor", slug };
  }

  return { kind: "unknown" };
}

function classifySites(pathname: string): Route {
  if (pathname === "/" || pathname === "/index.html") return { kind: "sites-home" };
  const site = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  const slug = site ? normalizeWorkspaceSlug(site[1]) : null;
  if (!site || !slug) return { kind: "unknown" };
  const rest = site[2] ?? "";
  if (rest === "") return { kind: "redirect", to: `/${slug}/` };
  const file = siteFile(rest);
  if (!file) return { kind: "unknown" };
  return { kind: "site", slug, file };
}

function isDevModule(pathname: string): boolean {
  return pathname.startsWith("/src/") || pathname.startsWith("/@") || pathname.startsWith("/node_modules/");
}

function normalizeWorkspaceSlug(value: string): string | null {
  const named = workspaceSlug(value);
  return "slug" in named ? named.slug : null;
}

function siteFile(rest: string): string | null {
  if (rest === "/") return "index.html";
  const raw = rest.startsWith("/") ? rest.slice(1) : rest;
  const withIndex = raw.endsWith("/") ? `${raw}index.html` : raw;
  return normalizePath(withIndex);
}
