import type { ContinuityReport } from "./continuity-types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}
function isOneOf(value: unknown, allowed: readonly string[]): value is string {
  return typeof value === "string" && allowed.includes(value);
}
function validText(value: unknown, max = 2000): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}
function validId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64
    && /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(value);
}
function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value + "T00:00:00.000Z"))
    && new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
}
function uniqueStrings(value: unknown, validate: (item: unknown) => boolean): value is string[] {
  return Array.isArray(value) && value.length <= 500 && value.every(validate)
    && new Set(value).size === value.length;
}
function validProfileUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 500 || value.trim() !== value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0
      && parsed.username.length === 0 && parsed.password.length === 0;
  } catch {
    return false;
  }
}

/** Validate untrusted continuity report data shared by package verification and the browser viewer. */
export function isContinuityReport(value: unknown): value is ContinuityReport {
  if (!isRecord(value) || !exactKeys(value, ["schemaVersion", "target", "manifestPath", "asOf", "manifestStatus", "maintainers", "areas", "knowledge", "findings", "summary"]) || value.schemaVersion !== "1.0"
    || !validText(value.target, 4096)
    || value.manifestPath !== ".maintainertrail/continuity.json"
    || (value.asOf !== null && !validDate(value.asOf))
    || !isOneOf(value.manifestStatus, ["present", "missing", "unreadable"])
    || !Array.isArray(value.maintainers) || value.maintainers.length > 500
    || !Array.isArray(value.areas) || value.areas.length > 500
    || !Array.isArray(value.knowledge) || value.knowledge.length > 500
    || !Array.isArray(value.findings) || value.findings.length > 10000
    || !isRecord(value.summary) || !exactKeys(value.summary, ["total", "high", "medium", "low"])) return false;

  const uniqueIds = (items: unknown[]) => items.every(item => isRecord(item) && validId(item.id))
    && new Set(items.map(item => (item as Record<string, unknown>).id)).size === items.length;
  if (!uniqueIds(value.maintainers) || !uniqueIds(value.areas) || !uniqueIds(value.knowledge)) return false;

  const maintainerIds = new Set(value.maintainers.map(item => (item as Record<string, unknown>).id));
  const areaIds = new Set(value.areas.map(item => (item as Record<string, unknown>).id));
  const knowledgeIds = new Set(value.knowledge.map(item => (item as Record<string, unknown>).id));

  let totalFileReferences = 0;
  for (const item of value.maintainers) {
    if (!isRecord(item) || !exactKeys(item, ["id", "handle", "profileUrl"])
      || (item.handle !== undefined && !validText(item.handle, 200))
      || (item.profileUrl !== undefined && !validProfileUrl(item.profileUrl))) return false;
  }
  for (const item of value.areas) {
    if (!isRecord(item) || !exactKeys(item, ["id", "title", "description", "primaryMaintainerId", "backupMaintainerIds", "backupRequired", "status", "runbookPaths", "lastReviewed", "reviewIntervalDays"]) || !validText(item.title) || !validText(item.description)
      || (item.primaryMaintainerId !== null && !maintainerIds.has(item.primaryMaintainerId))
      || !uniqueStrings(item.backupMaintainerIds, validId)
      || !item.backupMaintainerIds.every(id => maintainerIds.has(id))
      || typeof item.backupRequired !== "boolean"
      || !isOneOf(item.status, ["active", "blocked", "needs-backup", "retired"])
      || !uniqueStrings(item.runbookPaths, path => validText(path))
      || (item.lastReviewed !== null && !validDate(item.lastReviewed))
      || (item.reviewIntervalDays !== null && (!Number.isInteger(item.reviewIntervalDays)
        || (item.reviewIntervalDays as number) < 1 || (item.reviewIntervalDays as number) > 3650))) return false;
    totalFileReferences += item.runbookPaths.length;
  }
  for (const item of value.knowledge) {
    if (!isRecord(item) || !exactKeys(item, ["id", "type", "title", "areaIds", "paths", "lastReviewed", "supersedesId", "withdrawn"]) || !isOneOf(item.type, ["runbook", "decision", "incident", "release", "limitation"])
      || !validText(item.title)
      || !uniqueStrings(item.areaIds, validId) || !item.areaIds.every(id => areaIds.has(id))
      || !uniqueStrings(item.paths, path => validText(path))
      || (item.lastReviewed !== null && !validDate(item.lastReviewed))
      || (item.supersedesId !== undefined && (!validId(item.supersedesId)
        || !knowledgeIds.has(item.supersedesId) || item.supersedesId === item.id))
      || typeof item.withdrawn !== "boolean") return false;
    totalFileReferences += item.paths.length;
  }
  if (totalFileReferences > 500) return false;
  if (!value.findings.every(item => isRecord(item) && exactKeys(item, ["id", "severity", "title", "evidence", "recommendation"]) && typeof item.id === "string"
    && /^continuity\.[a-z0-9.-]+$/.test(item.id) && isOneOf(item.severity, ["high", "medium", "low"])
    && validText(item.title) && validText(item.evidence) && validText(item.recommendation))) return false;
  if (new Set(value.findings.map(item => (item as Record<string, unknown>).id)).size !== value.findings.length) return false;

  const summary = value.summary as Record<string, unknown>;
  const counts = {
    total: value.findings.length,
    high: value.findings.filter(item => isRecord(item) && item.severity === "high").length,
    medium: value.findings.filter(item => isRecord(item) && item.severity === "medium").length,
    low: value.findings.filter(item => isRecord(item) && item.severity === "low").length
  };
  return (["total", "high", "medium", "low"] as const).every(key =>
    Number.isInteger(summary[key]) && summary[key] === counts[key]);
}
