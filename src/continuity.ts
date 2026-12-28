import { lstatSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { FindingSeverity } from "./types.js";
import { readRegularFileNoFollowBuffer } from "./filesystem.js";

export const CONTINUITY_SCHEMA_VERSION = "1.0" as const;
export const CONTINUITY_MANIFEST_PATH = ".maintainertrail/continuity.json";
export const MAX_CONTINUITY_MANIFEST_BYTES = 256 * 1024;
const MAX_RECORDS = 500;
const MAX_FILE_REFERENCES = 500;
const MAX_STRING = 2_000;

import type { ContinuityArea, ContinuityFinding, ContinuityKnowledge, ContinuityMaintainer, ContinuityManifest, ContinuityReport } from "./continuity-types.js";
export type { ContinuityArea, ContinuityFinding, ContinuityKnowledge, ContinuityMaintainer, ContinuityManifest, ContinuityReport } from "./continuity-types.js";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function fail(message: string): never { throw new Error("Invalid continuity manifest: " + message); }
function exactKeys(value: Record<string, unknown>, allowed: string[], field: string): void {
  const unknown = Object.keys(value).filter(key => !allowed.includes(key));
  if (unknown.length) fail(field + " contains unsupported field(s): " + unknown.sort().join(", ") + ".");
}
function text(value: unknown, field: string, optional = false): string | undefined {
  if (optional && value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_STRING || value.trim() !== value) {
    fail(field + " must be a non-empty trimmed string of at most " + MAX_STRING + " characters.");
  }
  return value;
}
function id(value: unknown, field: string): string {
  const result = text(value, field)!;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(result)) fail(field + " must be a lowercase stable ID.");
  return result;
}
function date(value: unknown, field: string): string | null {
  if (value === null) return null;
  const result = text(value, field)!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)
    || !Number.isFinite(Date.parse(result + "T00:00:00.000Z"))
    || new Date(result + "T00:00:00.000Z").toISOString().slice(0, 10) !== result) {
    fail(field + " must be a real YYYY-MM-DD date or null.");
  }
  return result;
}
function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_RECORDS) fail(field + " must be an array with at most " + MAX_RECORDS + " entries.");
  const result = value.map((item, index) => text(item, field + "[" + index + "]")!);
  if (new Set(result).size !== result.length) fail(field + " must not contain duplicates.");
  return result;
}
function uniqueIds<T extends { id: string }>(items: T[], field: string): void {
  if (new Set(items.map(item => item.id)).size !== items.length) fail(field + " contains duplicate IDs.");
}
function validProfileUrl(value: string): boolean {
  if (value.length > 500) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0
      && parsed.username.length === 0 && parsed.password.length === 0;
  } catch {
    return false;
  }
}
function parseManifest(value: unknown): ContinuityManifest {
  if (!record(value) || value.schemaVersion !== CONTINUITY_SCHEMA_VERSION) fail("schemaVersion must be 1.0.");
  exactKeys(value, ["schemaVersion", "maintainers", "areas", "knowledge"], "root");
  if (!Array.isArray(value.maintainers) || !Array.isArray(value.areas) || !Array.isArray(value.knowledge)) fail("maintainers, areas and knowledge must be arrays.");
  if (value.maintainers.length > MAX_RECORDS || value.areas.length > MAX_RECORDS || value.knowledge.length > MAX_RECORDS) fail("record count exceeds the limit.");

  const maintainers = value.maintainers.map((item, index): ContinuityMaintainer => {
    if (!record(item)) fail("maintainers[" + index + "] must be an object.");
    exactKeys(item, ["id", "handle", "profileUrl"], "maintainers[" + index + "]");
    const handle = item.handle === undefined ? undefined : text(item.handle, "maintainer.handle");
    const profileUrl = item.profileUrl === undefined ? undefined : text(item.profileUrl, "maintainer.profileUrl");
    if (profileUrl !== undefined && !validProfileUrl(profileUrl)) fail("maintainer.profileUrl must be an HTTPS URL without embedded credentials.");
    return { id: id(item.id, "maintainer.id"), ...(handle ? { handle } : {}), ...(profileUrl ? { profileUrl } : {}) };
  });
  uniqueIds(maintainers, "maintainers");

  const areas = value.areas.map((item, index): ContinuityArea => {
    if (!record(item)) fail("areas[" + index + "] must be an object.");
    exactKeys(item, ["id", "title", "description", "primaryMaintainerId", "backupMaintainerIds", "backupRequired", "status", "runbookPaths", "lastReviewed", "reviewIntervalDays"], "areas[" + index + "]");
    const primary = item.primaryMaintainerId;
    if (primary !== null && typeof primary !== "string") fail("area.primaryMaintainerId must be a maintainer ID or null.");
    const status = item.status;
    if (status !== "active" && status !== "blocked" && status !== "needs-backup" && status !== "retired") fail("area.status is unsupported.");
    if (typeof item.backupRequired !== "boolean") fail("area.backupRequired must be boolean.");
    const interval = item.reviewIntervalDays;
    if (interval !== null && (!Number.isInteger(interval) || (interval as number) < 1 || (interval as number) > 3650)) fail("area.reviewIntervalDays must be null or an integer from 1 to 3650.");
    return {
      id: id(item.id, "area.id"),
      title: text(item.title, "area.title")!,
      description: text(item.description, "area.description")!,
      primaryMaintainerId: primary as string | null,
      backupMaintainerIds: stringArray(item.backupMaintainerIds, "area.backupMaintainerIds"),
      backupRequired: item.backupRequired,
      status,
      runbookPaths: stringArray(item.runbookPaths, "area.runbookPaths"),
      lastReviewed: date(item.lastReviewed, "area.lastReviewed"),
      reviewIntervalDays: interval as number | null
    };
  });
  uniqueIds(areas, "areas");

  const knowledge = value.knowledge.map((item, index): ContinuityKnowledge => {
    if (!record(item)) fail("knowledge[" + index + "] must be an object.");
    exactKeys(item, ["id", "type", "title", "areaIds", "paths", "lastReviewed", "supersedesId", "withdrawn"], "knowledge[" + index + "]");
    const type = item.type;
    if (!["runbook", "decision", "incident", "release", "limitation"].includes(String(type))) fail("knowledge.type is unsupported.");
    if (typeof item.withdrawn !== "boolean") fail("knowledge.withdrawn must be boolean.");
    const supersedesId = item.supersedesId === undefined ? undefined : id(item.supersedesId, "knowledge.supersedesId");
    return {
      id: id(item.id, "knowledge.id"),
      type: type as ContinuityKnowledge["type"],
      title: text(item.title, "knowledge.title")!,
      areaIds: stringArray(item.areaIds, "knowledge.areaIds"),
      paths: stringArray(item.paths, "knowledge.paths"),
      lastReviewed: date(item.lastReviewed, "knowledge.lastReviewed"),
      ...(supersedesId ? { supersedesId } : {}),
      withdrawn: item.withdrawn
    };
  });
  uniqueIds(knowledge, "knowledge");

  const totalFileReferences = areas.reduce((total, area) => total + area.runbookPaths.length, 0)
    + knowledge.reduce((total, item) => total + item.paths.length, 0);
  if (totalFileReferences > MAX_FILE_REFERENCES) fail("total file references exceed the limit of " + MAX_FILE_REFERENCES + ".");

  const maintainerIds = new Set(maintainers.map(item => item.id));
  const areaIds = new Set(areas.map(item => item.id));
  const knowledgeIds = new Set(knowledge.map(item => item.id));
  for (const area of areas) {
    if (area.primaryMaintainerId && !maintainerIds.has(area.primaryMaintainerId)) fail("area " + area.id + " references unknown primary maintainer " + area.primaryMaintainerId + ".");
    for (const backup of area.backupMaintainerIds) if (!maintainerIds.has(backup)) fail("area " + area.id + " references unknown backup maintainer " + backup + ".");
  }
  for (const item of knowledge) {
    for (const areaId of item.areaIds) if (!areaIds.has(areaId)) fail("knowledge " + item.id + " references unknown area " + areaId + ".");
    if (item.supersedesId && !knowledgeIds.has(item.supersedesId)) fail("knowledge " + item.id + " supersedes unknown record " + item.supersedesId + ".");
    if (item.supersedesId === item.id) fail("knowledge record cannot supersede itself.");
  }
  return { schemaVersion: CONTINUITY_SCHEMA_VERSION, maintainers, areas, knowledge };
}

