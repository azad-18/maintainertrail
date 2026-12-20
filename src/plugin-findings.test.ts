import { describe, expect, it } from "vitest";
import {
  normalizePluginFindings,
  PLUGIN_FINDING_LIMITS
} from "./plugin-findings.js";

function finding(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    severity: "medium",
    title: "A maintainer workflow needs review",
    evidence: "The repository does not document the handoff procedure.",
    recommendation: "Document the maintainer handoff procedure.",
    ...overrides
  };
}

describe("normalizePluginFindings", () => {
  it("adds a host-owned namespace and returns stable sorted findings", () => {
    const result = normalizePluginFindings("org.example.workflow", "handoff-docs", [
      finding("workflow-runbook", { severity: "high", path: "docs/runbook.md" }),
      finding("owner-rotation", { severity: "low" })
    ]);

    expect(result.map((item) => item.id)).toEqual([
      "plugin.org.example.workflow.handoff-docs.owner-rotation",
      "plugin.org.example.workflow.handoff-docs.workflow-runbook"
    ]);
    expect(result[1]).toMatchObject({
      pluginId: "org.example.workflow",
      checkId: "handoff-docs",
      severity: "high",
      path: "docs/runbook.md"
    });
  });

  it("produces identical output regardless of plugin result order and does not mutate input", () => {
    const first = finding("z-check");
    const second = finding("a-check");
    const input = [first, second];
    const copy = JSON.stringify(input);

    const left = normalizePluginFindings("org.example.plugin", "docs", input);
    const right = normalizePluginFindings("org.example.plugin", "docs", [...input].reverse());

    expect(left).toEqual(right);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it("accepts an empty findings array", () => {
    expect(normalizePluginFindings("org.example.plugin", "docs", [])).toEqual([]);
  });

  it("rejects invalid plugin and check identifiers", () => {
    expect(() => normalizePluginFindings("UPPER", "docs", [])).toThrow("pluginId");
    expect(() => normalizePluginFindings("org.example.plugin", "Bad_ID", [])).toThrow("checkId");
  });

  it("rejects non-array output and excessive findings", () => {
    expect(() => normalizePluginFindings("org.example.plugin", "docs", {}))
      .toThrow("must return an array");
    expect(() => normalizePluginFindings(
      "org.example.plugin",
      "docs",
      Array.from({ length: PLUGIN_FINDING_LIMITS.maxFindingsPerCheck + 1 }, (_, index) => finding("finding-" + index))
    )).toThrow("at most 100 findings");
  });

  it("rejects malformed findings and unsupported properties", () => {
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [null]))
      .toThrow("must be an object");
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("valid", { extra: "not allowed" })
    ])).toThrow("unsupported property");
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("valid", { severity: "critical" })
    ])).toThrow("invalid severity");
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("valid", { title: " " })
    ])).toThrow("invalid title");
  });

  it("rejects duplicate finding IDs within one plugin check", () => {
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("same"), finding("same")
    ])).toThrow("unique within a plugin check");
  });

  it("rejects unsafe finding paths", () => {
    for (const path of [
      "../outside.txt",
      "/etc/passwd",
      "C:/Windows/win.ini",
      "docs//readme.md",
      "docs/./readme.md",
      "docs\\readme.md",
      ""
    ]) {
      expect(() => normalizePluginFindings("org.example.plugin", "docs", [
        finding("path-check", { path })
      ])).toThrow("repository-relative POSIX path");
    }
  });

  it("enforces text and identifier length limits", () => {
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("valid", { title: "t".repeat(PLUGIN_FINDING_LIMITS.maxTitleLength + 1) })
    ])).toThrow("invalid title");
    expect(() => normalizePluginFindings("org.example.plugin", "docs", [
      finding("x".repeat(PLUGIN_FINDING_LIMITS.maxFindingIdLength + 1))
    ])).toThrow("invalid id");
  });
});
