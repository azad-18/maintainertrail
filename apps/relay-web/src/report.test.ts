import { compareReports } from "./comparison";
import { describe, expect, it } from "vitest";
import { parseRelayDocument, readRelayFile } from "./report";

const auditReport = {
  schemaVersion: "1.0",
  target: "/workspace/example",
  findings: [
    {
      id: "docs.readme",
      severity: "high",
      title: "README is missing",
      evidence: "README.md was not found at the repository root.",
      recommendation: "Add a root README.md."
    },
    {
      id: "node.script.test",
      severity: "medium",
      title: "Test script is missing",
      evidence: "package.json does not define a test script.",
      recommendation: "Add a deterministic test command."
    }
  ],
  summary: { total: 2, high: 1, medium: 1, low: 0 }
};

const handoffReport = {
  schemaVersion: "1.0",
  target: "/workspace/example",
  project: { ecosystem: "nodejs", packageJson: "present", scripts: ["build", "test"] },
  operations: { workflowsDirectory: "available", workflows: [".github/workflows/ci.yml"] },
  maintainers: { codeownersPath: ".github/CODEOWNERS", codeownersStatus: "present" },
  continuity: {
    documents: { readme: "present", contributing: "missing", security: "present", changelog: "present" },
    licenseDirectory: "available",
    licensePath: "LICENSE"
  }
};

