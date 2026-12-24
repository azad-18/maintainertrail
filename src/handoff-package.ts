import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { MAX_VERIFIED_PACKAGE_ENTRY_BYTES, readRegularFileNoFollowBuffer } from "./filesystem.js";
import { buildHandoffReport } from "./handoff.js";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import type { HandoffReportCompatible } from "./handoff-types.js";
import type { ContinuityReport } from "./continuity-types.js";

export const HANDOFF_PACKAGE_SCHEMA_VERSION = "1.0" as const;

export interface HandoffPackageManifest {
  schemaVersion: typeof HANDOFF_PACKAGE_SCHEMA_VERSION;
  handoffReportSchemaVersion: string;
  files: Array<{
    path: "handoff.json" | "handoff.md";
    sha256: string;
  }>;
}

export interface HandoffPackageResult {
  outputDirectory: string;
  files: string[];
}

export interface HandoffPackageVerification {
  valid: true;
  report: HandoffReportCompatible;
  files: string[];
}

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function pathIsInside(parent: string, candidate: string): boolean {
  const pathFromParent = relative(parent, candidate);
  return pathFromParent === "" || (
    pathFromParent !== ".."
    && !pathFromParent.startsWith(".." + sep)
    && !isAbsolute(pathFromParent)
  );
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error
      && (error as { code?: unknown }).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

function readPackageFile(root: string, name: string): Buffer {
  const result = readRegularFileNoFollowBuffer(join(root, name));

  if (result.status === "present") {
    return result.content;
  }
  if (result.status === "not-file") {
    throw new Error("Handoff package entry is not a regular file: " + name);
  }
  if (result.status === "too-large") {
    throw new Error("Handoff package entry exceeds the "
      + MAX_VERIFIED_PACKAGE_ENTRY_BYTES + " byte verification limit: " + name);
  }

  throw new Error("Unable to read handoff package entry " + name + ": " + result.status);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf(value: unknown, allowed: readonly string[]): value is string {
  return typeof value === "string" && allowed.includes(value);
}

function isHandoffEcosystem(
  value: unknown,
  allowedIds: readonly string[]
): value is { id: string; markers: string[] } {
  if (!isRecord(value) || !isOneOf(value.id, allowedIds) || !Array.isArray(value.markers)) {
    return false;
  }

  const markers: unknown[] = value.markers;
  return markers.length > 0
    && markers.every((marker) => typeof marker === "string"
      && marker.trim().length > 0
      && !marker.includes("/")
      && !marker.includes(String.fromCharCode(92))
      && !marker.includes(String.fromCharCode(0)))
    && new Set(markers).size === markers.length
    && markers.every((marker, index) => index === 0
      || (markers[index - 1] as string) < (marker as string));
}

function isContinuityReport(value: unknown): value is ContinuityReport {
  const validDate = (input: unknown): input is string => typeof input === "string"
    && /^\\d{4}-\\d{2}-\\d{2}$/.test(input)
    && Number.isFinite(Date.parse(input + "T00:00:00.000Z"))
    && new Date(input + "T00:00:00.000Z").toISOString().slice(0, 10) === input;
  const validText = (input: unknown, max = 2000): input is string => typeof input === "string"
    && input.length > 0 && input.length <= max && input.trim() === input;
  const uniqueStrings = (input: unknown, validate: (item: unknown) => boolean): input is string[] =>
    Array.isArray(input) && input.length <= 500 && input.every(validate)
    && new Set(input).size === input.length;
  const validId = (input: unknown): input is string => typeof input === "string"
    && input.length <= 64 && /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(input);

  if (!isRecord(value) || value.schemaVersion !== "1.0"
    || !validText(value.target, 4096)
    || value.manifestPath !== ".maintainertrail/continuity.json"
    || (value.asOf !== null && !validDate(value.asOf))
    || !isOneOf(value.manifestStatus, ["present", "missing", "unreadable"])
    || !Array.isArray(value.maintainers) || value.maintainers.length > 500
    || !Array.isArray(value.areas) || value.areas.length > 500
    || !Array.isArray(value.knowledge) || value.knowledge.length > 500
    || !Array.isArray(value.findings) || value.findings.length > 10000
    || !isRecord(value.summary)) return false;

  const ids = (items: unknown[]) => items.every(item => isRecord(item) && validId(item.id))
    && new Set(items.map(item => (item as Record<string, unknown>).id)).size === items.length;
  if (!ids(value.maintainers) || !ids(value.areas) || !ids(value.knowledge)) return false;
  const maintainerIds = new Set(value.maintainers.map(item => (item as Record<string, unknown>).id));
  const areaIds = new Set(value.areas.map(item => (item as Record<string, unknown>).id));
  const knowledgeIds = new Set(value.knowledge.map(item => (item as Record<string, unknown>).id));

  for (const item of value.maintainers) {
    if (!isRecord(item)
      || (item.handle !== undefined && !validText(item.handle, 200))
      || (item.profileUrl !== undefined && (typeof item.profileUrl !== "string"
        || item.profileUrl.length > 500 || !item.profileUrl.startsWith("https://"))) ) return false;
  }
  for (const item of value.areas) {
    if (!isRecord(item) || !validText(item.title) || !validText(item.description)
      || (item.primaryMaintainerId !== null && !maintainerIds.has(item.primaryMaintainerId))
      || !uniqueStrings(item.backupMaintainerIds, validId)
      || !item.backupMaintainerIds.every(id => maintainerIds.has(id))
      || typeof item.backupRequired !== "boolean"
      || !isOneOf(item.status, ["active", "blocked", "needs-backup", "retired"])
      || !uniqueStrings(item.runbookPaths, path => validText(path))
      || (item.lastReviewed !== null && !validDate(item.lastReviewed))
      || (item.reviewIntervalDays !== null && (!Number.isInteger(item.reviewIntervalDays)
        || (item.reviewIntervalDays as number) < 1 || (item.reviewIntervalDays as number) > 3650))) return false;
  }
  for (const item of value.knowledge) {
    if (!isRecord(item) || !isOneOf(item.type, ["runbook", "decision", "incident", "release", "limitation"])
      || !validText(item.title)
      || !uniqueStrings(item.areaIds, validId) || !item.areaIds.every(id => areaIds.has(id))
      || !uniqueStrings(item.paths, path => validText(path))
      || (item.lastReviewed !== null && !validDate(item.lastReviewed))
      || (item.supersedesId !== undefined && (!validId(item.supersedesId)
        || !knowledgeIds.has(item.supersedesId) || item.supersedesId === item.id))
      || typeof item.withdrawn !== "boolean") return false;
  }
  if (!value.findings.every(item => isRecord(item) && typeof item.id === "string"
    && /^continuity\\.[a-z0-9.-]+$/.test(item.id) && isOneOf(item.severity, ["high", "medium", "low"])
    && validText(item.title) && validText(item.evidence) && validText(item.recommendation))) return false;
  if (new Set(value.findings.map(item => (item as Record<string, unknown>).id)).size !== value.findings.length) return false;
  const continuitySummary = value.summary;
  const counts = { total: value.findings.length,
    high: value.findings.filter(item => isRecord(item) && item.severity === "high").length,
    medium: value.findings.filter(item => isRecord(item) && item.severity === "medium").length,
    low: value.findings.filter(item => isRecord(item) && item.severity === "low").length };
  return (["total", "high", "medium", "low"] as const).every(key =>
    Number.isInteger(continuitySummary[key]) && continuitySummary[key] === counts[key]);
}

function isHandoffReport(value: unknown): value is HandoffReportCompatible {
  if (!isRecord(value) || typeof value.schemaVersion !== "string"
    || typeof value.target !== "string" || value.target.length === 0
    || !isRecord(value.project) || !isRecord(value.operations)
    || !isRecord(value.maintainers) || !isRecord(value.continuity)) {
    return false;
  }

  const fileStatuses = ["present", "missing", "not-file", "unreadable"] as const;
  const directoryStatuses = ["available", "missing", "not-directory", "unreadable"] as const;
  const scriptNames = ["build", "dev", "format", "lint", "start", "test", "typecheck"] as const;
  const documentNames = ["readme", "contributing", "security", "changelog"] as const;
  const documents = value.continuity.documents;

  const commonValid = isOneOf(value.project.ecosystem, ["nodejs", "unknown"])
    && isOneOf(value.project.packageJson, [...fileStatuses, "invalid"])
    && Array.isArray(value.project.scripts)
    && value.project.scripts.every((name) => isOneOf(name, scriptNames))
    && isOneOf(value.operations.workflowsDirectory, directoryStatuses)
    && Array.isArray(value.operations.workflows)
    && value.operations.workflows.every((path) => typeof path === "string")
    && (value.maintainers.codeownersPath === null || typeof value.maintainers.codeownersPath === "string")
    && isOneOf(value.maintainers.codeownersStatus, ["present", "missing", "unreadable"])
    && isRecord(documents)
    && documentNames.every((name) => isOneOf(documents[name], fileStatuses))
    && isOneOf(value.continuity.licenseDirectory, ["available", "unreadable"])
    && (value.continuity.licensePath === null || typeof value.continuity.licensePath === "string");

  if (!commonValid) {
    return false;
  }

  if (value.schemaVersion === "1.0") {
    return true;
  }

  if ((value.schemaVersion !== "2.0" && value.schemaVersion !== "2.1" && value.schemaVersion !== "2.2")
    || !Array.isArray(value.gaps) || !isRecord(value.gapSummary)) {
    return false;
  }

  if ((value.schemaVersion === "2.1" || value.schemaVersion === "2.2") && value.project.ecosystems !== undefined) {
    const ecosystems = value.project.ecosystems;
    const ecosystemIds = ["dotnet", "go", "java", "nodejs", "php", "python", "ruby", "rust"] as const;
    if (!Array.isArray(ecosystems)) {
      return false;
    }

    const validEcosystems = ecosystems.filter((ecosystem) =>
      isHandoffEcosystem(ecosystem, ecosystemIds)
    );
    if (validEcosystems.length !== ecosystems.length) {
      return false;
    }

    const ids = validEcosystems.map((ecosystem) => ecosystem.id);
    if (new Set(ids).size !== validEcosystems.length
      || ids.some((id, index) => index > 0 && ids[index - 1]! >= id)) {
      return false;
    }
  }

  if (value.schemaVersion === "2.2" && value.maintainerContinuity !== undefined
    && (!isContinuityReport(value.maintainerContinuity) || value.maintainerContinuity.target !== value.target)) return false;

  const gaps = value.gaps;
  if (!gaps.every((gap) => isRecord(gap)
    && typeof gap.id === "string"
    && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(gap.id)
    && isOneOf(gap.severity, ["low", "medium", "high"])
    && typeof gap.title === "string" && gap.title.length > 0
    && typeof gap.evidence === "string" && gap.evidence.length > 0
    && typeof gap.recommendation === "string" && gap.recommendation.length > 0)) {
    return false;
  }
  if (new Set(gaps.map((gap) => (gap as Record<string, unknown>).id)).size !== gaps.length) {
    return false;
  }

  const summary = value.gapSummary;
  const expected = {
    total: gaps.length,
    high: gaps.filter((gap) => isRecord(gap) && gap.severity === "high").length,
    medium: gaps.filter((gap) => isRecord(gap) && gap.severity === "medium").length,
    low: gaps.filter((gap) => isRecord(gap) && gap.severity === "low").length
  };

  return (["total", "high", "medium", "low"] as const).every((key) =>
    Number.isInteger(summary[key]) && summary[key] === expected[key]
  );
}

function isHandoffPackageManifest(value: unknown): value is HandoffPackageManifest {
  if (!isRecord(value) || value.schemaVersion !== HANDOFF_PACKAGE_SCHEMA_VERSION
    || typeof value.handoffReportSchemaVersion !== "string"
    || !Array.isArray(value.files) || value.files.length !== 2) {
    return false;
  }

  const paths = new Set<string>();
  for (const entry of value.files) {
    if (!isRecord(entry)
      || (entry.path !== "handoff.json" && entry.path !== "handoff.md")
      || typeof entry.sha256 !== "string"
      || !/^[a-f0-9]{64}$/.test(entry.sha256)
      || paths.has(entry.path)) {
      return false;
    }
    paths.add(entry.path);
  }

  return paths.has("handoff.json") && paths.has("handoff.md");
}

export function createHandoffPackage(
  targetDirectory: string,
  outputDirectory: string
): HandoffPackageResult {
  const targetPath = resolve(targetDirectory);
  const targetRealPath = realpathSync(targetPath);

  if (!lstatSync(targetRealPath).isDirectory()) {
    throw new Error("Target directory is not a directory: " + targetPath);
  }

  if (!outputDirectory.trim()) {
    throw new Error("Output directory must not be empty.");
  }

  const requestedOutputPath = resolve(outputDirectory);
  const outputName = basename(requestedOutputPath);
  if (!outputName || outputName === "." || outputName === "..") {
    throw new Error("Output directory must have a valid directory name.");
  }

  const outputParent = realpathSync(dirname(requestedOutputPath));
  if (!lstatSync(outputParent).isDirectory()) {
    throw new Error("Output parent is not a directory: " + outputParent);
  }

  const destination = resolve(outputParent, outputName);
  if (pathIsInside(targetRealPath, destination)) {
    throw new Error("Output directory must be outside the target repository.");
  }

  if (pathExists(destination)) {
    throw new Error("Output directory already exists; refusing to overwrite: " + destination);
  }

  const report = buildHandoffReport(targetDirectory);
  const json = JSON.stringify(report, null, 2) + "\n";
  const renderedMarkdown = renderHandoffMarkdown(report);
  const markdown = renderedMarkdown.endsWith("\n") ? renderedMarkdown : renderedMarkdown + "\n";
  const manifest: HandoffPackageManifest = {
    schemaVersion: HANDOFF_PACKAGE_SCHEMA_VERSION,
    handoffReportSchemaVersion: report.schemaVersion,
    files: [
      { path: "handoff.json", sha256: sha256(json) },
      { path: "handoff.md", sha256: sha256(markdown) }
    ]
  };
  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";

  for (const [name, content] of [["handoff.json", json], ["handoff.md", markdown], ["manifest.json", manifestJson]] as const) {
    if (Buffer.byteLength(content, "utf8") > MAX_VERIFIED_PACKAGE_ENTRY_BYTES) {
      throw new Error("Generated handoff package entry exceeds the "
        + MAX_VERIFIED_PACKAGE_ENTRY_BYTES + " byte verification limit: " + name);
    }
  }

  mkdirSync(destination, { mode: 0o700 });

  try {
    writeFileSync(join(destination, "handoff.json"), json, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
    writeFileSync(join(destination, "handoff.md"), markdown, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
    writeFileSync(join(destination, "manifest.json"), manifestJson, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }

  return {
    outputDirectory: destination,
    files: ["handoff.json", "handoff.md", "manifest.json"]
  };
}

export function verifyHandoffPackage(directory: string): HandoffPackageVerification {
  const root = realpathSync(resolve(directory));
  if (!lstatSync(root).isDirectory()) {
    throw new Error("Handoff package path is not a directory: " + root);
  }

  const entries = readdirSync(root).sort();
  const expectedEntries = ["handoff.json", "handoff.md", "manifest.json"];
  if (entries.length !== expectedEntries.length
    || entries.some((entry, index) => entry !== expectedEntries[index])) {
    throw new Error("Handoff package must contain exactly handoff.json, handoff.md, and manifest.json.");
  }

  const manifestBytes = readPackageFile(root, "manifest.json");
  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(manifestBytes.toString("utf8")) as unknown;
  } catch {
    throw new Error("Handoff package manifest is not valid JSON.");
  }
  if (!isHandoffPackageManifest(parsedManifest)) {
    throw new Error("Handoff package manifest does not match schema version "
      + HANDOFF_PACKAGE_SCHEMA_VERSION + ".");
  }

  const jsonBytes = readPackageFile(root, "handoff.json");
  const markdownBytes = readPackageFile(root, "handoff.md");
  const expectedHashes = new Map(parsedManifest.files.map((file) => [file.path, file.sha256]));

  if (sha256(jsonBytes) !== expectedHashes.get("handoff.json")) {
    throw new Error("Handoff package checksum mismatch: handoff.json");
  }
  if (sha256(markdownBytes) !== expectedHashes.get("handoff.md")) {
    throw new Error("Handoff package checksum mismatch: handoff.md");
  }

  let parsedReport: unknown;
  try {
    parsedReport = JSON.parse(jsonBytes.toString("utf8")) as unknown;
  } catch {
    throw new Error("Handoff package report is not valid JSON.");
  }

  if (!isHandoffReport(parsedReport)
    || parsedReport.schemaVersion !== parsedManifest.handoffReportSchemaVersion) {
    throw new Error("Handoff package report does not match its declared report schema.");
  }

  const renderedMarkdown = renderHandoffMarkdown(parsedReport);
  const expectedMarkdown = renderedMarkdown.endsWith("\n") ? renderedMarkdown : renderedMarkdown + "\n";
  if (markdownBytes.toString("utf8") !== expectedMarkdown) {
    throw new Error("Handoff package Markdown does not match the structured JSON report.");
  }

  return {
    valid: true,
    report: parsedReport,
    files: expectedEntries
  };
}
