import { HANDOFF_REPORT_SCHEMA_VERSION_V1 } from "./handoff-types.js";
import type { HandoffGap, HandoffReportCompatible } from "./handoff-types.js";

import { compareGaps } from "./compare-gaps.js";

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

  const { added, noLongerReported, changed } = compareGaps(baseline.gaps, current.gaps);
  const formatGap = (gap: HandoffGap) => "- " + gap.id + " [" + gap.severity + "]";

  const lines = [
    "RELAY handoff comparison:",
    "New gaps: " + added.length,
    ...added.map(formatGap),
    "No longer reported: " + noLongerReported.length,
    ...noLongerReported.map(formatGap),
    "Changed gaps: " + changed.length,
    ...changed.map(({ before, after, fields }) => {
      const severity = before.severity === after.severity
        ? after.severity : before.severity + " -> " + after.severity;
      return "- " + after.id + " [" + severity + "]: " + fields.join(", ");
    })
  ];
  return lines.join("\n");
}