describe("parseRelayDocument", () => {
  it("accepts a valid audit report and recalculates summary counts", () => {
    const parsed = parseRelayDocument(auditReport);
    expect(parsed.kind).toBe("audit");
    if (parsed.kind !== "audit") throw new Error("Expected audit report");
    expect(parsed.summary).toEqual({ total: 2, high: 1, medium: 1, low: 0 });
  });

  it("accepts identifier values allowed by the published report schema", () => {
    const parsed = parseRelayDocument({
      ...auditReport,
      findings: [{
        ...auditReport.findings[0],
        id: "1.custom"
      }],
      summary: { total: 1, high: 1, medium: 0, low: 0 }
    });
    expect(parsed.kind).toBe("audit");
    if (parsed.kind !== "audit") throw new Error("Expected audit report");
    expect(parsed.findings[0]?.id).toBe("1.custom");
  });

  it("accepts a valid handoff report", () => {
    const parsed = parseRelayDocument(handoffReport);
    expect(parsed.kind).toBe("handoff");
    if (parsed.kind !== "handoff") throw new Error("Expected handoff report");
    expect(parsed.operations.workflows).toEqual([".github/workflows/ci.yml"]);
  });

  it("rejects an unsupported schema version", () => {
    expect(() => parseRelayDocument({ ...auditReport, schemaVersion: "3.0" }))
      .toThrow("Expected version 1.0, 2.0, 2.1, or 2.2");
  });

  it("accepts schema 2.0 handoff gaps and validates their summary", () => {
    const parsed = parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.0",
      gaps: [{
        id: "docs.readme",
        severity: "high",
        title: "README is missing",
        evidence: "README.md was not found.",
        recommendation: "Add a root README.md."
      }],
      gapSummary: { total: 1, high: 1, medium: 0, low: 0 }
    });
    expect(parsed.kind).toBe("handoff");
    if (parsed.kind !== "handoff") throw new Error("Expected handoff report");
    expect(parsed.gaps).toHaveLength(1);
    expect(parsed.gapSummary?.high).toBe(1);
  });

  it("accepts schema 2.1 ecosystem inventories and preserves their evidence markers", () => {
    const parsed = parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.1",
      project: {
        ...handoffReport.project,
        ecosystems: [
          { id: "go", markers: ["go.mod"] },
          { id: "python", markers: ["pyproject.toml", "requirements.txt"] }
        ]
      },
      gaps: [],
      gapSummary: { total: 0, high: 0, medium: 0, low: 0 }
    });
    expect(parsed.kind).toBe("handoff");
    if (parsed.kind !== "handoff") throw new Error("Expected handoff report");
    expect(parsed.schemaVersion).toBe("2.1");
    expect(parsed.project.ecosystems).toEqual([
      { id: "go", markers: ["go.mod"] },
      { id: "python", markers: ["pyproject.toml", "requirements.txt"] }
    ]);
    expect(parsed.gapSummary?.total).toBe(0);
  });

  it("accepts handoff schema 2.2 with a validated embedded continuity report", () => {
    const parsed = parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.2",
      project: { ...handoffReport.project, ecosystems: [] },
      gaps: [],
      gapSummary: { total: 0, high: 0, medium: 0, low: 0 },
      maintainerContinuity: {
        schemaVersion: "1.0",
        target: "/workspace/example",
        manifestPath: ".maintainertrail/continuity.json",
        asOf: null,
        manifestStatus: "missing",
        maintainers: [],
        areas: [],
        knowledge: [],
        findings: [],
        summary: { total: 0, high: 0, medium: 0, low: 0 }
      }
    });
    expect(parsed.kind).toBe("handoff");
    if (parsed.kind !== "handoff") throw new Error("Expected handoff report");
    expect(parsed.schemaVersion).toBe("2.2");
    expect(parsed.maintainerContinuity?.manifestStatus).toBe("missing");
  });

  it("accepts schema 2.2 reports without the optional embedded continuity section", () => {
    const parsed = parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.2",
      project: { ...handoffReport.project, ecosystems: [] },
      gaps: [],
      gapSummary: { total: 0, high: 0, medium: 0, low: 0 }
    });
    expect(parsed.kind).toBe("handoff");
    if (parsed.kind !== "handoff") throw new Error("Expected handoff report");
    expect(parsed.schemaVersion).toBe("2.2");
    expect(parsed.maintainerContinuity).toBeUndefined();
  });

  it("rejects duplicate or unsorted ecosystem IDs and markers", () => {
    const base = {
      ...handoffReport,
      schemaVersion: "2.1",
      gaps: [],
      gapSummary: { total: 0, high: 0, medium: 0, low: 0 }
    };
    expect(() => parseRelayDocument({
      ...base,
      project: { ...handoffReport.project, ecosystems: [
        { id: "python", markers: ["pyproject.toml"] },
        { id: "python", markers: ["requirements.txt"] }
      ] }
    })).toThrow("identifiers must be unique and sorted");
    expect(() => parseRelayDocument({
      ...base,
      project: { ...handoffReport.project, ecosystems: [
        { id: "python", markers: ["requirements.txt", "pyproject.toml"] }
      ] }
    })).toThrow("markers must be unique and sorted");

    expect(() => parseRelayDocument({
      ...base,
      project: { ...handoffReport.project, ecosystems: [
        { id: "python", markers: ["../pyproject.toml"] }
      ] }
    })).toThrow("ecosystem entry 1 is malformed");
  });

  it("rejects duplicate gap IDs in handoff reports", () => {
    const gap = {
      id: "docs.readme",
      severity: "high",
      title: "README is missing",
      evidence: "README.md was not found.",
      recommendation: "Add a root README.md."
    };
    expect(() => parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.0",
      gaps: [gap, gap],
      gapSummary: { total: 2, high: 2, medium: 0, low: 0 }
    })).toThrow("duplicate gap IDs");
  });

  it("rejects inconsistent handoff gap summary counts", () => {
    expect(() => parseRelayDocument({
      ...handoffReport,
      schemaVersion: "2.0",
      gaps: [{
        id: "docs.readme",
        severity: "high",
        title: "README is missing",
        evidence: "README.md was not found.",
        recommendation: "Add a root README.md."
      }],
      gapSummary: { total: 1, high: 0, medium: 1, low: 0 }
    })).toThrow("Handoff gap summary is inconsistent");
  });

  it("rejects duplicate finding IDs in audit reports", () => {
    const duplicateFindings = [auditReport.findings[0], auditReport.findings[0]];
    expect(() => parseRelayDocument({
      ...auditReport,
      findings: duplicateFindings,
      summary: { total: 2, high: 2, medium: 0, low: 0 }
    })).toThrow("duplicate finding IDs");
  });

  it("rejects inconsistent audit summary counts", () => {
    expect(() => parseRelayDocument({
      ...auditReport,
      summary: { total: 2, high: 2, medium: 0, low: 0 }
    })).toThrow("summary is inconsistent");
  });

  it("rejects malformed findings instead of rendering untrusted values", () => {
    expect(() => parseRelayDocument({
      ...auditReport,
      findings: [{ id: "docs.readme", severity: "critical", title: "x", evidence: "x", recommendation: "x" }]
    })).toThrow("finding 1 is malformed");
  });

  it("rejects incomplete handoff sections", () => {
    expect(() => parseRelayDocument({
      ...handoffReport,
      continuity: { ...handoffReport.continuity, documents: { readme: "present" } }
    })).toThrow("missing document status");
  });

  it("rejects unrelated JSON files", () => {
    expect(() => parseRelayDocument({ hello: "world" }))
      .toThrow("Unsupported or invalid RELAY report schema");
  });
});


