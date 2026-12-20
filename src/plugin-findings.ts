import type { FindingSeverity } from "./types.js";

export const PLUGIN_FINDING_LIMITS = Object.freeze({
  maxFindingsPerCheck: 100,
  maxPluginIdLength: 96,
  maxCheckIdLength: 64,
  maxFindingIdLength: 64,
  maxTitleLength: 160,
  maxEvidenceLength: 2048,
  maxRecommendationLength: 2048,
  maxPathLength: 1024
} as const);

export interface PluginFinding {
  /** Host-generated stable ID: plugin.<plugin-id>.<check-id>.<finding-id>. */
  readonly id: string;
  readonly pluginId: string;
  readonly checkId: string;
  readonly severity: FindingSeverity;
  readonly title: string;
  readonly evidence: string;
  readonly recommendation: string;
  readonly path?: string;
}

const pluginIdPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const localIdPattern = /^[a-z][a-z0-9-]*$/;
const allowedFindingProperties = new Set([
  "id",
  "severity",
  "title",
  "evidence",
  "recommendation",
  "path"
]);

function fail(reason: string): never {
  throw new Error("Invalid RELAY plugin findings: " + reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, maximum: number): value is string {
  return typeof value === "string"
    && value.trim().length > 0
    && value.length <= maximum;
}

function validateRepositoryPath(value: unknown): string | undefined {
  if (!isNonEmptyString(value, PLUGIN_FINDING_LIMITS.maxPathLength)
    || value.includes("\0")
    || value.includes("\\")
    || value.startsWith("/")
    || /^[A-Za-z]:/.test(value)) {
    fail("path must be a repository-relative POSIX path.");
  }

  const segments = value.split("/");
  if (segments.some((segment) =>
    segment.length === 0 || segment === "." || segment === ".."
  )) {
    fail("path must not contain empty, current-directory, or parent-directory segments.");
  }

  return segments.join("/");
}

/**
 * Validates unknown output from one plugin check and adds an immutable host-owned ID namespace.
 * The function does not execute plugin code and does not mutate the supplied array or objects.
 */
export function normalizePluginFindings(
  pluginId: string,
  checkId: string,
  value: unknown
): readonly PluginFinding[] {
  if (!isNonEmptyString(pluginId, PLUGIN_FINDING_LIMITS.maxPluginIdLength)
    || pluginId.length < 3
    || !pluginIdPattern.test(pluginId)) {
    fail("pluginId must be a stable lowercase plugin identifier.");
  }

  if (!isNonEmptyString(checkId, PLUGIN_FINDING_LIMITS.maxCheckIdLength)
    || checkId.length < 2
    || !localIdPattern.test(checkId)) {
    fail("checkId must be a stable lowercase check identifier.");
  }

  if (!Array.isArray(value)) {
    fail("a check must return an array of findings.");
  }
  if (value.length > PLUGIN_FINDING_LIMITS.maxFindingsPerCheck) {
    fail("a check may return at most " + PLUGIN_FINDING_LIMITS.maxFindingsPerCheck + " findings.");
  }

  const seenFindingIds = new Set<string>();
  const findings: PluginFinding[] = [];

  for (const [index, candidate] of value.entries()) {
    if (!isRecord(candidate)) {
      fail("finding " + (index + 1) + " must be an object.");
    }

    for (const key of Object.keys(candidate)) {
      if (!allowedFindingProperties.has(key)) {
        fail("finding " + (index + 1) + " contains unsupported property: " + key + ".");
      }
    }

    const findingId = candidate.id;
    if (!isNonEmptyString(findingId, PLUGIN_FINDING_LIMITS.maxFindingIdLength)
      || findingId.length < 2
      || !localIdPattern.test(findingId)) {
      fail("finding " + (index + 1) + " has an invalid id.");
    }
    if (seenFindingIds.has(findingId)) {
      fail("finding IDs must be unique within a plugin check.");
    }
    seenFindingIds.add(findingId);

    const severity = candidate.severity;
    if (severity !== "low" && severity !== "medium" && severity !== "high") {
      fail("finding " + (index + 1) + " has an invalid severity.");
    }

    if (!isNonEmptyString(candidate.title, PLUGIN_FINDING_LIMITS.maxTitleLength)) {
      fail("finding " + (index + 1) + " has an invalid title.");
    }
    if (!isNonEmptyString(candidate.evidence, PLUGIN_FINDING_LIMITS.maxEvidenceLength)) {
      fail("finding " + (index + 1) + " has invalid evidence.");
    }
    if (!isNonEmptyString(candidate.recommendation, PLUGIN_FINDING_LIMITS.maxRecommendationLength)) {
      fail("finding " + (index + 1) + " has an invalid recommendation.");
    }

    const path = candidate.path === undefined
      ? undefined
      : validateRepositoryPath(candidate.path);

    findings.push({
      id: "plugin." + pluginId + "." + checkId + "." + findingId,
      pluginId,
      checkId,
      severity,
      title: candidate.title,
      evidence: candidate.evidence,
      recommendation: candidate.recommendation,
      ...(path === undefined ? {} : { path })
    });
  }

  findings.sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  );

  // Freeze the outer collection and each host-created finding so callers cannot rewrite IDs.
  return Object.freeze(findings.map((finding) => Object.freeze(finding)));
}
