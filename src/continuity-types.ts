import type { FindingSeverity } from "./types.js";

export interface ContinuityMaintainer {
  id: string;
  handle?: string;
  profileUrl?: string;
}
export interface ContinuityArea {
  id: string;
  title: string;
  description: string;
  primaryMaintainerId: string | null;
  backupMaintainerIds: string[];
  backupRequired: boolean;
  status: "active" | "blocked" | "needs-backup" | "retired";
  runbookPaths: string[];
  lastReviewed: string | null;
  reviewIntervalDays: number | null;
}
export interface ContinuityKnowledge {
  id: string;
  type: "runbook" | "decision" | "incident" | "release" | "limitation";
  title: string;
  areaIds: string[];
  paths: string[];
  lastReviewed: string | null;
  supersedesId?: string;
  withdrawn: boolean;
}
export interface ContinuityManifest {
  schemaVersion: "1.0";
  maintainers: ContinuityMaintainer[];
  areas: ContinuityArea[];
  knowledge: ContinuityKnowledge[];
}
export interface ContinuityFinding {
  id: string;
  severity: FindingSeverity;
  title: string;
  evidence: string;
  recommendation: string;
}
export interface ContinuityReport {
  schemaVersion: "1.0";
  target: string;
  manifestPath: string;
  asOf: string | null;
  manifestStatus: "present" | "missing" | "unreadable";
  maintainers: ContinuityMaintainer[];
  areas: ContinuityArea[];
  knowledge: ContinuityKnowledge[];
  findings: ContinuityFinding[];
  summary: { total: number; high: number; medium: number; low: number };
}
