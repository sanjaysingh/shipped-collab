import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const admin = required("ADMIN_HOST");
const editor = required("EDITOR_HOST");
const sites = required("SITES_HOST");
const databaseId = required("D1_DATABASE_ID");

const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
config.vars = { ADMIN_HOST: admin, EDITOR_HOST: editor, SITES_HOST: sites };
config.routes = [admin, editor, sites].map((pattern) => ({ pattern, custom_domain: true }));
for (const database of config.d1_databases ?? []) database.database_id = databaseId;
writeFileSync(new URL("../wrangler.generated.jsonc", import.meta.url), JSON.stringify(config, null, 2));

const env = {
  ...process.env,
  VITE_ADMIN_HOST: admin,
  VITE_EDITOR_HOST: editor,
  VITE_SITES_HOST: sites,
};
run("npm", ["run", "build"]);
run("npx", ["wrangler", "deploy", "--config", "wrangler.generated.jsonc"]);

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Set ${name} before deploying. It stays out of the repository.`);
    process.exit(1);
  }
  return value;
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env, shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
