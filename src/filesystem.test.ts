import { execFileSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  canSearchDirectory,
  inspectRootFile,
  readRegularFileNoFollow,
  readRegularFileNoFollowBuffer
} from "./filesystem.js";

const temporaryDirectories: string[] = [];

function makeDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-filesystem-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("filesystem safety helpers", () => {
  it("detects whether a repository directory is searchable", () => {
    const directory = makeDirectory();
    expect(canSearchDirectory(directory)).toBe(true);
  });

  it("inspects root file names with deterministic case-insensitive matching", () => {
    const directory = makeDirectory();
    writeFileSync(join(directory, "readme.md"), "# Project\n");

    expect(inspectRootFile(directory, "README.md")).toEqual({ status: "file" });
    expect(inspectRootFile(directory, "CONTRIBUTING.md")).toEqual({ status: "missing" });
  });

  it("prefers an exact-case root filename when multiple case variants exist", () => {
    const directory = makeDirectory();
    writeFileSync(join(directory, "readme.md"), "lowercase\n");
    writeFileSync(join(directory, "README.md"), "canonical\n");

    expect(inspectRootFile(directory, "README.md")).toEqual({ status: "file" });
  });

  it("reads a regular file through an opened descriptor", () => {
    const directory = makeDirectory();
    const path = join(directory, "package.json");
    writeFileSync(path, "{\"name\":\"fixture\"}");

    expect(readRegularFileNoFollow(path)).toEqual({
      status: "present",
      content: "{\"name\":\"fixture\"}"
    });
  });

  it("reads exact bytes through the same identity-checked descriptor", () => {
    const directory = makeDirectory();
    const path = join(directory, "manifest.json");
    const bytes = Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x31, 0x7d, 0x0a]);
    writeFileSync(path, bytes);

    expect(readRegularFileNoFollowBuffer(path)).toEqual({
      status: "present",
      content: bytes
    });
  });

  it("enforces explicit byte limits for safe file reads", () => {
    const directory = makeDirectory();
    const path = join(directory, "large.json");
    writeFileSync(path, "12345");

    expect(readRegularFileNoFollowBuffer(path, 4)).toEqual({ status: "too-large" });
    expect(readRegularFileNoFollow(path, 4)).toEqual({ status: "unreadable" });
  });

  it.skipIf(process.platform === "win32")("rejects a FIFO without opening or blocking on it", () => {
    const directory = makeDirectory();
    const fifo = join(directory, "handoff.json");
    execFileSync("mkfifo", [fifo]);

    expect(readRegularFileNoFollowBuffer(fifo)).toEqual({ status: "not-file" });
  });

  it("does not read directory or symlink paths as regular files", () => {
    const directory = makeDirectory();
    const target = join(directory, "target.json");
    const linked = join(directory, "linked.json");
    mkdirSync(join(directory, "nested"));
    writeFileSync(target, "{\"private\":true}");

    expect(readRegularFileNoFollow(join(directory, "nested"))).toEqual({ status: "not-file" });

    if (process.platform !== "win32") {
      symlinkSync(target, linked);
      expect(lstatSync(linked).isSymbolicLink()).toBe(true);
      expect(readRegularFileNoFollow(linked)).toEqual({ status: "not-file" });
    }
  });
});
