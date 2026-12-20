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
  REPORT_SCHEMA_VERSION,
  runPlugins,
  RELAY_PLUGIN_API_VERSION,
  RELAY_PLUGIN_MANIFEST_SCHEMA_VERSION,
  RelayPluginManifestSchema
} from "./index.js";
import type { AuditReport, FindingId, FindingSeverity, HandoffReport, RelayPlugin } from "./index.js";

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
    expect(typeof runPlugins).toBe("function");
    expect(RELAY_PLUGIN_API_VERSION).toBe("1.0");
    expect(RELAY_PLUGIN_MANIFEST_SCHEMA_VERSION).toBe("1.0");
    expect(RelayPluginManifestSchema.safeParse({}).success).toBe(false);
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

  it("runs an explicitly supplied plugin through the public package API", () => {
    const directory = makeRepository();
    const plugin: RelayPlugin = {
      manifest: {
        schemaVersion: "1.0",
        id: "org.example.public-api",
        name: "Public API test",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "Checks the exported plugin API.",
        entrypoint: "dist/index.js",
        capabilities: ["repository.read", "report.findings"],
        checks: [{ id: "api-check", description: "Returns one deterministic finding." }]
      },
      checks: [{
        id: "api-check",
        run: () => [{
          id: "example",
          severity: "low",
          title: "Plugin API is callable",
          evidence: "runPlugins executed the explicitly supplied check.",
          recommendation: "Keep plugin checks deterministic."
        }]
      }]
    };

    const pluginReport = runPlugins(directory, [plugin]);
    expect(pluginReport.plugins).toEqual(["org.example.public-api"]);
    expect(pluginReport.findings[0]?.id).toBe("plugin.org.example.public-api.api-check.example");
    expect(pluginReport.errors).toEqual([]);
  });

  it("throws a clear error for a missing target directory", () => {
    const missingPath = join(tmpdir(), "relay-core-api-missing-target");

    expect(() => auditRepository(missingPath)).toThrow("Target directory does not exist");
    expect(() => buildHandoffReport(missingPath)).toThrow("Target directory does not exist");
  });
});
