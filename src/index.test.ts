import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  auditRepository,
  buildHandoffReport,
  FINDING_IDS,
  HANDOFF_REPORT_SCHEMA_VERSION,
  RELAY_VERSION,
  renderHandoffMarkdown,
  createHandoffPackage,
  verifyHandoffPackage,
  HANDOFF_PACKAGE_SCHEMA_VERSION,
  REPORT_SCHEMA_VERSION
} from "./index.js";
import type { AuditReport, FindingId, FindingSeverity, HandoffReport } from "./index.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-core-api-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("public RELAY core API", () => {
  it("exports audit and handoff functions with version metadata", () => {
    expect(typeof auditRepository).toBe("function");
    expect(typeof buildHandoffReport).toBe("function");
    expect(typeof renderHandoffMarkdown).toBe("function");
    expect(typeof createHandoffPackage).toBe("function");
    expect(typeof verifyHandoffPackage).toBe("function");
    expect(HANDOFF_PACKAGE_SCHEMA_VERSION).toBe("1.0");
    expect(REPORT_SCHEMA_VERSION).toBe("1.0");
    expect(HANDOFF_REPORT_SCHEMA_VERSION).toBe("2.0");
    expect(RELAY_VERSION).toBe("0.1.0");
    expect(FINDING_IDS.docsReadme).toBe("docs.readme");
  });

  it("returns typed audit and handoff reports without invoking the CLI entrypoint", () => {
    const directory = makeRepository();
    const report: AuditReport = auditRepository(directory);
    const handoff: HandoffReport = buildHandoffReport(directory);
    const knownFindingId: FindingId = FINDING_IDS.docsReadme;
    const severity: FindingSeverity = "high";

    expect(report.target).toBe(directory);
    expect(report.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(report.findings.some((finding) => finding.id === knownFindingId)).toBe(true);
    expect(report.findings.some((finding) => finding.severity === severity)).toBe(true);
    expect(report.summary.total).toBe(report.findings.length);
    expect(handoff.target).toBe(directory);
    expect(handoff.schemaVersion).toBe(HANDOFF_REPORT_SCHEMA_VERSION);
    expect(handoff.gapSummary.total).toBe(handoff.gaps.length);
    expect(renderHandoffMarkdown(handoff)).toContain("# RELAY maintainer handoff report");
  });

  it("throws a clear error for a missing target directory", () => {
    const missingPath = join(tmpdir(), "relay-core-api-missing-target");

    expect(() => auditRepository(missingPath)).toThrow("Target directory does not exist");
    expect(() => buildHandoffReport(missingPath)).toThrow("Target directory does not exist");
  });
});
