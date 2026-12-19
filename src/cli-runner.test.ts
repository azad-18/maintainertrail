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
    const helpArguments = [["--help"], ["-h"], ["audit", "--help"]];

    for (const args of helpArguments) {
      const io = makeOutput();

      expect(runCli(args, io.output)).toBe(0);
      expect(io.logs[0]).toContain("Usage:");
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

  it("rejects an unsupported command", () => {
    const io = makeOutput();

    expect(runCli(["inspect"], io.output)).toBe(1);
    expect(io.errors[0]).toContain("expected the");
    expect(io.logs[0]).toContain("Usage:");
  });

  it("rejects a missing target directory argument", () => {
    const io = makeOutput();

    expect(runCli(["audit"], io.output)).toBe(1);
    expect(io.errors[0]).toContain("target directory");
  });

  it("rejects unknown, duplicate, and invalid options", () => {
    const directory = makeRepository();
    const unknown = makeOutput();
    const duplicateJson = makeOutput();
    const invalidSeverity = makeOutput();
    const duplicateSeverity = makeOutput();

    expect(runCli(["audit", directory, "--jsn"], unknown.output)).toBe(1);
    expect(unknown.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--json", "--json"], duplicateJson.output)).toBe(1);
    expect(duplicateJson.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--fail-on", "critical"], invalidSeverity.output)).toBe(1);
    expect(invalidSeverity.errors[0]).toContain("expected --json");

    expect(runCli(["audit", directory, "--fail-on", "high", "--fail-on", "low"], duplicateSeverity.output)).toBe(1);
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
    writeFileSync(join(lowDirectory, ".github", "CODEOWNERS"), "* @maintainers\\n");

    const lowOutput = makeOutput();
    const mediumOnlyOutput = makeOutput();

    expect(runCli(["audit", lowDirectory, "--fail-on", "low"], lowOutput.output)).toBe(1);
    expect(runCli(["audit", lowDirectory, "--fail-on", "medium"], mediumOnlyOutput.output)).toBe(0);
  });

  it("returns a nonzero exit code when the target directory is invalid", () => {
    const io = makeOutput();
    const missingDirectory = join(tmpdir(), "relay-cli-directory-that-does-not-exist");

    expect(runCli(["audit", missingDirectory], io.output)).toBe(1);
    expect(io.errors[0]).toContain("Target directory does not exist");
  });
});
