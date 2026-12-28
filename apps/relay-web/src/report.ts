import { isContinuityReport } from "../../../src/continuity-report-validation.js";
export type Severity = "low" | "medium" | "high";

export interface AuditFindingView {
  id: string;
  severity: Severity;
  title: string;
  evidence: string;
  recommendation: string;
}

export interface AuditReportView {
  kind: "audit";
  schemaVersion: "1.0";
  target: string;
  findings: AuditFindingView[];
  summary: { total: number; high: number; medium: number; low: number };
}


export interface ContinuityReportView {
  kind: "continuity";
  schemaVersion: "1.0";
  target: string;
  manifestPath: string;
  asOf: string | null;
  manifestStatus: "present" | "missing" | "unreadable";
  maintainers: Array<{ id: string; handle?: string; profileUrl?: string }>;
  areas: Array<{ id: string; title: string; description: string; primaryMaintainerId: string | null; backupMaintainerIds: string[]; backupRequired: boolean; status: string; runbookPaths: string[]; lastReviewed: string | null; reviewIntervalDays: number | null }>;
  knowledge: Array<{ id: string; type: string; title: string; areaIds: string[]; paths: string[]; lastReviewed: string | null; supersedesId?: string; withdrawn: boolean }>;
  findings: AuditFindingView[];
  summary: { total: number; high: number; medium: number; low: number };
}

export interface HandoffGapView { id: string; severity: Severity; title: string; evidence: string; recommendation: string; }
export interface HandoffEcosystemView { id: "dotnet" | "go" | "java" | "nodejs" | "php" | "python" | "ruby" | "rust"; markers: string[]; }

export interface HandoffReportView {
  kind: "handoff";
  schemaVersion: "1.0" | "2.0" | "2.1" | "2.2";
  maintainerContinuity?: ContinuityReportView;
  gaps?: HandoffGapView[];
  gapSummary?: { total: number; high: number; medium: number; low: number };
  target: string;
  project: {
    ecosystem: "nodejs" | "unknown";
    ecosystems?: HandoffEcosystemView[];
    packageJson: string;
    scripts: string[];
  };
  operations: { workflowsDirectory: string; workflows: string[] };
  maintainers: { codeownersPath: string | null; codeownersStatus: string };
  continuity: {
    documents: Record<string, string>;
    licenseDirectory: string;
    licensePath: string | null;
  };
}