describe("readRelayFile", () => {
  it("parses a valid JSON file through the same report validator", async () => {
    const file = new File([JSON.stringify(auditReport)], "audit.json", { type: "application/json" });
    const parsed = await readRelayFile(file);
    expect(parsed.kind).toBe("audit");
  });

  it("rejects invalid JSON files", async () => {
    const file = new File(["{not json"], "broken.json", { type: "application/json" });
    await expect(readRelayFile(file)).rejects.toThrow("not valid JSON");
  });

  it("rejects files larger than the browser memory limit", async () => {
    const file = new File(["x".repeat(2 * 1024 * 1024 + 1)], "large.json");
    await expect(readRelayFile(file)).rejects.toThrow("2 MB limit");
  });
});

describe("handoff report comparison", () => {
  const gap = { ...auditReport.findings[0], severity: "high" };
  function report(schemaVersion: string, gaps: typeof gap[]) {
    return parseRelayDocument({
      ...handoffReport, schemaVersion, gaps,
      project: { ...handoffReport.project, ecosystems: [] },
      gapSummary: { total: gaps.length, high: gaps.length, medium: 0, low: 0 }
    });
  }

  it("matches by ID across schemas and retains both versions of a changed field", () => {
    const removed = { ...gap, id: "old" };
    const added = { ...gap, id: "new" };
    const after = { ...gap, evidence: "Updated evidence" };
    expect(compareReports(report("2.0", [gap, removed]), report("2.1", [added, after]))).toEqual({
      added: [added], noLongerReported: [removed],
      changed: [{ before: gap, after, fields: ["evidence"] }]
    });
  });

  it("ignores order and schema-only changes", () => {
    const other = { ...gap, id: "other" };
    expect(compareReports(report("2.1", [gap, other]), report("2.0", [other, gap])))
      .toEqual({ added: [], changed: [], noLongerReported: [] });
  });

  it.each([handoffReport, auditReport])("excludes viewable $schemaVersion reports on either side", raw => {
    const parsed = parseRelayDocument(raw);
    const valid = report("2.1", []);
    expect(() => compareReports(parsed, valid)).toThrow("two handoff reports");
    expect(() => compareReports(valid, parsed)).toThrow("two handoff reports");
  });
  it("accepts and validates a continuity report without confusing it with an audit report", () => {
    const parsed = parseRelayDocument({
      schemaVersion: "1.0", kind: undefined, target: "/workspace/example",
      manifestPath: ".maintainertrail/continuity.json", asOf: null, manifestStatus: "present",
      maintainers: [{ id: "release-lead" }],
      areas: [{ id: "release", title: "Release", description: "Release operations",
        primaryMaintainerId: "release-lead", backupMaintainerIds: [], backupRequired: false,
        status: "active", runbookPaths: ["docs/release.md"], lastReviewed: null, reviewIntervalDays: null }],
      knowledge: [], findings: [], summary: { total: 0, high: 0, medium: 0, low: 0 }
    });
    expect(parsed.kind).toBe("continuity");
    if (parsed.kind !== "continuity") throw new Error("Expected continuity report");
    expect(parsed.areas[0]?.primaryMaintainerId).toBe("release-lead");
  });

  it("rejects continuity reports with inconsistent summary counts", () => {
    expect(() => parseRelayDocument({
      schemaVersion: "1.0", target: "/workspace/example",
      manifestPath: ".maintainertrail/continuity.json", asOf: null, manifestStatus: "missing",
      maintainers: [], areas: [], knowledge: [],
      findings: [{ id: "continuity.owner-missing.x", severity: "high", title: "Missing owner",
        evidence: "Owner is null.", recommendation: "Assign an owner." }],
      summary: { total: 0, high: 0, medium: 0, low: 0 }
    })).toThrow("Continuity summary is inconsistent");
  });

});
