import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const admin = required("ADMIN_HOST");
const editor = required("EDITOR_HOST");
const sites = required("SITES_HOST");
const databaseId = required("D1_DATABASE_ID");

const env = {
  ...process.env,
  VITE_ADMIN_HOST: admin,
  VITE_EDITOR_HOST: editor,
  VITE_SITES_HOST: sites,
};
run("npm", ["run", "build"]);

const root = fileURLToPath(new URL("..", import.meta.url));
const deployConfigPath = resolve(root, ".wrangler/deploy/config.json");
const deployConfig = JSON.parse(readFileSync(deployConfigPath, "utf8"));
const workerConfigPath = resolve(dirname(deployConfigPath), deployConfig.configPath);
const workerConfig = JSON.parse(readFileSync(workerConfigPath, "utf8"));
if (!workerConfig.assets?.directory) {
  console.error("The Vite build did not set an assets directory.");
  process.exit(1);
}
workerConfig.vars = { ADMIN_HOST: admin, EDITOR_HOST: editor, SITES_HOST: sites };
workerConfig.routes = [admin, editor, sites].map((pattern) => ({ pattern, custom_domain: true }));
for (const database of workerConfig.d1_databases ?? []) database.database_id = databaseId;
writeFileSync(workerConfigPath, JSON.stringify(workerConfig));

run("npx", ["wrangler", "deploy"]);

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
