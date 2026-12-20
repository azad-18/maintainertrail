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
import { MAX_PLUGIN_PACKAGES_PER_VALIDATION, parsePluginManifest, validatePluginPackage, validatePluginPackages } from "./plugin-manifest.js";

const temporaryDirectories: string[] = [];

function sampleManifest() {
  return {
    schemaVersion: "1.0",
    id: "org.example.maintainer-checks",
    name: "Example maintainer checks",
    version: "0.1.0",
    apiVersion: "1.0",
    description: "Adds deterministic checks for organization-specific maintainer documentation.",
    entrypoint: "dist/index.js",
    capabilities: ["repository.read", "report.findings"],
    checks: [
      {
        id: "runbook-document",
        description: "Checks whether the repository includes an organization runbook."
      }
    ],
    minRelayVersion: "0.1.0",
    license: "MIT",
    repository: "https://github.com/example/relay-plugin-maintainer-checks",
    tags: ["documentation", "continuity"]
  };
}

function makePluginPackage(manifest: unknown = sampleManifest()): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-plugin-validation-"));
  temporaryDirectories.push(directory);
  mkdirSync(join(directory, "dist"));
  writeFileSync(join(directory, "relay-plugin.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(directory, "dist", "index.js"), "throw new Error('validator must not execute this file');\n");
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("parsePluginManifest", () => {
  it("accepts the documented plugin manifest fixture", () => {
    const manifest = parsePluginManifest(sampleManifest());
    expect(manifest.id).toBe("org.example.maintainer-checks");
    expect(manifest.capabilities).toEqual(["repository.read", "report.findings"]);
    expect(manifest.checks[0]?.id).toBe("runbook-document");
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.capabilities)).toBe(true);
    expect(Object.isFrozen(manifest.checks)).toBe(true);
    expect(Object.isFrozen(manifest.checks[0])).toBe(true);
    expect(Object.isFrozen(manifest.tags)).toBe(true);
  });

  it("rejects non-object values, unsupported schema versions, and unknown properties", () => {
    expect(() => parsePluginManifest(null)).toThrow("top-level JSON value");
    expect(() => parsePluginManifest({ ...sampleManifest(), schemaVersion: "2.0" }))
      .toThrow("schemaVersion must be 1.0");
    expect(() => parsePluginManifest({ ...sampleManifest(), unexpected: true }))
      .toThrow("unsupported property");
  });

  it("validates plugin identifiers and descriptive fields", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), id: "UPPER" })).toThrow("id must");
    expect(() => parsePluginManifest({ ...sampleManifest(), name: " " })).toThrow("name must");
    expect(() => parsePluginManifest({ ...sampleManifest(), description: "x".repeat(281) }))
      .toThrow("description must");
  });

  it("validates strict SemVer values including leading zero and prerelease rules", () => {
    expect(parsePluginManifest({ ...sampleManifest(), version: "1.2.3-alpha.1+build.8" }).version)
      .toBe("1.2.3-alpha.1+build.8");
    expect(() => parsePluginManifest({ ...sampleManifest(), version: "01.2.3" }))
      .toThrow("version must be a valid SemVer");
    expect(() => parsePluginManifest({ ...sampleManifest(), version: "1.2.3-01" }))
      .toThrow("version must be a valid SemVer");
  });

  it("rejects unsupported capabilities and duplicate capabilities", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), capabilities: ["repository.write"] }))
      .toThrow("unsupported capability");
    expect(() => parsePluginManifest({ ...sampleManifest(), capabilities: ["repository.read", "repository.read"] }))
      .toThrow("capabilities must not contain duplicates");
  });

  it("rejects empty checks, invalid check IDs, and duplicate check IDs", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), checks: [] })).toThrow("checks must be a non-empty");
    expect(() => parsePluginManifest({
      ...sampleManifest(),
      checks: [{ id: "Bad_ID", description: "A check." }]
    })).toThrow("invalid id");
    expect(() => parsePluginManifest({
      ...sampleManifest(),
      checks: [
        { id: "same-check", description: "First." },
        { id: "same-check", description: "Second." }
      ]
    })).toThrow("check IDs must be unique");
  });

  it("rejects unsafe entrypoint paths", () => {
    for (const entrypoint of ["../outside.js", "dist/../../outside.js", "/tmp/plugin.js", "dist//index.js", "dist/./index.js", "dist\\\\index.js"]) {
      expect(() => parsePluginManifest({ ...sampleManifest(), entrypoint })).toThrow("entrypoint");
    }
  });

  it("checks Relay compatibility bounds and rejects inverted bounds", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), minRelayVersion: "0.2.0" }))
      .toThrow("requires RELAY 0.2.0");
    expect(() => parsePluginManifest({ ...sampleManifest(), minRelayVersion: "0.0.1", maxRelayVersion: "0.0.9" }))
      .toThrow("supports RELAY versions up to 0.0.9");
    expect(() => parsePluginManifest({
      ...sampleManifest(),
      minRelayVersion: "0.2.0",
      maxRelayVersion: "0.1.0"
    })).toThrow("must not be greater");
  });

  it("rejects repository URLs that embed userinfo credentials", () => {
    expect(() => parsePluginManifest({
      ...sampleManifest(),
      repository: "https://maintainer:secret@example.com/org/project"
    })).toThrow("must not embed usernames or passwords");
  });

  it("rejects unsupported repository URI schemes", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), repository: "javascript:alert(1)" }))
      .toThrow("absolute HTTP or HTTPS URI");
  });

  it("rejects invalid optional metadata and duplicate tags", () => {
    expect(() => parsePluginManifest({ ...sampleManifest(), license: "" })).toThrow("license must");
    expect(() => parsePluginManifest({ ...sampleManifest(), repository: "not-a-uri" })).toThrow("repository must");
    expect(() => parsePluginManifest({ ...sampleManifest(), tags: ["same", "same"] }))
      .toThrow("tags must not contain duplicates");
  });
});

