import { describe, expect, it } from "vitest";
import { isContinuityReport } from "./continuity-report-validation.js";
import type { ContinuityReport } from "./continuity-types.js";

function report(): ContinuityReport {
  return {
    schemaVersion: "1.0",
    target: "/workspace/project",
    manifestPath: ".maintainertrail/continuity.json",
    asOf: null,
    manifestStatus: "present",
    maintainers: [{ id: "release-lead" }],
    areas: [{
      id: "release",
      title: "Release engineering",
      description: "Owns release preparation.",
      primaryMaintainerId: "release-lead",
      backupMaintainerIds: [],
      backupRequired: false,
      status: "active",
      runbookPaths: [],
      lastReviewed: null,
      reviewIntervalDays: null
    }],
    knowledge: [],
    findings: [],
    summary: { total: 0, high: 0, medium: 0, low: 0 }
  };
}

describe("isContinuityReport", () => {
  it("accepts a structurally valid report", () => {
    expect(isContinuityReport(report())).toBe(true);
  });

  it("rejects invalid dates and mismatched summary counts", () => {
    const value = report();
    value.asOf = "2026-02-30";
    expect(isContinuityReport(value)).toBe(false);
    value.asOf = null;
    value.findings.push({
      id: "continuity.owner-missing.release",
      severity: "high",
      title: "Missing owner",
      evidence: "primaryMaintainerId is null.",
      recommendation: "Assign an owner."
    });
    expect(isContinuityReport(value)).toBe(false);
  });

  it("rejects broken cross-references and duplicate references", () => {
    const value = report();
    value.areas[0]!.primaryMaintainerId = "unknown";
    expect(isContinuityReport(value)).toBe(false);
    value.areas[0]!.primaryMaintainerId = "release-lead";
    value.areas[0]!.backupMaintainerIds = ["release-lead", "release-lead"];
    expect(isContinuityReport(value)).toBe(false);
  });

  it("rejects duplicate record identifiers and oversized record collections", () => {
    const value = report();
    value.maintainers.push({ id: "release-lead" });
    expect(isContinuityReport(value)).toBe(false);
    value.maintainers = Array.from({ length: 501 }, (_, index) => ({ id: "maintainer-" + index }));
    expect(isContinuityReport(value)).toBe(false);
  });

  it("rejects unknown fields at report and record levels", () => {
    const root = Object.assign(report(), { unexpected: true });
    expect(isContinuityReport(root)).toBe(false);
    const nested = report();
    Object.assign(nested.areas[0]!, { unexpected: true });
    expect(isContinuityReport(nested)).toBe(false);
  });

  it("accepts an unreadable metadata report only with a consistent finding summary", () => {
    const value = report();
    value.manifestStatus = "unreadable";
    value.findings = [{
      id: "continuity.manifest-unreadable",
      severity: "medium",
      title: "Metadata unavailable",
      evidence: "Access was denied.",
      recommendation: "Restore read access."
    }];
    value.summary = { total: 1, high: 0, medium: 1, low: 0 };
    expect(isContinuityReport(value)).toBe(true);
  });

  it("rejects malformed or credential-bearing profileUrl values and excessive aggregate file references", () => {
    for (const bad of ["https://", "https://user:pass@example.com", "https://not a url"]) {
      const value = report();
      value.maintainers[0]!.profileUrl = bad;
      expect(isContinuityReport(value)).toBe(false);
    }
    const oversized = report();
    oversized.areas[0]!.runbookPaths = Array.from({ length: 300 }, (_, i) => "docs/runbook-" + i + ".md");
    oversized.knowledge = [{
      id: "guide",
      type: "runbook",
      title: "Guide",
      areaIds: ["release"],
      paths: Array.from({ length: 201 }, (_, i) => "docs/guide-" + i + ".md"),
      lastReviewed: null,
      withdrawn: false
    }];
    expect(isContinuityReport(oversized)).toBe(false);
  });
});
