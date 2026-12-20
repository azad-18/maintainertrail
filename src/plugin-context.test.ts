import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPluginRepositoryContext } from "./plugin-context.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const root = mkdtempSync(join(tmpdir(), "relay-plugin-context-"));
  temporaryDirectories.push(root);
  return root;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("createPluginRepositoryContext", () => {
  it("reads regular files and returns deterministic root and nested directory listings", () => {
    const root = makeRepository();
    writeFileSync(join(root, "README.md"), "# Example\n");
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(join(root, ".github", "workflows", "z.yml"), "name: Z\n");
    writeFileSync(join(root, ".github", "workflows", "a.yml"), "name: A\n");

    const context = createPluginRepositoryContext(root);
    expect(context.target).toBe(realpathSync(root));
    expect(context.readFile("README.md")).toEqual({
      status: "present",
      path: "README.md",
      content: "# Example\n"
    });
    expect(context.listDirectory()).toEqual({
      status: "available",
      path: "",
      entries: [
        { name: ".github", kind: "directory" },
        { name: "README.md", kind: "file" }
      ]
    });
    expect(context.listDirectory(".github/workflows")).toEqual({
      status: "available",
      path: ".github/workflows",
      entries: [
        { name: "a.yml", kind: "file" },
        { name: "z.yml", kind: "file" }
      ]
    });
  });

  it("returns explicit missing, non-file, and invalid-path statuses", () => {
    const root = makeRepository();
    mkdirSync(join(root, "folder"));
    writeFileSync(join(root, "not-directory.txt"), "data");
    const context = createPluginRepositoryContext(root);

    expect(context.readFile("missing.txt").status).toBe("missing");
    expect(context.readFile("folder").status).toBe("not-file");
    expect(context.readFile("not-directory.txt/child.txt").status).toBe("not-directory");
    expect(context.readFile("../outside.txt").status).toBe("invalid-path");
    expect(context.readFile("/etc/passwd").status).toBe("invalid-path");
    expect(context.readFile("C:/Windows/win.ini").status).toBe("invalid-path");
    expect(context.readFile("nested//file.txt").status).toBe("invalid-path");
    expect(context.readFile("nested/./file.txt").status).toBe("invalid-path");
    expect(context.readFile("nested\\file.txt").status).toBe("invalid-path");
    expect(context.listDirectory("../outside").status).toBe("invalid-path");
    expect(context.listDirectory("not-directory.txt").status).toBe("not-directory");
    expect(context.readFile("x".repeat(1025)).status).toBe("invalid-path");
  });

  it.skipIf(process.platform === "win32")("never follows symlinked files or directories", () => {
    const root = makeRepository();
    const outside = mkdtempSync(join(tmpdir(), "relay-plugin-context-outside-"));
    temporaryDirectories.push(outside);
    writeFileSync(join(outside, "secret.txt"), "do-not-read\n");
    symlinkSync(join(outside, "secret.txt"), join(root, "secret.txt"));
    symlinkSync(outside, join(root, "linked-dir"), "dir");

    const context = createPluginRepositoryContext(root);
    expect(context.readFile("secret.txt").status).toBe("symlink");
    expect(context.readFile("linked-dir/secret.txt").status).toBe("symlink");
    expect(context.listDirectory("linked-dir").status).toBe("symlink");

    const rootListing = context.listDirectory();
    expect(rootListing.status).toBe("available");
    if (rootListing.status !== "available") throw new Error("Expected directory listing");
    expect(rootListing.entries).toContainEqual({ name: "secret.txt", kind: "symlink" });
    expect(rootListing.entries).toContainEqual({ name: "linked-dir", kind: "symlink" });
  });

  it.skipIf(process.platform === "win32")("allows an explicitly selected symlinked repository root but not symlink traversal inside it", () => {
    const root = makeRepository();
    writeFileSync(join(root, "README.md"), "# Selected root\n");
    const alias = join(root, "selected-root");
    symlinkSync(root, alias, "dir");

    const context = createPluginRepositoryContext(alias);
    expect(context.target).toBe(realpathSync(root));
    expect(context.readFile("README.md")).toMatchObject({
      status: "present",
      content: "# Selected root\n"
    });
  });

  it.skipIf(process.platform === "win32")("rejects a FIFO repository file without blocking", () => {
    const root = makeRepository();
    execFileSync("mkfifo", [join(root, "pipe.txt")]);
    const context = createPluginRepositoryContext(root);

    expect(context.readFile("pipe.txt").status).toBe("not-file");
  });

  it("enforces configured file byte limits", () => {
    const root = makeRepository();
    writeFileSync(join(root, "small.txt"), "12345");
    writeFileSync(join(root, "large.txt"), "123456");
    const context = createPluginRepositoryContext(root, { maxFileBytes: 5 });

    expect(context.readFile("small.txt")).toMatchObject({ status: "present", content: "12345" });
    expect(context.readFile("large.txt").status).toBe("too-large");
  });

  it("limits directory results and refuses partial unsorted inventories", () => {
    const root = makeRepository();
    writeFileSync(join(root, "a"), "");
    writeFileSync(join(root, "b"), "");
    writeFileSync(join(root, "c"), "");
    const context = createPluginRepositoryContext(root, { maxDirectoryEntries: 2 });

    expect(context.listDirectory().status).toBe("too-many-entries");
  });

  it("validates context limits and target directory at construction", () => {
    const root = makeRepository();
    expect(() => createPluginRepositoryContext(root, { maxFileBytes: 0 })).toThrow("maxFileBytes");
    expect(() => createPluginRepositoryContext(root, { maxDirectoryEntries: 5001 })).toThrow("maxDirectoryEntries");
    expect(() => createPluginRepositoryContext(join(root, "missing"))).toThrow("does not exist");
    expect(() => createPluginRepositoryContext(join(root, "missing.txt"))).toThrow("does not exist");
  });
});
