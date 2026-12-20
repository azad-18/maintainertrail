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

export interface HandoffReportView {
  kind: "handoff";
  schemaVersion: "1.0";
  target: string;
  project: {
    ecosystem: "nodejs" | "unknown";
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

export type RelayDocument = AuditReportView | HandoffReportView;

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

function parseAuditReport(value: Record<string, unknown>): AuditReportView {
  if (!isNonEmptyString(value.target) || !Array.isArray(value.findings) || !isRecord(value.summary)) {
    throw new Error("Audit report is missing target, findings, or summary data.");
  }

  const findings: AuditFindingView[] = value.findings.map((item, index) => {
    if (!isRecord(item)
      || !isNonEmptyString(item.id)
      || !isSeverity(item.severity)
      || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(item.id)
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

function parseHandoffReport(value: Record<string, unknown>): HandoffReportView {
  if (!isNonEmptyString(value.target)
    || !isRecord(value.project)
    || !isRecord(value.operations)
    || !isRecord(value.maintainers)
    || !isRecord(value.continuity)
    || !isRecord(value.continuity.documents)) {
    throw new Error("Handoff report is missing required sections.");
  }

  const project = value.project;
  const operations = value.operations;
  const maintainers = value.maintainers;
  const continuity = value.continuity;
  const documents = continuity.documents;

  if ((project.ecosystem !== "nodejs" && project.ecosystem !== "unknown")
    || !["present", "missing", "not-file", "unreadable", "invalid"].includes(String(project.packageJson))
    || !isStringArray(project.scripts)
    || !["available", "missing", "not-directory", "unreadable"].includes(String(operations.workflowsDirectory))
    || !isStringArray(operations.workflows)
    || (maintainers.codeownersPath !== null && typeof maintainers.codeownersPath !== "string")
    || !["present", "missing", "unreadable"].includes(String(maintainers.codeownersStatus))
    || !["available", "unreadable"].includes(String(continuity.licenseDirectory))
    || (continuity.licensePath !== null && typeof continuity.licensePath !== "string")) {
    throw new Error("Handoff report contains invalid field values.");
  }

  const documentNames = ["readme", "contributing", "security", "changelog"];
  for (const name of documentNames) {
    if (!["present", "missing", "not-file", "unreadable"].includes(String(documents[name]))) {
      throw new Error("Handoff report is missing document status: " + name + ".");
    }
  }

  return {
    kind: "handoff",
    schemaVersion: "1.0",
    target: value.target,
    project: {
      ecosystem: project.ecosystem,
      packageJson: project.packageJson,
      scripts: project.scripts
    },
    operations: {
      workflowsDirectory: operations.workflowsDirectory,
      workflows: operations.workflows
    },
    maintainers: {
      codeownersPath: maintainers.codeownersPath,
      codeownersStatus: maintainers.codeownersStatus
    },
    continuity: {
      documents: {
        readme: documents.readme as string,
        contributing: documents.contributing as string,
        security: documents.security as string,
        changelog: documents.changelog as string
      },
      licenseDirectory: continuity.licenseDirectory,
      licensePath: continuity.licensePath
    }
  };
}

export function parseRelayDocument(value: unknown): RelayDocument {
  if (!isRecord(value) || value.schemaVersion !== "1.0") {
    throw new Error("Unsupported or invalid RELAY report schema. Expected version 1.0.");
  }

  if (Array.isArray(value.findings)) {
    return parseAuditReport(value);
  }

  if (isRecord(value.project)) {
    return parseHandoffReport(value);
  }

  throw new Error("This JSON file is not a supported RELAY audit or handoff report.");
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
