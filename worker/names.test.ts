import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { workspaceSlug } from "./names.ts";

describe("workspaceSlug", () => {
  it("accepts letters, numbers, and dashes", () => {
    assert.deepEqual(workspaceSlug("Blue-Otter"), { slug: "blue-otter" });
    assert.deepEqual(workspaceSlug(" class-2 "), { slug: "class-2" });
  });

  it("rejects other characters, bare dashes, and reserved names", () => {
    assert.deepEqual(workspaceSlug("my site"), { error: "Use letters, numbers, and dashes." });
    assert.deepEqual(workspaceSlug("-otter"), { error: "Use letters, numbers, and dashes." });
    assert.deepEqual(workspaceSlug("blue--otter"), { error: "Use letters, numbers, and dashes." });
    assert.deepEqual(workspaceSlug("edit"), { error: "That name is reserved." });
  });
});
