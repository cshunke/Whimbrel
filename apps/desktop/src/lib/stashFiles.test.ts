import { expect, it } from "vitest";
import { stashFiles } from "./stashFiles";

it("splits a stash by file without interpreting lines inside hunks as paths", () => {
  const files = stashFiles(`diff --git a/new file b/new file
new file mode 100644
--- /dev/null
+++ b/new file\t
@@ -0,0 +1,2 @@
+diff --git a/a b/a
+++ example
diff --git a/deleted b/deleted
--- a/deleted
+++ /dev/null
@@ -1 +0,0 @@
-old
`);
  expect(files.map(file => file.path)).toEqual(["new file", "deleted"]);
  expect(files[0].unifiedDiff).toContain("+++ example");
  expect(files[1].unifiedDiff).not.toContain("new file");
});

it("keeps binary and rename-only metadata and accepts an empty stash", () => {
  const files = stashFiles(`diff --git a/图 标.png b/图 标.png
Binary files a/图 标.png and b/图 标.png differ
diff --git a/a b/b
similarity index 100%
rename from a
rename to b
`);
  expect(files[0]).toMatchObject({ path: "图 标.png", isBinary: true });
  expect(files[1].path).toBe("b");
  expect(stashFiles("")).toEqual([]);
});
