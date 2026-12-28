import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeContinuity, CONTINUITY_MANIFEST_PATH } from "./continuity.js";

const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "maintainertrail-continuity-"));
  roots.push(root);
  mkdirSync(join(root, ".maintainertrail"));
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs", "release.md"), "# Release\n");
  return root;
}
function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: "1.0",
    maintainers: [{ id: "primary" }, { id: "backup" }],
    areas: [{
      id: "release", title: "Release engineering", description: "Release workflow ownership.",
      primaryMaintainerId: "primary", backupMaintainerIds: ["backup"], backupRequired: true,
      status: "active", runbookPaths: ["docs/release.md"], lastReviewed: "2026-01-01",
      reviewIntervalDays: 90
    }],
    knowledge: [{
      id: "release-guide", type: "release", title: "Release guide", areaIds: ["release"],
      paths: ["docs/release.md"], lastReviewed: "2026-01-01", withdrawn: false
    }],
    ...overrides
  };
}
function writeManifest(root: string, value: unknown) {
  writeFileSync(join(root, CONTINUITY_MANIFEST_PATH), JSON.stringify(value));
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("analyzeContinuity", () => {
  it("returns an empty deterministic report when the optional manifest is absent", () => {
    const root = fixture();
    const report = analyzeContinuity(root);
    expect(report.manifestStatus).toBe("missing");
    expect(report.findings).toEqual([]);
    expect(report.summary).toEqual({ total: 0, high: 0, medium: 0, low: 0 });
  });

  it("does not report time-dependent findings without an explicit asOf date", () => {
    const root = fixture();
    writeManifest(root, manifest());
    expect(analyzeContinuity(root).findings).toEqual([]);
  });

  it("reports missing primary, backup, runbook and stale review with stable evidence", () => {
    const root = fixture();
    const data = manifest() as { areas: Array<Record<string, unknown>>; knowledge: Array<Record<string, unknown>> };
    data.areas[0]!.primaryMaintainerId = null;
    data.areas[0]!.backupMaintainerIds = [];
    data.areas[0]!.runbookPaths = ["docs/missing.md"];
    data.knowledge[0]!.paths = ["docs/missing.md"];
    writeManifest(root, data);
    const report = analyzeContinuity(root, { asOf: "2026-12-24" });
    expect(report.findings.map(item => item.id)).toEqual([
      "continuity.backup-missing.release",
      "continuity.knowledge-unavailable.release-guide.869b9b26a50e",
      "continuity.owner-missing.release",
      "continuity.review-overdue.release",
      "continuity.runbook-unavailable.release.869b9b26a50e"
    ]);
    expect(report.summary).toEqual({ total: 5, high: 1, medium: 3, low: 1 });
    expect(report.findings.every(item => item.evidence.length > 0 && item.recommendation.length > 0)).toBe(true);
  });

  it("rejects unknown maintainer and area references", () => {
    const root = fixture();
    const data = manifest() as { areas: Array<Record<string, unknown>> };
    data.areas[0]!.primaryMaintainerId = "ghost";
    writeManifest(root, data);
    expect(() => analyzeContinuity(root)).toThrow(/unknown primary maintainer/);
  });

  it.skipIf(process.platform === "win32")("rejects traversal and symlink references", () => {
    const root = fixture();
    const outside = join(root, "..", "outside.md");
    writeFileSync(outside, "private");
    symlinkSync(outside, join(root, "docs", "linked.md"));
    const data = manifest() as { areas: Array<Record<string, unknown>> };
    data.areas[0]!.runbookPaths = ["../outside.md", "docs/linked.md"];
    writeManifest(root, data);
    const report = analyzeContinuity(root);
    expect(report.findings).toHaveLength(2);
    rmSync(outside, { force: true });
  });

  it("rejects manifests with more than 500 combined file references", () => {
    const root = fixture();
    const data = manifest() as { areas: Array<Record<string, unknown>> };
    data.areas = Array.from({ length: 11 }, (_, areaIndex) => ({
      id: "area-" + areaIndex,
      title: "Area " + areaIndex,
      description: "Area description",
      primaryMaintainerId: null,
      backupMaintainerIds: [],
      backupRequired: false,
      status: "active",
      runbookPaths: Array.from({ length: 500 }, (_, pathIndex) => "missing-" + areaIndex + "-" + pathIndex + ".md"),
      lastReviewed: null,
      reviewIntervalDays: null
    }));
    writeManifest(root, data);
    expect(() => analyzeContinuity(root)).toThrow(/total file references exceed the limit of 500/);
  });

  it("rejects malformed dates and duplicate identifiers", () => {
    const root = fixture();
    const data = manifest() as { areas: Array<Record<string, unknown>>; maintainers: Array<Record<string, unknown>> };
    data.areas[0]!.lastReviewed = "2026-02-30";
    writeManifest(root, data);
    expect(() => analyzeContinuity(root)).toThrow(/real YYYY-MM-DD/);
    data.areas[0]!.lastReviewed = "2026-13-45";
    writeManifest(root, data);
    expect(() => analyzeContinuity(root)).toThrow(/Invalid continuity manifest.*real YYYY-MM-DD/);
    data.areas[0]!.lastReviewed = null;
    data.maintainers.push({ id: "primary" });
    writeManifest(root, data);
    expect(() => analyzeContinuity(root)).toThrow(/duplicate IDs/);
  });

  it.skipIf(process.platform === "win32")("rejects a symlinked manifest", () => {
    const root = fixture();
    const outside = join(root, "outside.json");
    writeFileSync(outside, JSON.stringify(manifest()));
    rmSync(join(root, CONTINUITY_MANIFEST_PATH), { force: true });
    symlinkSync(outside, join(root, CONTINUITY_MANIFEST_PATH));
    expect(() => analyzeContinuity(root)).toThrow(/regular file, not a symlink/);
  });
  it.skipIf(process.platform === "win32")("rejects a symlinked metadata directory", () => {
    const root = mkdtempSync(join(tmpdir(), "maintainertrail-continuity-parent-"));
    roots.push(root);
    const outside = join(root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(root, ".maintainertrail"));
    expect(() => analyzeContinuity(root)).toThrow(/real directory, not a symlink/);
  });

  it("rejects unknown manifest properties instead of silently ignoring them", () => {
    const root = fixture();
    writeManifest(root, { ...manifest(), unexpected: "ignored?" });
    expect(() => analyzeContinuity(root)).toThrow(/unsupported field.*unexpected/);
  });

  it("rejects invalid or credential-bearing maintainer profileUrl values", () => {
    const root = fixture();
    for (const bad of ["https://", "https://not a url", "https://user:pass@example.com/profile", "http://example.com"]) {
      const data = manifest() as { maintainers: Array<Record<string, unknown>> };
      data.maintainers[0]!.profileUrl = bad;
      writeManifest(root, data);
      expect(() => analyzeContinuity(root)).toThrow(/profileUrl/);
    }
    const valid = manifest() as { maintainers: Array<Record<string, unknown>> };
    valid.maintainers[0]!.profileUrl = "https://github.com/example";
    writeManifest(root, valid);
    expect(analyzeContinuity(root).maintainers[0]?.profileUrl).toBe("https://github.com/example");
  });

  it("accepts a UTF-8 BOM-prefixed continuity manifest", () => {
    const root = fixture();
    writeFileSync(join(root, CONTINUITY_MANIFEST_PATH), "\uFEFF" + JSON.stringify(manifest()));
    expect(analyzeContinuity(root).manifestStatus).toBe("present");
  });

});
