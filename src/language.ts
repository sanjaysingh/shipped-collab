export function languageFor(path: string): string {
  if (path.endsWith(".html") || path.endsWith(".htm")) return "html";
  if (path.endsWith(".css")) return "css";
  if (path.endsWith(".js") || path.endsWith(".mjs")) return "javascript";
  if (path.endsWith(".json") || path.endsWith(".map")) return "json";
  if (path.endsWith(".svg") || path.endsWith(".md") || path.endsWith(".txt")) return "plaintext";
  return "plaintext";
}

export function isTextFile(path: string): boolean {
  return /\.(html?|css|js|mjs|json|svg|txt|md|map)$/i.test(path);
}
