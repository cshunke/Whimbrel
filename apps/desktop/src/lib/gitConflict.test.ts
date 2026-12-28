import { expect, it } from "vitest";
import { chooseConflict, editConflictText, scanConflictMarkers } from "./gitConflict";

it("chooses only the selected block and keeps adjacent edits, empty sides and the final newline state", () => {
  const text = "edited\n<<<<<<< HEAD\n=======\nb\n>>>>>>> topic\n<<<<<<< HEAD\na\n=======\n>>>>>>> topic\ntail";
  const { blocks } = scanConflictMarkers(text);
  expect(blocks).toHaveLength(2);
  const result = chooseConflict(text, blocks[1], "ours");
  expect(chooseConflict(result, blocks[0], "theirs")).toBe("edited\nb\na\ntail");
  expect(chooseConflict(result, blocks[0], "ours")).toBe("edited\na\ntail");
});

it.each([3, 7, 12])("handles width %i diff3 markers, excluding the base from both", width => {
  const text = `前\r\n${"<".repeat(width)} HEAD\r\n左\r\n${"|".repeat(width)} base\r\n原\r\n${"=".repeat(width)}\r\n右\r\n${">".repeat(width)} topic`;
  const { blocks, hasMarkers } = scanConflictMarkers(text);
  expect(hasMarkers).toBe(true);
  expect(chooseConflict(text, blocks[0], "both")).toBe("前\r\n左\r\n右\r\n");
  expect(scanConflictMarkers("=".repeat(width), [blocks[0].width]).hasMarkers).toBe(true);
});

it("blocks malformed or leftover markers without offering unsafe replacements", () => {
  for (const text of ["<<<<<<< HEAD\n=======\n>>>>>>>> topic", "||||||| base", "=======", ">>>>>>> topic"]) {
    expect(scanConflictMarkers(text)).toEqual({ blocks: [], hasMarkers: true });
  }
  expect(scanConflictMarkers("prefix <<<<<<< HEAD\n>>> shift\n=======title\n").hasMarkers).toBe(false);
});

it("preserves CRLF on typing and leaves mixed line endings outside the edit intact", () => {
  expect(editConflictText("a\r\nb\r\n", "a\nx\nb\n", "\r\n")).toBe("a\r\nx\r\nb\r\n");
  expect(editConflictText("a\r\nb\nc", "a\nB\nc", "\r\n")).toBe("a\r\nB\nc");
  expect(editConflictText("", "new\nfile", "\r\n")).toBe("new\r\nfile");
});
