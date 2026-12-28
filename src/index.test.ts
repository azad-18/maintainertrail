import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  auditRepository,
  buildHandoffReport,
  FINDING_IDS,
  HANDOFF_REPORT_SCHEMA_VERSION,
  HANDOFF_REPORT_SCHEMA_VERSION_V2,
  RELAY_VERSION,
  renderHandoffMarkdown,
  createHandoffPackage,
  verifyHandoffPackage,
  HANDOFF_PACKAGE_SCHEMA_VERSION,
  REPORT_SCHEMA_VERSION,
  parsePluginManifest,
  validatePluginPackage,
  validatePluginPackages,
  MAX_PLUGIN_PACKAGES_PER_VALIDATION,
  PLUGIN_MANIFEST_SCHEMA_VERSION,
  RELAY_PLUGIN_API_VERSION,
  createPluginRepositoryContext,
  normalizePluginFindings,
  PLUGIN_FINDING_LIMITS
} from "./index.js";
import type { AuditReport, FindingId, FindingSeverity, HandoffEcosystem, HandoffReport, HandoffReportV2, PluginRepositoryContext, PluginFileResult, PluginDirectoryResult, PluginFinding, RelayPluginManifest, ValidatedPluginPackage } from "./index.js";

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
    expect(typeof parsePluginManifest).toBe("function");
    expect(typeof validatePluginPackage).toBe("function");
    expect(typeof validatePluginPackages).toBe("function");
    expect(MAX_PLUGIN_PACKAGES_PER_VALIDATION).toBe(64);
    expect(typeof createPluginRepositoryContext).toBe("function");
    expect(typeof normalizePluginFindings).toBe("function");
    expect(PLUGIN_FINDING_LIMITS.maxFindingsPerCheck).toBe(100);
    expect(PLUGIN_MANIFEST_SCHEMA_VERSION).toBe("1.0");
    expect(RELAY_PLUGIN_API_VERSION).toBe("1.0");
    expect(HANDOFF_PACKAGE_SCHEMA_VERSION).toBe("1.0");
    expect(REPORT_SCHEMA_VERSION).toBe("1.0");
    expect(HANDOFF_REPORT_SCHEMA_VERSION).toBe("2.2");
    expect(HANDOFF_REPORT_SCHEMA_VERSION_V2).toBe("2.0");
    expect(RELAY_VERSION).toBe("0.1.0");
    expect(FINDING_IDS.docsReadme).toBe("docs.readme");
    expect(FINDING_IDS.pythonTestsNotDetected).toBe("python.tests-not-detected");
    expect(FINDING_IDS.goRootTestsNotDetected).toBe("go.root-tests-not-detected");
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
    expect(handoff.project.ecosystems).toEqual([]);
    const ecosystem: HandoffEcosystem = { id: "python", markers: ["pyproject.toml"] };
    const legacySchemaVersion: HandoffReportV2["schemaVersion"] = HANDOFF_REPORT_SCHEMA_VERSION_V2;
    expect(ecosystem.id).toBe("python");
    expect(legacySchemaVersion).toBe("2.0");
    expect(handoff.gapSummary.total).toBe(handoff.gaps.length);
    expect(renderHandoffMarkdown(handoff)).toContain("# RELAY maintainer handoff report");
    const plugin: RelayPluginManifest = parsePluginManifest({
      schemaVersion: "1.0", id: "org.example.test", name: "Test plugin", version: "0.1.0",
      apiVersion: "1.0", description: "A typed public API fixture.", entrypoint: "dist/index.js",
      capabilities: ["repository.read"], checks: [{ id: "readme-check", description: "Checks README." }]
    });
    const pluginDirectory = join(directory, "plugin");
    mkdirSync(join(pluginDirectory, "dist"), { recursive: true });
    writeFileSync(join(pluginDirectory, "relay-plugin.json"), JSON.stringify({
      schemaVersion: "1.0",
      id: "org.example.test",
      name: "Test plugin",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "A typed public API fixture.",
      entrypoint: "dist/index.js",
      capabilities: ["repository.read"],
      checks: [{ id: "readme-check", description: "Checks README." }]
    }));
    writeFileSync(join(pluginDirectory, "dist", "index.js"), "throw new Error('must not execute');\\n");
    const validated: ValidatedPluginPackage = validatePluginPackage(pluginDirectory);
    expect(plugin.id).toBe("org.example.test");
    expect(validated.manifest.id).toBe(plugin.id);
    const pluginSet = validatePluginPackages([pluginDirectory]);
    expect(pluginSet.map((item) => item.manifest.id)).toEqual([plugin.id]);
    writeFileSync(join(directory, "README.md"), "# Project read-only fixture\n");
    const context: PluginRepositoryContext = createPluginRepositoryContext(directory);
    const readResult: PluginFileResult = context.readFile("README.md");
    const listingResult: PluginDirectoryResult = context.listDirectory();
    expect(readResult).toMatchObject({
      status: "present",
      path: "README.md",
      content: "# Project read-only fixture\n"
    });
    expect(listingResult.status).toBe("available");
    const normalizedFindings: readonly PluginFinding[] = normalizePluginFindings("org.example.test", "readme-check", [
      {
        id: "readme-gap",
        severity: "medium",
        title: "README needs review",
        evidence: "The README lacks an installation section.",
        recommendation: "Document installation steps.",
        path: "README.md"
      }
    ]);
    expect(normalizedFindings[0]?.id).toBe("plugin.org.example.test.readme-check.readme-gap");
  });

  it("throws a clear error for a missing target directory", () => {
    const missingPath = join(tmpdir(), "relay-core-api-missing-target");

    expect(() => auditRepository(missingPath)).toThrow("Target directory does not exist");
    expect(() => buildHandoffReport(missingPath)).toThrow("Target directory does not exist");
  });
});