describe("validatePluginPackage", () => {
  it("validates a package without importing or executing its entrypoint", () => {
    const directory = makePluginPackage();
    const result = validatePluginPackage(directory);
    expect(result.manifest.id).toBe("org.example.maintainer-checks");
    expect(result.entrypointPath).toBe(realpathSync(join(directory, "dist", "index.js")));
  });

  it("rejects a missing manifest, malformed JSON, and an oversized manifest", () => {
    const missing = mkdtempSync(join(tmpdir(), "relay-plugin-missing-"));
    temporaryDirectories.push(missing);
    expect(() => validatePluginPackage(missing)).toThrow("Unable to read plugin manifest");

    const malformed = makePluginPackage();
    writeFileSync(join(malformed, "relay-plugin.json"), "{ invalid json");
    expect(() => validatePluginPackage(malformed)).toThrow("not valid JSON");

    const oversized = makePluginPackage();
    writeFileSync(join(oversized, "relay-plugin.json"), " ".repeat(1024 * 1024 + 1));
    expect(() => validatePluginPackage(oversized)).toThrow("validation limit");
  });

  it.skipIf(process.platform === "win32")("rejects FIFO manifests and entrypoints without blocking", () => {
    const manifestPackage = makePluginPackage();
    const manifestPath = join(manifestPackage, "relay-plugin.json");
    rmSync(manifestPath);
    execFileSync("mkfifo", [manifestPath]);
    expect(() => validatePluginPackage(manifestPackage)).toThrow("Unable to read plugin manifest");

    const entrypointPackage = makePluginPackage();
    const entrypointPath = join(entrypointPackage, "dist", "index.js");
    rmSync(entrypointPath);
    execFileSync("mkfifo", [entrypointPath]);
    expect(() => validatePluginPackage(entrypointPackage)).toThrow("regular files and non-symlink directories");
  });

  it("requires the entrypoint to exist as a regular file", () => {
    const directory = makePluginPackage();
    rmSync(join(directory, "dist", "index.js"));
    expect(() => validatePluginPackage(directory)).toThrow("entrypoint does not exist");
  });

  it.skipIf(process.platform === "win32")("rejects symlinked manifests and symlinked entrypoint path components", () => {
    const directory = makePluginPackage();
    const external = join(directory, "outside.js");
    writeFileSync(external, "export const relayPlugin = {};\n");
    rmSync(join(directory, "relay-plugin.json"));
    symlinkSync(external, join(directory, "relay-plugin.json"));

    expect(() => validatePluginPackage(directory)).toThrow("Unable to read plugin manifest");

    const withSymlink = makePluginPackage();
    const externalDir = join(withSymlink, "external");
    mkdirSync(externalDir);
    writeFileSync(join(externalDir, "index.js"), "export const relayPlugin = {};\n");
    rmSync(join(withSymlink, "dist"), { recursive: true });
    symlinkSync(externalDir, join(withSymlink, "dist"), "dir");
    expect(() => validatePluginPackage(withSymlink)).toThrow("regular files and non-symlink directories");
  });

  it.skipIf(process.platform === "win32")("rejects a symlinked entrypoint file", () => {
    const directory = makePluginPackage();
    const external = join(directory, "external.js");
    writeFileSync(external, "export const relayPlugin = {};\n");
    rmSync(join(directory, "dist", "index.js"));
    symlinkSync(external, join(directory, "dist", "index.js"));
    expect(() => validatePluginPackage(directory)).toThrow("regular files and non-symlink directories");
  });

  it("rejects a plugin package directory that is missing or not a directory", () => {
    expect(() => validatePluginPackage(join(tmpdir(), "relay-plugin-does-not-exist")))
      .toThrow("does not exist");
    const directory = makePluginPackage();
    expect(() => validatePluginPackage(join(directory, "relay-plugin.json")))
      .toThrow("not a directory");
  });
});


describe("validatePluginPackages", () => {
  it("validates explicit package paths and returns a frozen stable-ID-sorted registry", () => {
    const zeta = makePluginPackage({
      ...sampleManifest(),
      id: "org.example.zeta"
    });
    const alpha = makePluginPackage({
      ...sampleManifest(),
      id: "org.example.alpha"
    });

    const result = validatePluginPackages([zeta, alpha]);
    expect(result.map((plugin) => plugin.manifest.id)).toEqual([
      "org.example.alpha",
      "org.example.zeta"
    ]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.every((plugin) => Object.isFrozen(plugin))).toBe(true);
  });

  it("rejects duplicate plugin IDs across explicit package paths", () => {
    const first = makePluginPackage();
    const second = makePluginPackage({
      ...sampleManifest(),
      id: "org.example.maintainer-checks"
    });

    expect(() => validatePluginPackages([first, second]))
      .toThrow("Duplicate plugin ID in supplied package set");
  });

  it("accepts an empty set and enforces set size and path argument limits", () => {
    expect(validatePluginPackages([])).toEqual([]);
    expect(() => validatePluginPackages(
      Array.from({ length: MAX_PLUGIN_PACKAGES_PER_VALIDATION + 1 }, () => "unused")
    )).toThrow("at most " + MAX_PLUGIN_PACKAGES_PER_VALIDATION + " packages");
    expect(() => validatePluginPackages([""])).toThrow("must be a non-empty path");
    expect(() => validatePluginPackages(null as unknown as string[])).toThrow("must be an array");
  });
});
