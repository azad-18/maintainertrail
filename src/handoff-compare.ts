import { HANDOFF_REPORT_SCHEMA_VERSION_V1 } from "./handoff-types.js";
import type { HandoffGap, HandoffReportCompatible } from "./handoff-types.js";

const comparableFields = ["severity", "title", "evidence", "recommendation"] as const;

/**
 * Render changes to recorded continuity gaps, not changes to the repository itself.
 * Only schema-validated package reports should be passed by the CLI.
 */
export function renderHandoffComparison(
  baseline: HandoffReportCompatible,
  current: HandoffReportCompatible
): string {
  if (baseline.schemaVersion === HANDOFF_REPORT_SCHEMA_VERSION_V1) {
    throw new Error("Baseline handoff report uses schema 1.0, which does not record continuity gaps.");
  }
  if (current.schemaVersion === HANDOFF_REPORT_SCHEMA_VERSION_V1) {
    throw new Error("Current handoff report uses schema 1.0, which does not record continuity gaps.");
  }

  const before = new Map(baseline.gaps.map((gap) => [gap.id, gap]));
  const after = new Map(current.gaps.map((gap) => [gap.id, gap]));
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort();
  const added: string[] = [];
  const noLongerReported: string[] = [];
  const changed: string[] = [];

  const formatGap = (gap: HandoffGap) => gap.id + " [" + gap.severity + "]";

  for (const id of ids) {
    const oldGap = before.get(id);
    const newGap = after.get(id);

    if (newGap !== undefined && oldGap === undefined) {
      added.push(formatGap(newGap));
    } else if (oldGap !== undefined && newGap === undefined) {
      noLongerReported.push(formatGap(oldGap));
    } else if (oldGap !== undefined && newGap !== undefined) {
      const fields = comparableFields.filter((field) => oldGap[field] !== newGap[field]);
      if (fields.length > 0) {
        const severity = oldGap.severity === newGap.severity
          ? newGap.severity : oldGap.severity + " -> " + newGap.severity;
        changed.push(id + " [" + severity + "]: " + fields.join(", "));
      }
    }
  }

  const lines = [
    "RELAY handoff comparison:",
    "New gaps: " + added.length,
    ...added.map((line) => "- " + line),
    "No longer reported: " + noLongerReported.length,
    ...noLongerReported.map((line) => "- " + line),
    "Changed gaps: " + changed.length,
    ...changed.map((line) => "- " + line)
  ];
  return lines.join("\n");
}