function safeRegularFile(root: string, path: string): boolean {
  if (!path || path.includes("\\") || path.includes("\0") || isAbsolute(path)) return false;
  const segments = path.split("/");
  if (segments.some(segment => !segment || segment === "." || segment === "..")) return false;
  const absolute = resolve(root, ...segments);
  const rel = relative(root, absolute);
  if (rel === "" || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return false;
  let current = root;
  try {
    for (const segment of segments) {
      current = resolve(current, segment);
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) return false;
      if (current !== absolute && !stat.isDirectory()) return false;
    }
    return lstatSync(absolute).isFile();
  } catch { return false; }
}
function summary(findings: ContinuityFinding[]) {
  return { total: findings.length, high: findings.filter(x => x.severity === "high").length,
    medium: findings.filter(x => x.severity === "medium").length, low: findings.filter(x => x.severity === "low").length };
}
function pathToken(path: string): string { return createHash("sha256").update(path).digest("hex").slice(0, 12); }
function daysBetween(older: string, newer: string): number {
  return Math.floor((Date.parse(newer + "T00:00:00Z") - Date.parse(older + "T00:00:00Z")) / 86_400_000);
}

export function analyzeContinuity(directory: string, options: { asOf?: string } = {}): ContinuityReport {
  const root = resolve(directory);
  try { if (!statSync(root).isDirectory()) throw new Error("Target directory is not a directory: " + root); }
  catch (error) { if (error instanceof Error && error.message.startsWith("Target directory")) throw error; throw new Error("Target directory does not exist or is not accessible: " + root); }
  const asOf = options.asOf ?? null;
  if (asOf !== null) date(asOf, "asOf");
  const manifestPath = resolve(root, CONTINUITY_MANIFEST_PATH);
  const relativeManifest = relative(root, manifestPath).split(sep).join("/");
  const base = { schemaVersion: "1.0" as const, target: root, manifestPath: relativeManifest, asOf,
    manifestStatus: "missing" as "missing" | "unreadable", maintainers: [] as ContinuityMaintainer[], areas: [] as ContinuityArea[],
    knowledge: [] as ContinuityKnowledge[] };
  try {
    const metadataDirectory = lstatSync(resolve(root, ".maintainertrail"));
    if (!metadataDirectory.isDirectory() || metadataDirectory.isSymbolicLink()) {
      throw new Error(".maintainertrail must be a real directory, not a symlink.");
    }
  } catch (error) {
    if (record(error) && error.code === "ENOENT") return { ...base, findings: [], summary: summary([]) };
    if (record(error) && (error.code === "EACCES" || error.code === "EPERM")) {
      const findings: ContinuityFinding[] = [{ id: "continuity.manifest-unreadable", severity: "medium", title: "Maintainer continuity metadata is not accessible.", evidence: "The .maintainertrail directory could not be inspected because access was denied.", recommendation: "Restore read and directory-search access, then rerun continuity analysis." }];
      return { ...base, manifestStatus: "unreadable", findings, summary: summary(findings) };
    }
    throw error;
  }
  let manifestStat;
  try { manifestStat = lstatSync(manifestPath); } catch (error) {
    if (record(error) && (error.code === "ENOENT" || error.code === "ENOTDIR")) return { ...base, findings: [], summary: summary([]) };
    if (record(error) && (error.code === "EACCES" || error.code === "EPERM")) {
      const findings: ContinuityFinding[] = [{
        id: "continuity.manifest-unreadable",
        severity: "medium",
        title: "Maintainer continuity metadata is not accessible.",
        evidence: relativeManifest + " could not be inspected because access was denied.",
        recommendation: "Restore directory-search and read access, then rerun continuity analysis."
      }];
      return { ...base, manifestStatus: "unreadable", findings, summary: summary(findings) };
    }
    throw new Error("Unable to inspect " + relativeManifest + ".");
  }
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) throw new Error(relativeManifest + " must be a regular file, not a symlink.");
  if (manifestStat.size > MAX_CONTINUITY_MANIFEST_BYTES) throw new Error(relativeManifest + " exceeds the 256 KiB limit.");
  const read = readRegularFileNoFollowBuffer(manifestPath, MAX_CONTINUITY_MANIFEST_BYTES);
  if (read.status === "unreadable") {
    const findings: ContinuityFinding[] = [{ id: "continuity.manifest-unreadable", severity: "medium", title: "Maintainer continuity metadata is not accessible.", evidence: relativeManifest + " could not be read because access was denied.", recommendation: "Restore read access to the continuity manifest, then rerun continuity analysis." }];
    return { ...base, manifestStatus: "unreadable", findings, summary: summary(findings) };
  }
  if (read.status !== "present") throw new Error(relativeManifest + " could not be safely read (" + read.status + ").");
  let manifest: ContinuityManifest;
  try { manifest = parseManifest(JSON.parse(read.content.toString("utf8").replace(/^\uFEFF/, ""))); }
  catch (error) { throw new Error(error instanceof Error ? error.message : "Unable to parse continuity manifest."); }

  const findings: ContinuityFinding[] = [];
  const add = (id: string, severity: FindingSeverity, title: string, evidence: string, recommendation: string) => {
    findings.push({ id, severity, title, evidence, recommendation });
  };
  for (const area of manifest.areas) {
    if (area.status === "retired") continue;
    if (area.primaryMaintainerId === null) add("continuity.owner-missing." + area.id, "high",
      "No primary maintainer is declared for " + area.title + ".",
      "areas[" + area.id + "].primaryMaintainerId is null.",
      "Name a maintainer who has explicitly accepted responsibility, or retire the area.");
    if (area.backupRequired && area.backupMaintainerIds.length === 0) add("continuity.backup-missing." + area.id, "medium",
      "No backup maintainer is declared for " + area.title + ".",
      "areas[" + area.id + "].backupRequired is true and backupMaintainerIds is empty.",
      "Declare an accepted backup or set backupRequired to false with a documented rationale.");
    if (area.status === "needs-backup") add("continuity.area-needs-backup." + area.id, "medium",
      "Responsibility coverage needs review for " + area.title + ".",
      "areas[" + area.id + "].status is needs-backup.",
      "Review the area and record an accepted primary and backup where required.");
    for (const path of area.runbookPaths) if (!safeRegularFile(root, path)) add("continuity.runbook-unavailable." + area.id + "." + pathToken(path),
      "medium", "A required runbook reference is unavailable for " + area.title + ".",
      "areas[" + area.id + "].runbookPaths references " + path + ", which is not a safe repository-relative regular file.",
      "Add the runbook as a regular file and remove symlinks or paths outside the repository.");
    if (asOf && area.lastReviewed && area.reviewIntervalDays !== null && daysBetween(area.lastReviewed, asOf) > area.reviewIntervalDays) {
      add("continuity.review-overdue." + area.id, "low", "The responsibility review is overdue for " + area.title + ".",
        "lastReviewed is " + area.lastReviewed + "; reviewIntervalDays is " + area.reviewIntervalDays + "; asOf is " + asOf + ".",
        "Review the responsibility record and update lastReviewed if the information remains accurate.");
    }
  }
  for (const item of manifest.knowledge) {
    if (item.withdrawn) continue;
    for (const path of item.paths) if (!safeRegularFile(root, path)) add("continuity.knowledge-unavailable." + item.id + "." + pathToken(path),
      "medium", "A knowledge reference is unavailable: " + item.title + ".",
      "knowledge[" + item.id + "].paths references " + path + ", which is not a safe repository-relative regular file.",
      "Restore the referenced regular file or withdraw/update this knowledge record.");
    if (asOf && item.lastReviewed && daysBetween(item.lastReviewed, asOf) > 365) add("continuity.knowledge-review-overdue." + item.id,
      "low", "Knowledge may need review: " + item.title + ".",
      "lastReviewed is " + item.lastReviewed + "; asOf is " + asOf + "; the default review interval is 365 days.",
      "Verify the referenced knowledge and update its review date.");
  }
  findings.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { ...base, manifestStatus: "present", maintainers: manifest.maintainers, areas: manifest.areas,
    knowledge: manifest.knowledge, findings, summary: summary(findings) };
}
