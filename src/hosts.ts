import type { HostNames } from "../worker/route";

export function clientHosts(): HostNames {
  return {
    admin: (import.meta.env.VITE_ADMIN_HOST ?? "").trim().toLowerCase(),
    editor: (import.meta.env.VITE_EDITOR_HOST ?? "").trim().toLowerCase(),
    sites: (import.meta.env.VITE_SITES_HOST ?? "").trim().toLowerCase(),
  };
}
