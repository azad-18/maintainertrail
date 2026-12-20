export const REPORT_SCHEMA_VERSION = "1.0" as const;

export const FINDING_IDS = {
  docsReadme: "docs.readme",
  docsContributing: "docs.contributing",
  docsSecurity: "docs.security",
  docsChangelog: "docs.changelog",
  codeownersMissing: "maintainers.codeowners-missing",
  codeownersUnreadable: "maintainers.codeowners-unreadable",
  licenseMissing: "license.missing",
  licenseDirectoryUnreadable: "license.directory-unreadable",
  nodePackageJsonMissing: "node.package-json-missing",
  nodePackageJsonNotFile: "node.package-json-not-file",
  nodePackageJsonUnreadable: "node.package-json-unreadable",
  nodePackageJsonInvalid: "node.package-json-invalid",
  nodeScriptsMissing: "node.scripts",
  nodeTestScriptMissing: "node.script.test",
  nodeBuildScriptMissing: "node.script.build",
  pythonTestsNotDetected: "python.tests-not-detected",
  goRootTestsNotDetected: "go.root-tests-not-detected",
  githubActionsMissing: "github.actions-missing"
} as const;

export type FindingId = (typeof FINDING_IDS)[keyof typeof FINDING_IDS];
export type FindingSeverity = "low" | "medium" | "high";

export interface AuditFinding {
  id: FindingId;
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
