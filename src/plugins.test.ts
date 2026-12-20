import {
  mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPlugins } from "./plugins.js";
import type { RelayPlugin, RelayPluginCheck } from "./plugin-types.js";

const temporaryDirectories: string[] = [];

function makeTarget(): string {
  const target = mkdtempSync(join(tmpdir(), "relay-plugin-test-"));
  temporaryDirectories.push(target);
  mkdirSync(join(target, "docs"));
  writeFileSync(join(target, "README.md"), "# Example\n");
  writeFileSync(join(target, "docs", "guide.md"), "Guide\n");
  return target;
}

function makePlugin(id: string, checks: RelayPluginCheck[], extra: Record<string, unknown> = {}): RelayPlugin {
  return {
    manifest: {
      schemaVersion: "1.0",
      id,
      name: "Test plugin",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "A deterministic test plugin.",
      entrypoint: "dist/index.js",
      capabilities: ["repository.read", "report.findings"],
      checks: checks.map((check) => ({ id: check.id, description: "Test check " + check.id })),
      ...extra
    },
    checks
  } as RelayPlugin;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("runPlugins", () => {
  it("runs explicitly supplied plugins and orders plugins, checks, and findings deterministically", () => {
    const target = makeTarget();
    const zeta = makePlugin("org.zeta", [{
      id: "z-check",
      run: (context) => {
        const file = context.readFile("README.md");
        expect(file.status).toBe("present");
        return [{
          id: "readme-note",
          severity: "low",
          title: "README is readable",
          evidence: "The README file was read through the host context.",
          recommendation: "Keep the maintainer entrypoint current.",
          path: "README.md"
        }];
      }
    }]);
    const alpha = makePlugin("org.alpha", [{
      id: "a-check",
      run: () => [{
        id: "runbook-gap",
        severity: "medium",
        title: "Runbook is missing",
        evidence: "The plugin did not find a runbook.",
        recommendation: "Add an operational runbook."
      }]
    }]);

    const report = runPlugins(target, [zeta, alpha]);

    expect(report.schemaVersion).toBe("1.0");
    expect(report.plugins).toEqual(["org.alpha", "org.zeta"]);
    expect(report.findings.map((finding) => finding.id)).toEqual([
      "plugin.org.alpha.a-check.runbook-gap",
      "plugin.org.zeta.z-check.readme-note"
    ]);
    expect(report.errors).toEqual([]);
  });

  it("provides sorted directory entries and rejects traversal and symlink reads", () => {
    const target = makeTarget();
    const outsideDirectory = mkdtempSync(join(tmpdir(), "relay-plugin-outside-"));
    temporaryDirectories.push(outsideDirectory);
    const outside = join(outsideDirectory, "outside-secret.txt");
    writeFileSync(outside, "do not read");
    symlinkSync(outside, join(target, "secret-link.txt"));
    symlinkSync(join(target, "docs"), join(target, "docs-link"));

    let observed: unknown;
    const plugin = makePlugin("org.paths", [{
      id: "path-check",
      run: (context) => {
        const entries = context.listDirectory();
        const traversal = context.readFile("../outside-secret.txt");
        const symlink = context.readFile("secret-link.txt");
        const linkedDirectory = context.listDirectory("docs-link");
        observed = { entries, traversal, symlink, linkedDirectory };
        return [];
      }
    }]);

    const report = runPlugins(target, [plugin]);
    expect(report.errors).toEqual([]);
    const result = observed as {
      entries: { status: string; entries: Array<{ name: string; type: string }> };
      traversal: { status: string };
      symlink: { status: string };
      linkedDirectory: { status: string };
    };
    expect(result.entries.status).toBe("present");
    expect(result.entries.entries.map((entry) => entry.name)).toEqual([
      "README.md", "docs", "docs-link", "secret-link.txt"
    ]);
    expect(result.entries.entries.find((entry) => entry.name === "secret-link.txt")?.type).toBe("symlink");
    expect(result.traversal.status).toBe("invalid-path");
    expect(result.symlink.status).toBe("symlink");
    expect(result.linkedDirectory.status).toBe("symlink");
  });

  it("returns explicit missing, non-directory, and oversized file states", () => {
    const target = makeTarget();
    writeFileSync(join(target, "large.txt"), "x".repeat(1024 * 1024 + 1));
    let observed: unknown;
    const plugin = makePlugin("org.states", [{
      id: "state-check",
      run: (context) => {
        observed = {
          missing: context.readFile("missing.txt"),
          notDirectory: context.listDirectory("README.md"),
          tooLarge: context.readFile("large.txt")
        };
        return [];
      }
    }]);
    runPlugins(target, [plugin]);
    const result = observed as {
      missing: { status: string };
      notDirectory: { status: string };
      tooLarge: { status: string };
    };
    expect(result.missing.status).toBe("missing");
    expect(result.notDirectory.status).toBe("not-directory");
    expect(result.tooLarge.status).toBe("too-large");
  });

  it("isolates thrown plugin checks and omits raw exception details", () => {
    const target = makeTarget();
    const plugin = makePlugin("org.failures", [
      {
        id: "throws",
        run: () => { throw new Error("private token should never appear"); }
      },
      {
        id: "works",
        run: () => [{
          id: "safe-result",
          severity: "low",
          title: "Safe result",
          evidence: "The second check still ran.",
          recommendation: "Keep the check deterministic."
        }]
      }
    ]);

    const report = runPlugins(target, [plugin]);

    expect(report.findings).toHaveLength(1);
    expect(report.errors).toEqual([{
      pluginId: "org.failures",
      checkId: "throws",
      code: "execution-failed",
      message: "Plugin check failed; raw exception details were omitted."
    }]);
    expect(JSON.stringify(report)).not.toContain("private token");
  });

  it("rejects malformed output and does not keep partial findings from that check", () => {
    const target = makeTarget();
    const plugin = makePlugin("org.invalid", [{
      id: "invalid-output",
      run: () => [
        { id: "first", severity: "low", title: "Valid", evidence: "Valid evidence.", recommendation: "Valid recommendation." },
        { id: "second", severity: "high", title: "Unsafe path", evidence: "Path escapes the repository.", recommendation: "Use a relative repository path.", path: "../outside.txt" }
      ]
    }]);

    const report = runPlugins(target, [plugin]);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.code).toBe("invalid-output");
  });

  it("rejects duplicate plugin IDs and manifest/check mismatches", () => {
    const target = makeTarget();
    const check: RelayPluginCheck = { id: "one-check", run: () => [] };
    const plugin = makePlugin("org.duplicate", [check]);

    expect(() => runPlugins(target, [plugin, plugin])).toThrow("Plugin IDs must be unique");
    expect(() => runPlugins(target, [makePlugin("org.bad", [check], { apiVersion: "9.0" })]))
      .toThrow("Invalid RELAY plugin manifest");
    expect(() => runPlugins(target, [makePlugin("org.bad", [check], {
      checks: [{ id: "different-check", description: "Not implemented" }]
    })])).toThrow("match unique manifest check IDs");
  });

  it("rejects incompatible RELAY version bounds and unsafe entrypoints", () => {
    const target = makeTarget();
    const check: RelayPluginCheck = { id: "version-check", run: () => [] };

    expect(() => runPlugins(target, [makePlugin("org.future", [check], { minRelayVersion: "99.0.0" })]))
      .toThrow("requires a newer RELAY version");
    expect(() => runPlugins(target, [makePlugin("org.traversal", [check], { entrypoint: "../outside.js" })]))
      .toThrow("Invalid RELAY plugin manifest");
  });

  it("rejects duplicate local finding IDs within a check", () => {
    const target = makeTarget();
    const finding = {
      id: "duplicate",
      severity: "low" as const,
      title: "Duplicate",
      evidence: "Duplicate evidence.",
      recommendation: "Use unique IDs."
    };
    const plugin = makePlugin("org.duplicates", [{
      id: "duplicate-check",
      run: () => [finding, finding]
    }]);

    const report = runPlugins(target, [plugin]);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.code).toBe("invalid-output");
  });
});
