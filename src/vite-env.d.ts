/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ADMIN_HOST?: string;
  readonly VITE_EDITOR_HOST?: string;
  readonly VITE_SITES_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
