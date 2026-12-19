export const HANDOFF_REPORT_SCHEMA_VERSION = "1.0" as const;

export type HandoffFileStatus = "present" | "missing" | "not-file" | "unreadable";
export type HandoffPackageStatus = HandoffFileStatus | "invalid";
export type HandoffDirectoryStatus = "available" | "missing" | "not-directory" | "unreadable";
export type HandoffScriptName = "build" | "dev" | "format" | "lint" | "start" | "test" | "typecheck";
export type HandoffDocumentName = "readme" | "contributing" | "security" | "changelog";

export interface HandoffReport {
  schemaVersion: typeof HANDOFF_REPORT_SCHEMA_VERSION;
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
