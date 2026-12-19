export const REPORT_SCHEMA_VERSION = "1.0" as const;

export type FindingSeverity = "low" | "medium" | "high";

export interface AuditFinding {
  id: string;
  severity: FindingSeverity;
  title: string;
  evidence: string;
  recommendation: string;
}

export interface AuditReport {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  target: string;
  findings: AuditFinding[];
  summary: {
    total: number;
    high: number;
    medium: number;
    low: number;
  };
}
