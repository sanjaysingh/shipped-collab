import { readFileSync } from "node:fs";

const name = process.argv[2];
const base = (process.argv[3] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
if (!name || name.includes("://")) {
  console.error("Usage: npm run website:create -- <name> [base-url]");
  console.error("The name can use letters, numbers, and dashes.");
  process.exit(1);
}
const passphrase = readPassphrase();
const response = await fetch(`${base}/api/websites`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ passphrase, name }),
});
const body = await response.json();
if (!response.ok) {
  console.error(body.error ?? "Could not create the website.");
  process.exit(1);
}

console.log(`Website             ${body.slug}`);
console.log(`website-edit-code   ${body.code}`);
console.log(`Editor     ${body.editorUrl}`);
console.log(`Site       ${body.siteUrl}`);

function readPassphrase() {
  if (process.env.CREATOR_PASSPHRASE) return process.env.CREATOR_PASSPHRASE;
  try {
    const text = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    const line = text.split(/\r?\n/).find((entry) => entry.startsWith("CREATOR_PASSPHRASE="));
    const value = line?.slice("CREATOR_PASSPHRASE=".length).trim();
    if (value) return value;
  } catch {
    // Fall through to the missing-passphrase error.
  }
  console.error("Set CREATOR_PASSPHRASE or add it to .dev.vars.");
  process.exit(1);
}
