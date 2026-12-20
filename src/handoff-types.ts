import type { FindingSeverity } from "./types.js";

export const HANDOFF_REPORT_SCHEMA_VERSION_V1 = "1.0" as const;
export const HANDOFF_REPORT_SCHEMA_VERSION = "2.0" as const;

export type HandoffFileStatus = "present" | "missing" | "not-file" | "unreadable";
export type HandoffPackageStatus = HandoffFileStatus | "invalid";
export type HandoffDirectoryStatus = "available" | "missing" | "not-directory" | "unreadable";
export type HandoffScriptName = "build" | "dev" | "format" | "lint" | "start" | "test" | "typecheck";
export type HandoffDocumentName = "readme" | "contributing" | "security" | "changelog";

export interface HandoffGap {
  id: string;
  severity: FindingSeverity;
  title: string;
  evidence: string;
  recommendation: string;
}

export interface HandoffGapSummary {
  total: number;
  high: number;
  medium: number;
  low: number;
}

interface HandoffReportBase {
  target: string;
  project: {
    ecosystem: "nodejs" | "unknown";
    packageJson: HandoffPackageStatus;
    scripts: HandoffScriptName[];
  };
  operations: {
    workflowsDirectory: HandoffDirectoryStatus;
    workflows: string[];
  };
  maintainers: {
    codeownersPath: string | null;
    codeownersStatus: "present" | "missing" | "unreadable";
  };
  continuity: {
    documents: Record<HandoffDocumentName, HandoffFileStatus>;
    licenseDirectory: "available" | "unreadable";
    licensePath: string | null;
  };
}

/** Legacy handoff report schema. Kept readable and verifiable for compatibility. */
export interface HandoffReportV1 extends HandoffReportBase {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION_V1;
}

/** Current handoff report schema, including evidence-backed continuity gaps. */
export interface HandoffReport extends HandoffReportBase {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION;
  gaps: HandoffGap[];
  gapSummary: HandoffGapSummary;
}

export type HandoffReportCompatible = HandoffReportV1 | HandoffReport;