export type RelayDocument = AuditReportView | HandoffReportView | ContinuityReportView;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSeverity(value: unknown): value is Severity {
  return value === "low" || value === "medium" || value === "high";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isOneOf<const Values extends readonly string[]>(value: unknown, values: Values): value is Values[number] {
  return typeof value === "string" && values.includes(value);
}

function parseAuditReport(value: Record<string, unknown>): AuditReportView {
  if (!isNonEmptyString(value.target) || !Array.isArray(value.findings) || !isRecord(value.summary)) {
    throw new Error("Audit report is missing target, findings, or summary data.");
  }

  const findings: AuditFindingView[] = value.findings.map((item, index) => {
    if (!isRecord(item)
      || !isNonEmptyString(item.id)
      || !isSeverity(item.severity)
      || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(item.id)
      || !isNonEmptyString(item.title)
      || !isNonEmptyString(item.evidence)
      || !isNonEmptyString(item.recommendation)) {
      throw new Error("Audit finding " + (index + 1) + " is malformed.");
    }

    return {
      id: item.id,
      severity: item.severity,
      title: item.title,
      evidence: item.evidence,
      recommendation: item.recommendation
    };
  });

  if (new Set(findings.map((finding) => finding.id)).size !== findings.length) {
    throw new Error("Audit report contains duplicate finding IDs.");
  }

  const counts = {
    total: findings.length,
    high: findings.filter((item) => item.severity === "high").length,
    medium: findings.filter((item) => item.severity === "medium").length,
    low: findings.filter((item) => item.severity === "low").length
  };

  for (const key of ["total", "high", "medium", "low"] as const) {
    if (!Number.isInteger(value.summary[key]) || value.summary[key] !== counts[key]) {
      throw new Error("Audit report summary is inconsistent for " + key + ".");
    }
  }

  return {
    kind: "audit",
    schemaVersion: "1.0",
    target: value.target,
    findings,
    summary: counts
  };
}

function parseHandoffEcosystems(value: unknown): HandoffEcosystemView[] {
  const ids = ["dotnet", "go", "java", "nodejs", "php", "python", "ruby", "rust"] as const;
  if (!Array.isArray(value)) {
    throw new Error("Handoff ecosystem inventory must be an array.");
  }

  const ecosystems = value.map((item, index) => {
    if (!isRecord(item)
      || !isOneOf(item.id, ids)
      || !isStringArray(item.markers)
      || item.markers.length === 0
      || item.markers.some((marker) => marker.trim().length === 0
        || marker.includes("/")
        || marker.includes(String.fromCharCode(92))
        || marker.includes(String.fromCharCode(0)))) {
      throw new Error("Handoff ecosystem entry " + (index + 1) + " is malformed.");
    }

    const markers = item.markers;
    if (new Set(markers).size !== markers.length
      || markers.some((marker, markerIndex) => markerIndex > 0
        && markers[markerIndex - 1]! >= marker)) {
      throw new Error("Handoff ecosystem markers must be unique and sorted.");
    }

    return { id: item.id, markers };
  });

  if (new Set(ecosystems.map((item) => item.id)).size !== ecosystems.length
    || ecosystems.some((item, index) => index > 0
      && ecosystems[index - 1]!.id >= item.id)) {
    throw new Error("Handoff ecosystem identifiers must be unique and sorted.");
  }

  return ecosystems;
}

function parseHandoffReport(value: Record<string, unknown>): HandoffReportView {
  if (!isNonEmptyString(value.target)
    || !isRecord(value.project)
    || !isRecord(value.operations)
    || !isRecord(value.maintainers)
    || !isRecord(value.continuity)) {
    throw new Error("Handoff report is missing required sections.");
  }

  const project = value.project;
  const operations = value.operations;
  const maintainers = value.maintainers;
  const continuity = value.continuity;
  const documentsValue = continuity.documents;
  if (!isRecord(documentsValue)) {
    throw new Error("Handoff report is missing document status data.");
  }
  const documents = documentsValue;

  const ecosystem = project.ecosystem;
  const packageJson = project.packageJson;
  const workflowsDirectory = operations.workflowsDirectory;
  const codeownersStatus = maintainers.codeownersStatus;
  const licenseDirectory = continuity.licenseDirectory;
  if (!isOneOf(ecosystem, ["nodejs", "unknown"] as const)
    || !isOneOf(packageJson, ["present", "missing", "not-file", "unreadable", "invalid"] as const)
    || !isStringArray(project.scripts)
    || !isOneOf(workflowsDirectory, ["available", "missing", "not-directory", "unreadable"] as const)
    || !isStringArray(operations.workflows)
    || (maintainers.codeownersPath !== null && typeof maintainers.codeownersPath !== "string")
    || !isOneOf(codeownersStatus, ["present", "missing", "unreadable"] as const)
    || !isOneOf(licenseDirectory, ["available", "unreadable"] as const)
    || (continuity.licensePath !== null && typeof continuity.licensePath !== "string")) {
    throw new Error("Handoff report contains invalid field values.");
  }

  const documentNames = ["readme", "contributing", "security", "changelog"] as const;
  for (const name of documentNames) {
    if (!isOneOf(documents[name], ["present", "missing", "not-file", "unreadable"] as const)) {
      throw new Error("Handoff report is missing document status: " + name + ".");
    }
  }

  const ecosystems = (value.schemaVersion === "2.1" || value.schemaVersion === "2.2") && project.ecosystems !== undefined
    ? parseHandoffEcosystems(project.ecosystems)
    : undefined;

  const gaps: HandoffGapView[] | undefined =
    value.schemaVersion === "2.0" || value.schemaVersion === "2.1" || value.schemaVersion === "2.2"
    ? (() => {
      if (!Array.isArray(value.gaps) || !isRecord(value.gapSummary)) {
        throw new Error("Handoff report schema 2.0, 2.1, or 2.2 requires gaps and gapSummary.");
      }
      const parsedGaps = value.gaps.map((gap, index) => {
        if (!isRecord(gap)
          || !isNonEmptyString(gap.id)
          || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(gap.id)
          || !isSeverity(gap.severity)
          || !isNonEmptyString(gap.title)
          || !isNonEmptyString(gap.evidence)
          || !isNonEmptyString(gap.recommendation)) {
          throw new Error("Handoff gap " + (index + 1) + " is malformed.");
        }
        return {
          id: gap.id,
          severity: gap.severity,
          title: gap.title,
          evidence: gap.evidence,
          recommendation: gap.recommendation
        };
      });
      if (new Set(parsedGaps.map((gap) => gap.id)).size !== parsedGaps.length) {
        throw new Error("Handoff report contains duplicate gap IDs.");
      }

      const counts = {
        total: parsedGaps.length,
        high: parsedGaps.filter((gap) => gap.severity === "high").length,
        medium: parsedGaps.filter((gap) => gap.severity === "medium").length,
        low: parsedGaps.filter((gap) => gap.severity === "low").length
      };
      for (const key of ["total", "high", "medium", "low"] as const) {
        if (!Number.isInteger(value.gapSummary[key]) || value.gapSummary[key] !== counts[key]) {
          throw new Error("Handoff gap summary is inconsistent for " + key + ".");
        }
      }
      return parsedGaps;
    })()
    : undefined;

  const gapSummary = (value.schemaVersion === "2.0" || value.schemaVersion === "2.1" || value.schemaVersion === "2.2") && isRecord(value.gapSummary)
    ? {
      total: value.gapSummary.total as number,
      high: value.gapSummary.high as number,
      medium: value.gapSummary.medium as number,
      low: value.gapSummary.low as number
    }
    : undefined;

  const maintainerContinuity = value.schemaVersion === "2.2" && isRecord(value.maintainerContinuity)
    ? parseContinuityReport(value.maintainerContinuity)
    : undefined;
  if (value.schemaVersion === "2.2" && value.maintainerContinuity !== undefined
    && (maintainerContinuity === undefined || maintainerContinuity.target !== value.target)) {
    throw new Error("Handoff schema 2.2 requires a valid maintainerContinuity report.");
  }

  return {
    kind: "handoff",
    schemaVersion: value.schemaVersion as "1.0" | "2.0" | "2.1" | "2.2",
    ...(maintainerContinuity === undefined ? {} : { maintainerContinuity }),
    ...(gaps === undefined ? {} : { gaps }),
    ...(gapSummary === undefined ? {} : { gapSummary }),
    target: value.target,
    project: {
      ecosystem,
      ...(ecosystems === undefined ? {} : { ecosystems }),
      packageJson,
      scripts: project.scripts
    },
    operations: {
      workflowsDirectory,
      workflows: operations.workflows
    },
    maintainers: {
      codeownersPath: maintainers.codeownersPath,
      codeownersStatus
    },
    continuity: {
      documents: {
        readme: documents.readme as string,
        contributing: documents.contributing as string,
        security: documents.security as string,
        changelog: documents.changelog as string
      },
      licenseDirectory,
      licensePath: continuity.licensePath
    }
  };
}


function parseContinuityReport(value: Record<string, unknown>): ContinuityReportView {
  if (!isContinuityReport(value)) throw new Error("Continuity report is malformed or inconsistent.");
  if (!isNonEmptyString(value.target) || !isNonEmptyString(value.manifestPath)
    || (value.asOf !== null && !isNonEmptyString(value.asOf))
    || !isOneOf(value.manifestStatus, ["present", "missing", "unreadable"] as const)
    || !Array.isArray(value.maintainers) || !Array.isArray(value.areas)
    || !Array.isArray(value.knowledge) || !Array.isArray(value.findings)
    || !isRecord(value.summary)) throw new Error("Continuity report is missing required fields.");

  const maintainers = value.maintainers.map((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)
      || (item.handle !== undefined && typeof item.handle !== "string")
      || (item.profileUrl !== undefined && (typeof item.profileUrl !== "string" || !item.profileUrl.startsWith("https://")))) {
      throw new Error("Continuity maintainer " + (index + 1) + " is malformed.");
    }
    return { id: item.id, ...(typeof item.handle === "string" ? { handle: item.handle } : {}),
      ...(typeof item.profileUrl === "string" ? { profileUrl: item.profileUrl } : {}) };
  });
  const areas = value.areas.map((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isNonEmptyString(item.title)
      || !isNonEmptyString(item.description)
      || (item.primaryMaintainerId !== null && typeof item.primaryMaintainerId !== "string")
      || !isStringArray(item.backupMaintainerIds) || typeof item.backupRequired !== "boolean"
      || !isOneOf(item.status, ["active", "blocked", "needs-backup", "retired"] as const)
      || !isStringArray(item.runbookPaths)
      || (item.lastReviewed !== null && typeof item.lastReviewed !== "string")
      || (item.reviewIntervalDays !== null && (!Number.isInteger(item.reviewIntervalDays)
        || (item.reviewIntervalDays as number) < 1 || (item.reviewIntervalDays as number) > 3650))) {
      throw new Error("Continuity area " + (index + 1) + " is malformed.");
    }
    return { id: item.id, title: item.title, description: item.description,
      primaryMaintainerId: item.primaryMaintainerId as string | null,
      backupMaintainerIds: item.backupMaintainerIds, backupRequired: item.backupRequired,
      status: item.status, runbookPaths: item.runbookPaths, lastReviewed: item.lastReviewed as string | null,
      reviewIntervalDays: item.reviewIntervalDays as number | null };
  });
  const knowledge = value.knowledge.map((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isNonEmptyString(item.title)
      || !isOneOf(item.type, ["runbook", "decision", "incident", "release", "limitation"] as const)
      || !isStringArray(item.areaIds) || !isStringArray(item.paths)
      || (item.lastReviewed !== null && typeof item.lastReviewed !== "string")
      || (item.supersedesId !== undefined && typeof item.supersedesId !== "string")
      || typeof item.withdrawn !== "boolean") {
      throw new Error("Continuity knowledge record " + (index + 1) + " is malformed.");
    }
    return { id: item.id, type: item.type, title: item.title, areaIds: item.areaIds, paths: item.paths,
      lastReviewed: item.lastReviewed as string | null,
      ...(typeof item.supersedesId === "string" ? { supersedesId: item.supersedesId } : {}),
      withdrawn: item.withdrawn };
  });
  const findings = value.findings.map((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isSeverity(item.severity)
      || !isNonEmptyString(item.title) || !isNonEmptyString(item.evidence)
      || !isNonEmptyString(item.recommendation)) throw new Error("Continuity finding " + (index + 1) + " is malformed.");
    return { id: item.id, severity: item.severity, title: item.title, evidence: item.evidence, recommendation: item.recommendation };
  });
  if (new Set(findings.map(item => item.id)).size !== findings.length
    || new Set(maintainers.map(item => item.id)).size !== maintainers.length
    || new Set(areas.map(item => item.id)).size !== areas.length
    || new Set(knowledge.map(item => item.id)).size !== knowledge.length) {
    throw new Error("Continuity report contains duplicate identifiers.");
  }
  const counts = { total: findings.length, high: findings.filter(x => x.severity === "high").length,
    medium: findings.filter(x => x.severity === "medium").length, low: findings.filter(x => x.severity === "low").length };
  for (const key of ["total", "high", "medium", "low"] as const) {
    if (!Number.isInteger(value.summary[key]) || value.summary[key] !== counts[key]) throw new Error("Continuity summary is inconsistent.");
  }
  return { kind: "continuity", schemaVersion: "1.0", target: value.target, manifestPath: value.manifestPath,
    asOf: value.asOf as string | null, manifestStatus: value.manifestStatus, maintainers, areas, knowledge, findings, summary: counts };
}

export function parseRelayDocument(value: unknown): RelayDocument {
  if (!isRecord(value) || (value.schemaVersion !== "1.0" && value.schemaVersion !== "2.0" && value.schemaVersion !== "2.1" && value.schemaVersion !== "2.2")) {
    throw new Error("Unsupported or invalid RELAY report schema. Expected version 1.0, 2.0, 2.1, or 2.2.");
  }

  if (value.schemaVersion === "1.0" && "manifestStatus" in value) return parseContinuityReport(value);

  if (Array.isArray(value.findings) && value.schemaVersion === "1.0") {
    return parseAuditReport(value);
  }

  if (isRecord(value.project)) {
    return parseHandoffReport(value);
  }

  throw new Error("This JSON file is not a supported RELAY audit, handoff, or continuity report.");
}

export async function readRelayFile(file: File): Promise<RelayDocument> {
  const maxBytes = 2 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error("Report file is larger than the 2 MB limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text()) as unknown;
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }

  return parseRelayDocument(parsed);
}
