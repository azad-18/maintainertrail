import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditRepository } from "./audit.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("auditRepository", () => {
  it("reports missing continuity documentation and workflows", () => {
    const directory = makeRepository();
    const report = auditRepository(directory);

    expect(report.findings.map((finding) => finding.id)).toContain("docs.readme");
    expect(report.findings.map((finding) => finding.id)).toContain("docs.contributing");
    expect(report.findings.map((finding) => finding.id)).toContain("github.actions-missing");
    expect(report.summary.total).toBe(report.findings.length);
  });

  it("reports a missing package.json with high severity and evidence", () => {
    const directory = makeRepository();
    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === "node.package-json-missing");

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe("high");
    expect(finding?.evidence).toContain("package.json");
    expect(finding?.recommendation).toContain("Add package.json");
    expect(report.summary.high).toBeGreaterThan(0);
  });

  it("does not report missing test and build scripts when both exist", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), JSON.stringify({
      scripts: { test: "vitest run", build: "tsc" }
    }));

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).not.toContain("node.package-json-missing");
    expect(ids).not.toContain("node.script.test");
    expect(ids).not.toContain("node.script.build");
  });

  it("reports invalid package metadata", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), "{ invalid json");

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).toContain("node.package-json-invalid");
    expect(report.findings.map((finding) => finding.id)).not.toContain("node.package-json-missing");
  });

  it("accepts a detected GitHub Actions workflow directory", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, ".github", "workflows"), { recursive: true });

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).not.toContain("github.actions-missing");
  });

  it("rejects a missing target directory", () => {
    expect(() => auditRepository(join(tmpdir(), "relay-directory-that-does-not-exist")))
      .toThrow("Target directory does not exist");
  });
});
