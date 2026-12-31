import { expect, it } from "vitest";
import { shortBranch, shortLocalPath } from "./sidebarDisplay";

it("shortens branch paths to the last two segments", () => {
  expect(shortBranch("https://svn.example.com/repos/demo/trunk")).toBe("demo/trunk");
  expect(shortBranch("file:///repo")).toBe("file:///repo");
  expect(shortBranch("trunk")).toBe("trunk");
});

it("shortens local paths to an ellipsis plus the last two segments", () => {
  expect(shortLocalPath("/Users/example/projects/demo")).toBe("…/projects/demo");
  expect(shortLocalPath("C:\\Users\\example\\projects\\demo")).toBe("…/projects/demo");
  expect(shortLocalPath("/demo")).toBe("/demo");
});
