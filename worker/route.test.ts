import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classify, editorSlug, hostRole, publicOrigins, type HostNames } from "./route.ts";
import { STARTER_FILES } from "./starter.ts";

const hosts: HostNames = { admin: "admin.example.com", editor: "edit.example.com", sites: "sites.example.com" };
const localOnly: HostNames = { admin: "", editor: "", sites: "" };

describe("hostRole", () => {
  it("keeps the admin, editor, and sites on separate hosts", () => {
    assert.equal(hostRole("admin.example.com", hosts), "admin");
    assert.equal(hostRole("shipped.localhost", hosts), "admin");
    assert.equal(hostRole("127.0.0.1", hosts), "admin");
    assert.equal(hostRole("edit.example.com", hosts), "editor");
    assert.equal(hostRole("edit.localhost", hosts), "editor");
    assert.equal(hostRole("sites.example.com", hosts), "sites");
    assert.equal(hostRole("sites.localhost", hosts), "sites");
    assert.equal(hostRole("example.com", hosts), null);
    assert.equal(hostRole("admin.example.com", localOnly), null);
  });
});

describe("publicOrigins", () => {
  it("points local and configured links at the editor and sites hosts", () => {
    assert.deepEqual(publicOrigins("http://127.0.0.1:8787/api/websites", hosts), {
      sites: "http://sites.localhost:8787",
      editor: "http://edit.localhost:8787",
    });
    assert.deepEqual(publicOrigins("https://admin.example.com/", hosts), {
      sites: "https://sites.example.com",
      editor: "https://edit.example.com",
    });
  });
});

describe("classify", () => {
  it("serves the admin home and refuses website paths there", () => {
    assert.deepEqual(classify("admin", "/"), { kind: "app" });
    assert.deepEqual(classify("admin", "/api/websites"), { kind: "admin-api", pathname: "/api/websites" });
    assert.deepEqual(classify("admin", "/api/admin/login"), { kind: "admin-api", pathname: "/api/admin/login" });
    assert.deepEqual(classify("admin", "/api/websites/reset-code"), { kind: "admin-api", pathname: "/api/websites/reset-code" });
    assert.deepEqual(classify("admin", "/api/websites/delete"), { kind: "admin-api", pathname: "/api/websites/delete" });
    assert.deepEqual(classify("admin", "/blue-otter"), { kind: "unknown" });
    assert.deepEqual(classify("admin", "/edit/blue-otter"), { kind: "unknown" });
    assert.deepEqual(classify("admin", "/assets/index.js"), { kind: "asset" });
    assert.deepEqual(classify("admin", "/src/main.tsx"), { kind: "pass" });
  });

  it("serves one editor and its API", () => {
    assert.deepEqual(classify("editor", "/"), { kind: "app" });
    assert.deepEqual(classify("editor", "/blue-otter"), { kind: "editor", slug: "blue-otter" });
    assert.deepEqual(classify("editor", "/blue-otter/"), { kind: "editor", slug: "blue-otter" });
    assert.equal(editorSlug("/blue-otter"), "blue-otter");
    assert.equal(editorSlug("/"), null);
    assert.equal(editorSlug("/edit/blue-otter"), null);
    assert.deepEqual(classify("editor", "/blue-otter/api/files"), {
      kind: "editor-api",
      slug: "blue-otter",
      pathname: "/api/files",
    });
    assert.deepEqual(classify("editor", "/api/websites"), { kind: "unknown" });
  });

  it("serves one website and no directory", () => {
    assert.deepEqual(classify("sites", "/"), { kind: "sites-home" });
    assert.deepEqual(classify("sites", "/blue-otter"), { kind: "redirect", to: "/blue-otter/" });
    assert.deepEqual(classify("sites", "/blue-otter/"), { kind: "site", slug: "blue-otter", file: "index.html" });
    assert.deepEqual(classify("sites", "/Blue-Otter/"), { kind: "site", slug: "blue-otter", file: "index.html" });
    assert.deepEqual(classify("sites", "/blue-otter/styles.css"), { kind: "site", slug: "blue-otter", file: "styles.css" });
    assert.deepEqual(classify("sites", "/api/websites"), { kind: "unknown" });
    assert.deepEqual(classify("sites", "/edit/blue-otter"), { kind: "unknown" });
    assert.deepEqual(classify("sites", "/assets/index.js"), { kind: "unknown" });
    assert.deepEqual(classify("sites", "/blue-otter/../index.html"), { kind: "unknown" });
    assert.deepEqual(classify("sites", "/blue-otter/file.php"), { kind: "unknown" });
  });
});

describe("starter files", () => {
  it("links styles and scripts relatively so they stay inside the website path", () => {
    const html = STARTER_FILES.find((file) => file.path === "index.html")?.content ?? "";
    assert.match(html, /href="styles\.css"/);
    assert.match(html, /src="main\.js"/);
    assert.match(html, /<table>/);
    assert.doesNotMatch(html, /(?:href|src)="\//);
  });
});
