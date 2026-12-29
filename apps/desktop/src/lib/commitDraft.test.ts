import { afterEach, describe, expect, it, vi } from "vitest";
import { clearCommitDraft, readCommitDraft, writeCommitDraft } from "./commitDraft";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

function stubStorage(storage: Storage) {
  vi.stubGlobal("localStorage", storage);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Commit Draft storage", () => {
  it("round-trips a message-only Git draft per Workspace", () => {
    stubStorage(memoryStorage());

    writeCommitDraft("git-a", { message: "fix login" });

    expect(readCommitDraft("git-a")).toEqual({ message: "fix login", unversioned: [] });
  });

  it("round-trips an SVN message with unversioned selections", () => {
    stubStorage(memoryStorage());

    writeCommitDraft("svn-a", {
      message: "add files",
      unversioned: ["new.txt", "docs/guide.md"],
    });

    expect(readCommitDraft("svn-a")).toEqual({
      message: "add files",
      unversioned: ["new.txt", "docs/guide.md"],
    });
  });

  it("isolates drafts between Workspaces", () => {
    stubStorage(memoryStorage());

    writeCommitDraft("wc-a", { message: "one", unversioned: ["a.txt"] });
    writeCommitDraft("wc-b", { message: "two", unversioned: ["b.txt"] });

    expect(readCommitDraft("wc-a")).toEqual({ message: "one", unversioned: ["a.txt"] });
    expect(readCommitDraft("wc-b")).toEqual({ message: "two", unversioned: ["b.txt"] });

    clearCommitDraft("wc-a");

    expect(readCommitDraft("wc-a")).toEqual({ message: "", unversioned: [] });
    expect(readCommitDraft("wc-b")).toEqual({ message: "two", unversioned: ["b.txt"] });
  });

  it("reads defaults for missing values", () => {
    stubStorage(memoryStorage());

    expect(readCommitDraft("never-written")).toEqual({ message: "", unversioned: [] });
  });

  it.each([
    "{not json",
    "42",
    "null",
    JSON.stringify(["unexpected", "array"]),
    JSON.stringify({ message: 42, unversioned: "not-a-list" }),
  ])("reads defaults for corrupt stored value %s", (raw) => {
    const storage = memoryStorage();
    stubStorage({
      ...storage,
      getItem: () => raw,
    });

    expect(readCommitDraft("wc-corrupt")).toEqual({ message: "", unversioned: [] });
  });

  it("keeps valid fields and drops non-string unversioned entries", () => {
    stubStorage({
      ...memoryStorage(),
      getItem: () => JSON.stringify({ message: "ok", unversioned: ["a.txt", 7, null, "b.txt"] }),
    });

    expect(readCommitDraft("wc-partial")).toEqual({
      message: "ok",
      unversioned: ["a.txt", "b.txt"],
    });
  });

  it("persists clearing the message to empty instead of keeping the old draft", () => {
    stubStorage(memoryStorage());

    writeCommitDraft("wc-a", { message: "old message" });
    writeCommitDraft("wc-a", { message: "" });

    expect(readCommitDraft("wc-a")).toEqual({ message: "", unversioned: [] });
  });

  it("removes the stored draft on clear", () => {
    const storage = memoryStorage();
    stubStorage(storage);

    writeCommitDraft("wc-a", { message: "keep me", unversioned: ["x.txt"] });
    expect(storage.length).toBe(1);

    clearCommitDraft("wc-a");

    expect(readCommitDraft("wc-a")).toEqual({ message: "", unversioned: [] });
    expect(storage.length).toBe(0);
  });

  it("defaults silently when localStorage is unavailable or throws", () => {
    vi.stubGlobal("localStorage", undefined);

    expect(readCommitDraft("wc-a")).toEqual({ message: "", unversioned: [] });
    expect(() => writeCommitDraft("wc-a", { message: "x" })).not.toThrow();
    expect(() => clearCommitDraft("wc-a")).not.toThrow();

    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });

    expect(readCommitDraft("wc-a")).toEqual({ message: "", unversioned: [] });
    expect(() => writeCommitDraft("wc-a", { message: "x" })).not.toThrow();
    expect(() => clearCommitDraft("wc-a")).not.toThrow();
  });
});
