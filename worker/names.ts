const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const RESERVED = new Set(["edit", "assets", "api", "src", "node_modules"]);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function workspaceSlug(input: string): { slug: string } | { error: string } {
  const slug = input.trim().toLowerCase();
  if (slug.length < 1 || slug.length > 63 || !SLUG.test(slug)) {
    return { error: "Use letters, numbers, and dashes." };
  }
  if (RESERVED.has(slug)) return { error: "That name is reserved." };
  return { slug };
}

export function makeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let raw = "";
  for (const byte of bytes) raw += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}
