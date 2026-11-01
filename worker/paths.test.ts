import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizePath } from "./paths.ts";

describe("normalizePath", () => {
  it("accepts nested web files", () => {
    assert.equal(normalizePath("/css/site.css"), "css/site.css");
    assert.equal(normalizePath("index.html"), "index.html");
  });

  it("rejects traversal and unknown types", () => {
    assert.equal(normalizePath("../index.html"), null);
    assert.equal(normalizePath("css/../../index.html"), null);
    assert.equal(normalizePath("notes.txt\\secret.html"), null);
    assert.equal(normalizePath("readme"), null);
    assert.equal(normalizePath("file.php"), null);
  });
});
