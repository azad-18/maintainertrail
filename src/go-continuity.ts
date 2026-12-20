import { accessSync, constants, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FINDING_IDS, type AuditFinding } from "./types.js";

/** A filename signal for the module root only. Never open or execute Go files. */
export function inspectGoContinuity(root: string): AuditFinding[] {
  try {
    if (!lstatSync(root).isDirectory()) return [];
    const entries = readdirSync(root, { withFileTypes: true });
    if (!entries.some(entry => entry.name === "go.mod" && entry.isFile())) return [];
    accessSync(join(root, "go.mod"), constants.R_OK);

    let hasSource = false;
    for (const entry of entries) {
      const name = entry.name;
      const lower = name.toLowerCase();
      if (lower === "go.mod" && name !== "go.mod") return [];
      if (!lower.endsWith(".go")) continue;

      // Even an ambiguous test candidate is enough to suppress the finding.
      if (!entry.isFile() || lower.endsWith("_test.go") || !name.endsWith(".go")) return [];
      if (name.startsWith(".") || name.startsWith("_")) continue;
      accessSync(join(root, name), constants.R_OK);
      hasSource = true;
    }
    if (!hasSource) return [];
  } catch {
    // An incomplete directory inspection cannot establish absence.
    return [];
  }

  return [{
    id: FINDING_IDS.goRootTestsNotDetected,
    severity: "low",
    title: "Go root package test files were not detected",
    evidence: "Found a regular go.mod and non-test .go source at the repository root, but no regular *_test.go file there. Subpackages were not inspected.",
    recommendation: "Add a root package test or document where and how the root package is tested."
  }];
}
