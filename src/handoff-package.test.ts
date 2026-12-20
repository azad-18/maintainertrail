import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createHandoffPackage, HANDOFF_PACKAGE_SCHEMA_VERSION } from "./handoff-package.js";

const temporaryDirectories: string[] = [];

function makeDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-handoff-package-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("createHandoffPackage", () => {
  it("writes deterministic Markdown, JSON, and a SHA-256 manifest", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "handoff-package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Example\n");

    const result = createHandoffPackage(target, output);
    const reportJson = readFileSync(join(output, "handoff.json"), "utf8");
    const markdown = readFileSync(join(output, "handoff.md"), "utf8");
    const manifest = JSON.parse(readFileSync(join(output, "manifest.json"), "utf8")) as {
      schemaVersion: string;
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };

    expect(result.outputDirectory).toBe(output);
    expect(result.files).toEqual(["handoff.json", "handoff.md", "manifest.json"]);
    expect(manifest.schemaVersion).toBe(HANDOFF_PACKAGE_SCHEMA_VERSION);
    expect(manifest.handoffReportSchemaVersion).toBe("1.0");
    expect(JSON.parse(reportJson).target).toBe(target);
    expect(markdown).toContain("README: present");
    expect(manifest.files).toEqual([
      {
        path: "handoff.json",
        sha256: createHash("sha256").update(reportJson).digest("hex")
      },
      {
        path: "handoff.md",
        sha256: createHash("sha256").update(markdown).digest("hex")
      }
    ]);
    expect(lstatSync(output).isDirectory()).toBe(true);
    expect(lstatSync(join(output, "handoff.json")).isFile()).toBe(true);
  });

  it("refuses to overwrite an existing output directory", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "existing-package");
    mkdirSync(target);
    mkdirSync(output);
    writeFileSync(join(output, "keep.txt"), "do not overwrite");

    expect(() => createHandoffPackage(target, output)).toThrow("already exists");
    expect(readFileSync(join(output, "keep.txt"), "utf8")).toBe("do not overwrite");
  });

  it("refuses an output directory inside the target repository", () => {
    const target = makeDirectory();
    const output = join(target, "handoff-package");

    expect(() => createHandoffPackage(target, output)).toThrow("outside the target repository");
    expect(() => lstatSync(output)).toThrow();
  });

  it("resolves symlinked output parents before checking repository containment", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const linkedParent = join(parent, "linked-parent");
    mkdirSync(target);
    symlinkSync(target, linkedParent, "dir");

    expect(() => createHandoffPackage(target, join(linkedParent, "package")))
      .toThrow("outside the target repository");
    expect(() => lstatSync(join(target, "package"))).toThrow();
  });

  it("rejects a missing output parent without creating directories", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const missingParent = join(parent, "missing-parent");
    mkdirSync(target);

    expect(() => createHandoffPackage(target, join(missingParent, "package"))).toThrow();
    expect(() => lstatSync(missingParent)).toThrow();
  });
});
