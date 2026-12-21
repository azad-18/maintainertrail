import { HANDOFF_REPORT_SCHEMA_VERSION_V1 } from "./handoff-types.js";
import type { HandoffGap, HandoffReportCompatible } from "./handoff-types.js";

import { compareInventory, ownershipPath } from "./compare-inventory.js";
import { compareGaps } from "./compare-gaps.js";

export function gapChanges(baseline: HandoffReportCompatible, current: HandoffReportCompatible) {
  if (baseline.schemaVersion === HANDOFF_REPORT_SCHEMA_VERSION_V1) {
    throw new Error("Baseline handoff report uses schema 1.0, which does not record continuity gaps.");
  }
  if (current.schemaVersion === HANDOFF_REPORT_SCHEMA_VERSION_V1) {
    throw new Error("Current handoff report uses schema 1.0, which does not record continuity gaps.");
  }

  return compareGaps(baseline.gaps, current.gaps);
}

function inventoryJson(baseline: HandoffReportCompatible, current: HandoffReportCompatible) {
  const { workflows } = compareInventory(baseline, current);
  // Do not emit URL-like names, userinfo, query strings or control characters.
  const safeWorkflow = (path: string) => /^\.github\/workflows\/[a-zA-Z0-9._ -]+\.ya?ml$/i.test(path);
  const known = workflows && workflows.added.every(safeWorkflow) && workflows.removed.every(safeWorkflow);
  const owner = (report: HandoffReportCompatible) => ({
    status: report.maintainers.codeownersStatus,
    path: ownershipPath(report.maintainers)
  });
  const documents = (["readme", "contributing", "security", "changelog"] as const).map(name => ({
    name,
    before: baseline.continuity.documents[name],
    after: current.continuity.documents[name]
  }));

  return {
    workflows: known ? { status: "known", added: workflows.added, removed: workflows.removed }
      : { status: "unknown" },
    codeowners: { before: owner(baseline), after: owner(current) },
    documents
  };
}

/** Project verified reports onto an explicit allowlist. Never serialize entire findings. */
export function handoffComparisonJson(
  baseline: HandoffReportCompatible,
  current: HandoffReportCompatible,
  includeInventory = false,
  changes = gapChanges(baseline, current)
) {
  const { added, noLongerReported, changed } = changes;
  const summarize = ({ id, severity }: HandoffGap) => ({ id, severity });
  return {
    kind: "handoff-comparison",
    schemaVersion: "1.0",
    counts: { added: added.length, noLongerReported: noLongerReported.length, changed: changed.length },
    added: added.map(summarize),
    noLongerReported: noLongerReported.map(summarize),
    changed: changed.map(({ before, after, fields }) => ({
      id: after.id, beforeSeverity: before.severity, afterSeverity: after.severity, fields
    })),
    ...(includeInventory ? { inventory: inventoryJson(baseline, current) } : {})
  };
}

/**
 * Render changes to recorded continuity gaps, not changes to the repository itself.
 * Only schema-validated package reports should be passed by the CLI.
 */
export function renderHandoffComparison(
  baseline: HandoffReportCompatible,
  current: HandoffReportCompatible,
  includeInventory = false,
  changes = gapChanges(baseline, current)
): string {
  const { added, noLongerReported, changed } = changes;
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
