import { describe, expect, it } from "vitest";
import { parseUpdateRevision } from "./updateRevision";

describe("parseUpdateRevision", () => {
  it("maps HEAD to a null revision", () => {
    expect(parseUpdateRevision("head", "")).toEqual({ valid: true, revision: null });
    expect(parseUpdateRevision("head", "ignored")).toEqual({ valid: true, revision: null });
  });

  it("accepts positive revision numbers and trims whitespace", () => {
    expect(parseUpdateRevision("revision", "1")).toEqual({ valid: true, revision: 1 });
    expect(parseUpdateRevision("revision", " 1420 ")).toEqual({ valid: true, revision: 1420 });
  });

  it.each(["", "   ", "0", "-4", "1.5", "12a", "01", "9007199254740992"])(
    "rejects invalid revision input %j",
    (input) => {
      expect(parseUpdateRevision("revision", input)).toEqual({ valid: false });
    }
  );
});
