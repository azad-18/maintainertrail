export { analyzeContinuity, CONTINUITY_SCHEMA_VERSION, CONTINUITY_MANIFEST_PATH } from "./continuity.js";
export type { ContinuityManifest, ContinuityMaintainer, ContinuityArea, ContinuityKnowledge, ContinuityFinding, ContinuityReport } from "./continuity.js";
export { auditRepository } from "./audit.js";
export { buildHandoffReport } from "./handoff.js";
export { createHandoffPackage, HANDOFF_PACKAGE_SCHEMA_VERSION } from "./handoff-package.js";
export type { HandoffPackageManifest, HandoffPackageResult, HandoffPackageVerification } from "./handoff-package.js";
export { verifyHandoffPackage } from "./handoff-package.js";
export { renderHandoffMarkdown } from "./handoff-markdown.js";
export { FINDING_IDS, REPORT_SCHEMA_VERSION } from "./types.js";
export { HANDOFF_REPORT_SCHEMA_VERSION, HANDOFF_REPORT_SCHEMA_VERSION_V1, HANDOFF_REPORT_SCHEMA_VERSION_V2, HANDOFF_REPORT_SCHEMA_VERSION_V21 } from "./handoff-types.js";
export type {
  AuditFinding,
  AuditReport,
  FindingId,
  FindingSeverity
} from "./types.js";
export type {
  HandoffDirectoryStatus,
  HandoffDocumentName,
  HandoffEcosystem,
  HandoffEcosystemId,
  HandoffFileStatus,
  HandoffPackageStatus,
  HandoffGap,
  HandoffGapSummary,
  HandoffReport,
  HandoffReportCompatible,
  HandoffReportV1,
  HandoffReportV2,
  HandoffReportV21,
  HandoffReportV22,
  HandoffScriptName
} from "./handoff-types.js";
export { RELAY_VERSION } from "./version.js";
export {
  parsePluginManifest,
  validatePluginPackage,
  validatePluginPackages,
  MAX_PLUGIN_PACKAGES_PER_VALIDATION,
  PLUGIN_MANIFEST_SCHEMA_VERSION,
  RELAY_PLUGIN_API_VERSION
} from "./plugin-manifest.js";
export type {
  PluginCapability,
  RelayPluginCheckManifest,
  RelayPluginManifest,
  ValidatedPluginPackage
} from "./plugin-manifest.js";

export { createPluginRepositoryContext } from "./plugin-context.js";
export type {
  PluginDirectoryEntry,
  PluginDirectoryEntryKind,
  PluginDirectoryResult,
  PluginFileResult,
  PluginRepositoryContext,
  PluginRepositoryContextOptions
} from "./plugin-context.js";

export { normalizePluginFindings, PLUGIN_FINDING_LIMITS } from "./plugin-findings.js";
export type { PluginFinding } from "./plugin-findings.js";
