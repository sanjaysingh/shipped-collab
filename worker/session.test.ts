import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expiryIsCurrent, readToken, signToken, type AdminToken } from "./auth.ts";
import { sha256Hex } from "./auth.ts";
import { handleApi } from "./api.ts";

const PASSPHRASE = "ship-local-test";

describe("admin token", () => {
  it("rejects a tampered token and an expired one", async () => {
    const token = await signToken(PASSPHRASE, { kind: "admin", exp: Date.now() + 60_000 });
    assert.equal(await readToken(PASSPHRASE, `${token.slice(0, -2)}aa`), null);
    assert.equal(expiryIsCurrent(Date.now() - 1, 60_000), false);
    const payload = await readToken<AdminToken>(PASSPHRASE, token);
    assert.equal(payload?.kind, "admin");
    assert.equal(expiryIsCurrent(payload?.exp, 60_000), true);
  });
});

describe("handleApi", () => {
  it("hides the website list until an administrator cookie is present", async () => {
    let listed = false;
    const env = fakeEnv([{ id: "1", slug: "harbor-desk", codeHash: "abc" }], () => {
      listed = true;
    });
    const hidden = await handleApi(request("https://admin.example.com/api/websites"), env, "/api/websites", null, "admin");
    assert.equal(hidden.status, 401);
    assert.equal(listed, false);
    assert.doesNotMatch(await hidden.text(), /harbor-desk/);

    const login = await handleApi(
      request("https://admin.example.com/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ passphrase: PASSPHRASE }),
      }),
      env,
      "/api/admin/login",
      null,
      "admin",
    );
    assert.equal(login.status, 200);
    const setCookie = login.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(setCookie, /Domain=/);

    const listedResponse = await handleApi(
      request("https://admin.example.com/api/websites", { headers: { cookie: setCookie.split(";")[0] } }),
      env,
      "/api/websites",
      null,
      "admin",
    );
    assert.equal(listedResponse.status, 200);
    assert.match(await listedResponse.text(), /harbor-desk/);
  });

  it("does not answer a same-site request for the website list", async () => {
    const env = fakeEnv([{ id: "1", slug: "harbor-desk", codeHash: "abc" }]);
    const login = await handleApi(
      request("https://admin.example.com/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ passphrase: PASSPHRASE }),
      }),
      env,
      "/api/admin/login",
      null,
      "admin",
    );
    const response = await handleApi(
      request("https://admin.example.com/api/websites", {
        headers: {
          cookie: (login.headers.get("set-cookie") ?? "").split(";")[0],
          origin: "https://sites.example.com",
          "sec-fetch-site": "same-site",
        },
      }),
      env,
      "/api/websites",
      null,
      "admin",
    );
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /harbor-desk/);
  });

  it("does not reveal another website when a code is used on the wrong editor", async () => {
    const code = "abcd-efgh-ijkl";
    const env = fakeEnv([{ id: "1", slug: "blue-otter", codeHash: await sha256Hex(code) }]);
    const response = await handleApi(
      request("https://edit.example.com/pine-note/api/join", {
        method: "POST",
        body: JSON.stringify({ code }),
      }),
      env,
      "/api/join",
      "pine-note",
      "editor",
    );
    assert.equal(response.status, 401);
    const text = await response.text();
    assert.doesNotMatch(text, /blue-otter/);
    assert.equal(response.headers.get("set-cookie"), null);
  });

  it("sets an editor cookie only for the website that matched", async () => {
    const code = "abcd-efgh-ijkl";
    const env = fakeEnv([{ id: "1", slug: "blue-otter", codeHash: await sha256Hex(code) }]);
    const joined = await handleApi(
      request("https://edit.example.com/blue-otter/api/join", {
        method: "POST",
        body: JSON.stringify({ code }),
      }),
      env,
      "/api/join",
      "blue-otter",
      "editor",
    );
    assert.equal(joined.status, 200);
    const setCookie = joined.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /Path=\/blue-otter/);
    const body = await joined.text();
    assert.match(body, /sites\.example\.com\/blue-otter/);
    assert.doesNotMatch(body, /pine-note/);

    const other = await handleApi(
      request("https://edit.example.com/pine-note/api/session", { headers: { cookie: setCookie.split(";")[0] } }),
      env,
      "/api/session",
      "pine-note",
      "editor",
    );
    assert.equal(other.status, 401);
    assert.doesNotMatch(await other.text(), /blue-otter/);
  });

  it("deletes a website only after an administrator confirms the name", async () => {
    const rows = [{ id: "1", slug: "harbor-desk", codeHash: "abc" }];
    const deletedKeys: string[] = [];
    const env = fakeEnv(rows, undefined, deletedKeys);
    const denied = await handleApi(
      request("https://admin.example.com/api/websites/delete", {
        method: "POST",
        body: JSON.stringify({ name: "harbor-desk" }),
      }),
      env,
      "/api/websites/delete",
      null,
      "admin",
    );
    assert.equal(denied.status, 401);
    assert.equal(rows.length, 1);

    const login = await handleApi(
      request("https://admin.example.com/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ passphrase: PASSPHRASE }),
      }),
      env,
      "/api/admin/login",
      null,
      "admin",
    );
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    const removed = await handleApi(
      request("https://admin.example.com/api/websites/delete", {
        method: "POST",
        headers: { cookie },
        body: JSON.stringify({ name: "harbor-desk" }),
      }),
      env,
      "/api/websites/delete",
      null,
      "admin",
    );
    assert.equal(removed.status, 200);
    assert.equal(rows.length, 0);
    assert.deepEqual(deletedKeys, ["1/index.html"]);
  });
});

function request(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (!headers.has("origin")) headers.set("origin", new URL(url).origin);
  return new Request(url, { ...init, headers });
}

function fakeEnv(rows: { id: string; slug: string; codeHash: string }[], onList?: () => void, deletedKeys?: string[]): Env {
  return {
    CREATOR_PASSPHRASE: PASSPHRASE,
    ADMIN_HOST: "admin.example.com",
    EDITOR_HOST: "edit.example.com",
    SITES_HOST: "sites.example.com",
    FILES: {
      async list() {
        return { objects: rows.map((row) => ({ key: `${row.id}/index.html` })), truncated: false };
      },
      async delete(keys: string[]) {
        deletedKeys?.push(...keys);
      },
    },
    DB: {
      prepare(sql: string) {
        const state = { args: [] as unknown[] };
        return {
          bind(...args: unknown[]) {
            state.args = args;
            return this;
          },
          async first() {
            if (sql.includes("WHERE slug = ?")) return rows.find((row) => row.slug === state.args[0]) ?? null;
            return null;
          },
          async all() {
            onList?.();
            return { results: rows.map((row) => ({ slug: row.slug })) };
          },
          async run() {
            if (sql.startsWith("DELETE FROM workspaces")) {
              const index = rows.findIndex((row) => row.id === state.args[0]);
              if (index >= 0) rows.splice(index, 1);
            }
          },
        };
      },
      async batch(statements: { run: () => Promise<void> }[]) {
        for (const statement of statements) await statement.run();
      },
    },
    JOIN_LIMIT: {
      getByName() {
        return { async attempt() { return true; } };
      },
    },
  } as unknown as Env;
}
