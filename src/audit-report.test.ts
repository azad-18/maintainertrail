import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { auditRepository } from "./audit.js";
import { FINDING_IDS, REPORT_SCHEMA_VERSION } from "./types.js";
import type { AuditReport } from "./types.js";

interface SchemaNode {
  type?: string;
  const?: unknown;
  required?: string[];
  enum?: string[];
  minimum?: number;
  minLength?: number;
  pattern?: string;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
}

describe("RELAY audit report contract", () => {
  it("keeps the JSON Schema artifact aligned with the TypeScript report version", () => {
    const schemaPath = resolve(process.cwd(), "spec", "audit-report.schema.json");
    const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as SchemaNode & { $schema?: string };
    const properties = schema.properties;

    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual(["schemaVersion", "target", "findings", "summary"]);
    expect(properties?.schemaVersion?.const).toBe(REPORT_SCHEMA_VERSION);
    expect(properties?.target?.type).toBe("string");

    const findings = properties?.findings;
    expect(findings?.type).toBe("array");
    expect(findings?.items?.required).toEqual([
      "id",
      "severity",
      "title",
      "evidence",
      "recommendation"
    ]);
    expect(findings?.items?.properties?.severity?.enum).toEqual(["low", "medium", "high"]);
    expect(findings?.items?.properties?.id?.pattern).toBe("^[a-z0-9]+(?:[.-][a-z0-9]+)*$");

    const summary = properties?.summary;
    expect(summary?.required).toEqual(["total", "high", "medium", "low"]);
    for (const key of ["total", "high", "medium", "low"]) {
      expect(summary?.properties?.[key]?.type).toBe("integer");
      expect(summary?.properties?.[key]?.minimum).toBe(0);
    }
  });

  it("registers unique stable finding IDs that conform to the schema pattern", () => {
    const ids = Object.values(FINDING_IDS);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/);
    }
  });

  it("emits reports that satisfy the documented structural and summary invariants", () => {
    const directory = mkdtempSync(join(tmpdir(), "relay-report-contract-"));

    try {
      const report = auditRepository(directory);

      expect(report.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
      expect(isAbsolute(report.target)).toBe(true);
      const registeredIds = Object.values(FINDING_IDS);
      expect(new Set(report.findings.map((finding) => finding.id)).size).toBe(report.findings.length);

      for (const finding of report.findings) {
        expect(registeredIds).toContain(finding.id);
        expect(finding.id).toMatch(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/);
        expect(["low", "medium", "high"]).toContain(finding.severity);
        expect(finding.title.trim().length).toBeGreaterThan(0);
        expect(finding.evidence.trim().length).toBeGreaterThan(0);
        expect(finding.recommendation.trim().length).toBeGreaterThan(0);
      }

      expect(report.summary.total).toBe(report.findings.length);
      expect(report.summary.high).toBe(report.findings.filter((finding) => finding.severity === "high").length);
      expect(report.summary.medium).toBe(report.findings.filter((finding) => finding.severity === "medium").length);
      expect(report.summary.low).toBe(report.findings.filter((finding) => finding.severity === "low").length);
      expect(report.summary.high + report.summary.medium + report.summary.low).toBe(report.summary.total);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("preserves the report contract through JSON serialization", () => {
    const directory = mkdtempSync(join(tmpdir(), "relay-report-json-"));

    try {
      const report = auditRepository(directory);
      const roundTripped = JSON.parse(JSON.stringify(report)) as AuditReport;

      expect(roundTripped).toEqual(report);
      expect(Object.keys(roundTripped).sort()).toEqual([
        "findings",
        "schemaVersion",
        "summary",
        "target"
      ]);
      for (const finding of roundTripped.findings) {
        expect(Object.keys(finding).sort()).toEqual([
          "evidence",
          "id",
          "recommendation",
          "severity",
          "title"
        ]);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
