import { describe, expect, it } from "vitest";
import { deriveCheckoutFolderName } from "./repoUrl";

describe("deriveCheckoutFolderName", () => {
  it("uses the last path segment of a repository URL", () => {
    expect(deriveCheckoutFolderName("https://svn.example.com/repo/trunk")).toBe("trunk");
    expect(deriveCheckoutFolderName("svn://host.example.com/svn/project/")).toBe("project");
    expect(deriveCheckoutFolderName("file:///Users/me/Projects/my-wc")).toBe("my-wc");
    expect(deriveCheckoutFolderName("https://svn.example.com/repo/trunk?rev=12")).toBe("trunk");
    expect(deriveCheckoutFolderName("C:\\Users\\me\\wc")).toBe("wc");
  });

  it("falls back to repository when the URL has no usable path segment", () => {
    expect(deriveCheckoutFolderName("https://svn.example.com/")).toBe("repository");
    expect(deriveCheckoutFolderName("svn://host.example.com")).toBe("repository");
    expect(deriveCheckoutFolderName("file:///")).toBe("repository");
    expect(deriveCheckoutFolderName("")).toBe("repository");
  });
});
