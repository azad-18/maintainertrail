import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "./cli-runner.js";
import { RELAY_VERSION } from "./version.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-cli-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function makeOutput() {
  const logs: string[] = [];
  const errors: string[] = [];

  return {
    logs,
    errors,
    output: {
      log: (message: string) => {
        logs.push(message);
      },
      error: (message: string) => {
        errors.push(message);
      }
    }
  };
}

function addWorkflow(directory: string): void {
  const workflowsPath = join(directory, ".github", "workflows");
  mkdirSync(workflowsPath, { recursive: true });
  writeFileSync(join(workflowsPath, "ci.yml"), "name: CI\n");
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("runCli", () => {
  it("prints usage for supported help arguments", () => {
    const helpArguments = [["--help"], ["-h"], ["audit", "--help"], ["handoff", "--help"], ["plugin", "--help"]];

    for (const args of helpArguments) {
      const io = makeOutput();

      expect(runCli(args, io.output)).toBe(0);
      expect(io.logs[0]).toContain("Usage:");
      expect(io.logs.join("\n")).toContain("relay handoff <directory>");
      expect(io.logs.join("\n")).toContain("relay plugin validate <plugin-package-directory>");
      expect(io.errors).toHaveLength(0);
    }
  });

  it("prints the RELAY version for --version and -V", () => {
    for (const args of [["--version"], ["-V"]]) {
      const io = makeOutput();

      expect(runCli(args, io.output)).toBe(0);
      expect(io.logs).toEqual([RELAY_VERSION]);
      expect(io.errors).toHaveLength(0);
    }
  });

  it("keeps the CLI version aligned with package.json", () => {
    const packageMetadata = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8")
    ) as { version: string };

    expect(RELAY_VERSION).toBe(packageMetadata.version);
  });


  it("validates an explicit plugin package without executing its entrypoint", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, "dist"));
    const manifest = {
      schemaVersion: "1.0",
      id: "org.example.static-plugin",
      name: "Static validation fixture",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "A fixture that must be validated without code execution.",
      entrypoint: "dist/index.js",
      capabilities: ["repository.read", "report.findings"],
      checks: [{ id: "readme-check", description: "Checks README presence." }]
    };
    writeFileSync(join(directory, "relay-plugin.json"), JSON.stringify(manifest));
    writeFileSync(join(directory, "dist", "index.js"), "throw new Error('must not execute');\n");
    const io = makeOutput();

    expect(runCli(["plugin", "validate", directory], io.output)).toBe(0);
    expect(io.logs.join("\n")).toContain("Plugin packages valid: 1");
    expect(io.logs.join("\n")).toContain("Plugin code was not loaded or executed.");
    expect(io.errors).toHaveLength(0);
  });


  it("validates multiple explicit plugin packages in deterministic order", () => {
    const parent = makeRepository();
    const alpha = join(parent, "alpha");
    const zeta = join(parent, "zeta");
    const makePackage = (directory: string, id: string): void => {
      mkdirSync(join(directory, "dist"), { recursive: true });
      writeFileSync(join(directory, "relay-plugin.json"), JSON.stringify({
        schemaVersion: "1.0",
        id,
        name: id,
        version: "0.1.0",
        apiVersion: "1.0",
        description: "A static plugin package fixture.",
        entrypoint: "dist/index.js",
        capabilities: ["repository.read"],
        checks: [{ id: "readme-check", description: "Checks README presence." }]
      }));
      writeFileSync(join(directory, "dist", "index.js"), "throw new Error('must not execute');\n");
    };
    makePackage(alpha, "org.example.alpha");
    makePackage(zeta, "org.example.zeta");
    const io = makeOutput();

    expect(runCli(["plugin", "validate", zeta, alpha], io.output)).toBe(0);
    expect(io.logs[0]).toContain("Plugin packages valid: 2");
    const rendered = io.logs.join("\n");
    expect(rendered.indexOf("Plugin: org.example.alpha@0.1.0"))
      .toBeLessThan(rendered.indexOf("Plugin: org.example.zeta@0.1.0"));
    expect(rendered).toContain("Plugin code was not loaded or executed.");
    expect(io.errors).toHaveLength(0);
  });

  it("rejects duplicate plugin IDs across explicit CLI package paths", () => {
    const parent = makeRepository();
    const first = join(parent, "first");
    const second = join(parent, "second");
    const writePackage = (directory: string): void => {
      mkdirSync(join(directory, "dist"), { recursive: true });
      writeFileSync(join(directory, "relay-plugin.json"), JSON.stringify({
        schemaVersion: "1.0",
        id: "org.example.duplicate",
        name: "Duplicate fixture",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "A duplicate plugin identifier fixture.",
        entrypoint: "dist/index.js",
        capabilities: ["repository.read"],
        checks: [{ id: "readme-check", description: "Checks README presence." }]
      }));
      writeFileSync(join(directory, "dist", "index.js"), "throw new Error('must not execute');\n");
    };
    writePackage(first);
    writePackage(second);
    const io = makeOutput();

    expect(runCli(["plugin", "validate", first, second], io.output)).toBe(2);
    expect(io.errors[0]).toContain("Duplicate plugin ID in supplied package set");
  });

  it("supports plugin package paths beginning with double dashes after --", () => {
    const parent = makeRepository();
    const directory = join(parent, "--plugin-package");
    mkdirSync(join(directory, "dist"), { recursive: true });
    writeFileSync(join(directory, "relay-plugin.json"), JSON.stringify({
      schemaVersion: "1.0",
      id: "org.example.literal-path",
      name: "Literal path fixture",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "A package path beginning with two dashes.",
      entrypoint: "dist/index.js",
      capabilities: ["repository.read"],
      checks: [{ id: "readme-check", description: "Checks README presence." }]
    }));
    writeFileSync(join(directory, "dist", "index.js"), "throw new Error('must not execute');\n");
    const previousDirectory = process.cwd();
    const io = makeOutput();

    try {
      process.chdir(parent);
      expect(runCli(["plugin", "validate", "--", "--plugin-package"], io.output)).toBe(0);
      expect(io.logs[0]).toContain("Plugin packages valid: 1");
      expect(io.errors).toHaveLength(0);
    } finally {
      process.chdir(previousDirectory);
    }
  });

  it("rejects unsupported plugin commands, missing paths, and extra arguments", () => {
    const unknown = makeOutput();
    const missing = makeOutput();
    const extra = makeOutput();

    expect(runCli(["plugin", "run", makeRepository()], unknown.output)).toBe(2);
    expect(unknown.errors[0]).toContain('expected "plugin validate"');

    expect(runCli(["plugin", "validate"], missing.output)).toBe(2);
    expect(missing.errors[0]).toContain("plugin package directory");

    expect(runCli(["plugin", "validate", makeRepository(), "--execute"], extra.output)).toBe(2);
    expect(extra.errors[0]).toContain("one or more plugin package directory paths");
  });

  it("rejects an unsupported command", () => {
    const io = makeOutput();

    expect(runCli(["inspect"], io.output)).toBe(2);
    expect(io.errors[0]).toContain("expected the");
    expect(io.logs[0]).toContain("Usage:");
  });

  it("rejects a missing target directory argument", () => {
    const io = makeOutput();

    expect(runCli(["audit"], io.output)).toBe(2);
    expect(io.errors[0]).toContain("target directory");
  });

  it("rejects unknown, duplicate, and invalid audit options", () => {
    const directory = makeRepository();
    const unknown = makeOutput();
    const duplicateJson = makeOutput();
    const invalidSeverity = makeOutput();
    const duplicateSeverity = makeOutput();

    expect(runCli(["audit", directory, "--jsn"], unknown.output)).toBe(2);
    expect(unknown.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--json", "--json"], duplicateJson.output)).toBe(2);
    expect(duplicateJson.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--fail-on", "critical"], invalidSeverity.output)).toBe(2);
    expect(invalidSeverity.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--fail-on", "high", "--fail-on", "low"], duplicateSeverity.output)).toBe(2);
    expect(duplicateSeverity.errors[0]).toContain("expected --json");
  });

  it("prints a valid JSON audit report when --json is supplied", () => {
    const directory = makeRepository();
    const io = makeOutput();

    expect(runCli(["audit", directory, "--json"], io.output)).toBe(0);
    const report = JSON.parse(io.logs[0] ?? "{}") as {
      schemaVersion: string;
      findings: unknown[];
      summary: { total: number; high: number; medium: number; low: number };
    };

    expect(report.schemaVersion).toBe("1.0");
    expect(Array.isArray(report.findings)).toBe(true);
    expect(report.summary.total).toBe(report.findings.length);
    expect(io.errors).toHaveLength(0);
  });

  it("prints a human-readable summary by default", () => {
    const directory = makeRepository();
    const io = makeOutput();

    expect(runCli(["audit", directory], io.output)).toBe(0);
    expect(io.logs.join("\n")).toContain("RELAY audit:");
    expect(io.logs.join("\n")).toContain("Findings:");
  });

  it("renders a Markdown handoff report by default", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "README.md"), "# Example\n");
    const io = makeOutput();

    expect(runCli(["handoff", directory], io.output)).toBe(0);
    expect(io.logs).toHaveLength(1);
    expect(io.logs[0]).toContain("# RELAY maintainer handoff report");
    expect(io.logs[0]).toContain("README: present");
    expect(io.errors).toHaveLength(0);
  });

  it("prints the versioned handoff report as JSON when --json is supplied", () => {
    const directory = makeRepository();
    const io = makeOutput();

    expect(runCli(["handoff", directory, "--json"], io.output)).toBe(0);
    const report = JSON.parse(io.logs[0] ?? "{}") as {
      schemaVersion: string;
      target: string;
      operations: { workflows: string[] };
    };

    expect(report.schemaVersion).toBe("2.2");
    expect(report.target).toBe(directory);
    expect(Array.isArray(report.operations.workflows)).toBe(true);
    expect(io.errors).toHaveLength(0);
  });

  it("rejects missing handoff targets, duplicate JSON flags, and unsupported flags", () => {
    const directory = makeRepository();
    const missing = makeOutput();
    const duplicate = makeOutput();
    const unsupported = makeOutput();
    const failOn = makeOutput();

    expect(runCli(["handoff"], missing.output)).toBe(2);
    expect(missing.errors[0]).toContain("target directory");

    expect(runCli(["handoff", directory, "--json", "--json"], duplicate.output)).toBe(2);
    expect(duplicate.errors[0]).toContain("either --json or one --output");

    expect(runCli(["handoff", directory, "--yaml"], unsupported.output)).toBe(2);
    expect(unsupported.errors[0]).toContain("either --json or one --output");

    expect(runCli(["handoff", directory, "--fail-on", "high"], failOn.output)).toBe(2);
    expect(failOn.errors[0]).toContain("either --json or one --output");
  });


  it("creates a handoff package with --output", () => {
    const parent = makeRepository();
    const target = join(parent, "target");
    const outputDirectory = join(parent, "handoff-package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Example\n");
    const io = makeOutput();

    expect(runCli(["handoff", target, "--output", outputDirectory], io.output)).toBe(0);
    expect(io.logs.join("\n")).toContain("Handoff package created:");
    expect(readFileSync(join(outputDirectory, "handoff.md"), "utf8")).toContain("README: present");
    expect(JSON.parse(readFileSync(join(outputDirectory, "handoff.json"), "utf8")).schemaVersion).toBe("2.2");
    expect(JSON.parse(readFileSync(join(outputDirectory, "manifest.json"), "utf8")).files).toHaveLength(2);
    expect(io.errors).toHaveLength(0);
  });

  it("rejects invalid output option combinations and paths", () => {
    const parent = makeRepository();
    const target = join(parent, "target");
    mkdirSync(target);
    const missingValue = makeOutput();
    const duplicate = makeOutput();
    const mixed = makeOutput();
    const inside = makeOutput();

    expect(runCli(["handoff", target, "--output"], missingValue.output)).toBe(2);
    expect(missingValue.errors[0]).toContain("--output requires");

    expect(runCli(["handoff", target, "--output", join(parent, "one"), "--output", join(parent, "two")], duplicate.output)).toBe(2);
    expect(duplicate.errors[0]).toContain("either --json or one --output");

    expect(runCli(["handoff", target, "--json", "--output", join(parent, "mixed")], mixed.output)).toBe(2);
    expect(mixed.errors[0]).toContain("either --json or one --output");

    expect(runCli(["handoff", target, "--output", join(target, "inside")], inside.output)).toBe(2);
    expect(inside.errors[0]).toContain("outside the target repository");
  });


  it("verifies a generated handoff package from the CLI", () => {
    const parent = makeRepository();
    const target = join(parent, "target");
    const outputDirectory = join(parent, "package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Example\n");
    const created = makeOutput();
    const verified = makeOutput();

    expect(runCli(["handoff", target, "--output", outputDirectory], created.output)).toBe(0);
    expect(runCli(["handoff", "verify", outputDirectory], verified.output)).toBe(0);
    expect(verified.logs.join("\n")).toContain("Handoff package verified:");
    expect(verified.errors).toHaveLength(0);
  });

  it("rejects missing package paths and extra verification arguments", () => {
    const missing = makeOutput();
    const extra = makeOutput();

    expect(runCli(["handoff", "verify"], missing.output)).toBe(2);
    expect(missing.errors[0]).toContain("package directory");

    expect(runCli(["handoff", "verify", makeRepository(), "--json"], extra.output)).toBe(2);
    expect(extra.errors[0]).toContain("only a package directory");
  });

  it("returns a nonzero exit code when a handoff target directory is invalid", () => {
    const io = makeOutput();
    const missingDirectory = join(tmpdir(), "relay-cli-handoff-directory-that-does-not-exist");

    expect(runCli(["handoff", missingDirectory], io.output)).toBe(2);
    expect(io.errors[0]).toContain("Target directory does not exist");
  });

  it("applies high, medium, and low failure thresholds", () => {
    const highDirectory = makeRepository();
    const defaultOutput = makeOutput();
    const highOutput = makeOutput();

    expect(runCli(["audit", highDirectory], defaultOutput.output)).toBe(0);
    expect(runCli(["audit", highDirectory, "--fail-on", "high"], highOutput.output)).toBe(1);

    const mediumDirectory = makeRepository();
    writeFileSync(join(mediumDirectory, "README.md"), "# Project\n");
    writeFileSync(join(mediumDirectory, "CHANGELOG.md"), "# Changelog\n");
    writeFileSync(join(mediumDirectory, "LICENSE"), "License terms\n");
    addWorkflow(mediumDirectory);

    const mediumOutput = makeOutput();
    const mediumJsonOutput = makeOutput();
    const highOnlyOutput = makeOutput();

    expect(runCli(["audit", mediumDirectory, "--fail-on", "medium"], mediumOutput.output)).toBe(1);
    expect(runCli(["audit", mediumDirectory, "--json", "--fail-on", "medium"], mediumJsonOutput.output)).toBe(1);
    const mediumReport = JSON.parse(mediumJsonOutput.logs[0] ?? "{}") as { findings: unknown[] };
    expect(mediumReport.findings.length).toBeGreaterThan(0);
    expect(runCli(["audit", mediumDirectory, "--fail-on", "high"], highOnlyOutput.output)).toBe(0);

    const lowDirectory = makeRepository();
    writeFileSync(join(lowDirectory, "README.md"), "# Project\n");
    writeFileSync(join(lowDirectory, "CONTRIBUTING.md"), "# Contributing\n");
    writeFileSync(join(lowDirectory, "SECURITY.md"), "# Security\n");
    writeFileSync(join(lowDirectory, "LICENSE"), "License terms\n");
    writeFileSync(join(lowDirectory, "package.json"), JSON.stringify({
      scripts: { test: "vitest run", build: "tsc" }
    }));
    addWorkflow(lowDirectory);
    writeFileSync(join(lowDirectory, ".github", "CODEOWNERS"), "* @maintainers\n");

    const lowOutput = makeOutput();
    const mediumOnlyOutput = makeOutput();

    expect(runCli(["audit", lowDirectory, "--fail-on", "low"], lowOutput.output)).toBe(1);
    expect(runCli(["audit", lowDirectory, "--fail-on", "medium"], mediumOnlyOutput.output)).toBe(0);
  });

  it("returns a nonzero exit code when the target directory is invalid", () => {
    const io = makeOutput();
    const missingDirectory = join(tmpdir(), "relay-cli-directory-that-does-not-exist");

    expect(runCli(["audit", missingDirectory], io.output)).toBe(2);
    expect(io.errors[0]).toContain("Target directory does not exist");
  });
  it("recognizes help flags after a target directory", () => {
    const directory = makeRepository();
    for (const args of [["audit", directory, "--help"], ["handoff", directory, "--help"]]) {
      const io = makeOutput();
      expect(runCli(args, io.output)).toBe(0);
      expect(io.logs[0]).toContain("Usage:");
      expect(io.errors).toHaveLength(0);
    }
  });

  it("rejects single-dash options instead of treating them as directories", () => {
    const audit = makeOutput();
    expect(runCli(["audit", "-V"], audit.output)).toBe(2);
    expect(audit.errors[0]).toContain("expected --json");

    const handoff = makeOutput();
    expect(runCli(["handoff", makeRepository(), "--output", "-h"], handoff.output)).toBe(2);
    expect(handoff.errors[0]).toContain("--output requires");
  });

  it("supports the POSIX end-of-options delimiter for directory names beginning with a dash", () => {
    const parent = makeRepository();
    const target = join(parent, "-repository");
    mkdirSync(target);
    const previousDirectory = process.cwd();
    const io = makeOutput();

    try {
      process.chdir(parent);
      expect(runCli(["audit", "--", "-repository"], io.output)).toBe(0);
      expect(io.errors).toHaveLength(0);
      expect(io.logs.join("\\n")).toContain("RELAY audit:");
    } finally {
      process.chdir(previousDirectory);
    }
  });


  it("runs continuity analysis and requires an explicit date for stale-record checks", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, ".maintainertrail"));
    mkdirSync(join(directory, "docs"));
    writeFileSync(join(directory, "docs", "runbook.md"), "# Runbook\\n");
    writeFileSync(join(directory, ".maintainertrail", "continuity.json"), JSON.stringify({
      schemaVersion: "1.0",
      maintainers: [{ id: "primary" }],
      areas: [{
        id: "release", title: "Release", description: "Release ownership",
        primaryMaintainerId: null, backupMaintainerIds: [], backupRequired: true,
        status: "active", runbookPaths: ["docs/runbook.md"],
        lastReviewed: "2025-01-01", reviewIntervalDays: 30
      }],
      knowledge: []
    }));
    const io = makeOutput();
    expect(runCli(["continuity", directory, "--json"], io.output)).toBe(0);
    const report = JSON.parse(io.logs[0] ?? "{}") as { findings: Array<{ id: string }> };
    expect(report.findings.map(item => item.id)).toEqual([
      "continuity.backup-missing.release",
      "continuity.owner-missing.release"
    ]);
    expect(runCli(["continuity", directory, "--as-of", "2026-12-24", "--json"], io.output)).toBe(0);
    const dated = JSON.parse(io.logs[1] ?? "{}") as { findings: Array<{ id: string }> };
    expect(dated.findings.map(item => item.id)).toContain("continuity.review-overdue.release");
    const textIo = makeOutput();
    expect(runCli(["continuity", directory], textIo.output)).toBe(0);
    expect(textIo.logs.some(line => line.startsWith("\n[HIGH]"))).toBe(true);
    expect(textIo.logs.some(line => line.includes("\\n["))).toBe(false);
    expect(io.errors).toEqual([]);
  });

  it("rejects --help when passed as the value of continuity --as-of", () => {
    const directory = makeRepository();
    const io = makeOutput();
    expect(runCli(["continuity", directory, "--as-of", "--help"], io.output)).toBe(2);
    expect(io.errors[0]).toMatch(/real YYYY-MM-DD/);
  });

  it("includes continuity usage when given an unknown command", () => {
    const io = makeOutput();
    expect(runCli(["unknown-command"], io.output)).toBe(2);
    expect(io.logs.some(line => line.includes("relay continuity"))).toBe(true);
  });

});

