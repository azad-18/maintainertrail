import { HANDOFF_REPORT_SCHEMA_VERSION_V1 } from "./handoff-types.js";
import type { HandoffGap, HandoffReportCompatible } from "./handoff-types.js";

import { compareInventory } from "./compare-inventory.js";
import { compareGaps } from "./compare-gaps.js";

/**
 * Render changes to recorded continuity gaps, not changes to the repository itself.
 * Only schema-validated package reports should be passed by the CLI.
 */
export function renderHandoffComparison(
  baseline: HandoffReportCompatible,
  current: HandoffReportCompatible,
  includeInventory = false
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
  if (includeInventory) {
    const { workflows, transitions } = compareInventory(baseline, current);
    lines.push("", "Operational inventory changes:");
    if (workflows === null) {
      lines.push("Workflow changes: unknown");
    } else {
      // Quote filenames from package data so control characters stay on one line.
      for (const path of workflows.added) lines.push("- Workflow added: " + JSON.stringify(path));
      for (const path of workflows.removed) lines.push("- Workflow removed: " + JSON.stringify(path));
      if (!workflows.added.length && !workflows.removed.length && !transitions.length) {
        lines.push("No operational inventory changes.");
      }
    }
    for (const { label, before, after } of transitions) {
      lines.push("- " + label + ": " + before + " -> " + after);
    }
  }
  return lines.join("\n");
}
