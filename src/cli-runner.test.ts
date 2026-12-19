import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "./cli-runner.js";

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

  it("rejects unknown and duplicate options", () => {
    const directory = makeRepository();
    const unknown = makeOutput();
    const duplicate = makeOutput();

    expect(runCli(["audit", directory, "--jsn"], unknown.output)).toBe(1);
    expect(unknown.errors[0]).toContain("unrecognized");

    expect(runCli(["audit", directory, "--json", "--json"], duplicate.output)).toBe(1);
    expect(duplicate.errors[0]).toContain("unrecognized");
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

  it("returns a nonzero exit code when the target directory is invalid", () => {
    const io = makeOutput();
    const missingDirectory = join(tmpdir(), "relay-cli-directory-that-does-not-exist");

    expect(runCli(["audit", missingDirectory], io.output)).toBe(1);
    expect(io.errors[0]).toContain("Target directory does not exist");
  });
});
