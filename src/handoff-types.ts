import type { FindingSeverity } from "./types.js";
import type { ContinuityReport } from "./continuity-types.js";

export const HANDOFF_REPORT_SCHEMA_VERSION_V1 = "1.0" as const;
export const HANDOFF_REPORT_SCHEMA_VERSION_V2 = "2.0" as const;
export const HANDOFF_REPORT_SCHEMA_VERSION_V21 = "2.1" as const;
export const HANDOFF_REPORT_SCHEMA_VERSION = "2.2" as const;

export type HandoffFileStatus = "present" | "missing" | "not-file" | "unreadable";
export type HandoffPackageStatus = HandoffFileStatus | "invalid";
export type HandoffDirectoryStatus = "available" | "missing" | "not-directory" | "unreadable";
export type HandoffScriptName = "build" | "dev" | "format" | "lint" | "start" | "test" | "typecheck";
export type HandoffDocumentName = "readme" | "contributing" | "security" | "changelog";
export type HandoffEcosystemId = "dotnet" | "go" | "java" | "nodejs" | "php" | "python" | "ruby" | "rust";

export interface HandoffEcosystem {
  id: HandoffEcosystemId;
  /** Sorted root-level regular files that provide evidence for this ecosystem. */
  markers: string[];
}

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
    /** Legacy Node.js-only compatibility field. Use ecosystems for broader detection. */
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

/** Handoff schema 2.0, retained for package and consumer compatibility. */
export interface HandoffReportV2 extends HandoffReportBase {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION_V2;
  gaps: HandoffGap[];
  gapSummary: HandoffGapSummary;
}

/** Current handoff schema. Ecosystem inventory is additive and optional for 2.1 consumers. */
export interface HandoffReportV21 extends Omit<HandoffReportBase, "project"> {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION_V21;
  project: HandoffReportBase["project"] & {
    ecosystems?: HandoffEcosystem[];
  };
  gaps: HandoffGap[];
  gapSummary: HandoffGapSummary;
}

/** Current handoff schema 2.2 embeds the independently versioned maintainer continuity report. */
export interface HandoffReport extends Omit<HandoffReportV21, "schemaVersion"> {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION;
  maintainerContinuity: ContinuityReport;
}

export type HandoffReportV22 = HandoffReport;
export type HandoffReportCompatible = HandoffReportV1 | HandoffReportV2 | HandoffReportV21 | HandoffReport;
