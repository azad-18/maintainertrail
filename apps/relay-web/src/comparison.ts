import { compareGaps } from "../../../src/compare-gaps";
import type { HandoffGapView, RelayDocument, Severity } from "./report";

export function compareReports(baseline: RelayDocument, current: RelayDocument) {
  function gaps(report: RelayDocument) {
    if (report.kind !== "handoff" || report.schemaVersion === "1.0" || !report.gaps) {
      throw new Error("Comparison requires two handoff reports with schema 2.0, 2.1 or 2.2.");
    }
    return report.gaps;
  }
  return compareGaps(gaps(baseline), gaps(current));
}

type Changes = ReturnType<typeof compareReports>;
export type SeverityFilter = Severity | "all";

export function countChanges(changes: Changes) {
  return changes.added.length + changes.changed.length + changes.noLongerReported.length;
}

export function filterChanges(changes: Changes, severity: SeverityFilter, query: string): Changes {
  const term = query.trim().toLowerCase();
  function matches(gaps: HandoffGapView[], fields: readonly string[] = []) {
    if (severity !== "all" && !gaps.some(gap => gap.severity === severity)) return false;
    const contains = (value: string) => value.toLowerCase().includes(term);
    return !term || fields.some(contains) || gaps.some(gap =>
      [gap.id, gap.title, gap.severity, gap.evidence, gap.recommendation].some(contains));
  }
  return {
    added: changes.added.filter(gap => matches([gap])),
    noLongerReported: changes.noLongerReported.filter(gap => matches([gap])),
    changed: changes.changed.filter(({ before, after, fields }) => matches([before, after], fields))
  };
}

// Only validated IDs, severity values and fixed field names leave the viewer.
export function comparisonMarkdown({ added, changed, noLongerReported }: Changes) {
  const line = (gap: HandoffGapView) => "- `" + gap.id + "` (" + gap.severity + ")";
  const section = (title: string, rows: string[]) =>
    "## " + title + " (" + rows.length + ")\n\n" + (rows.join("\n") || "None");
  return [
    "# RELAY handoff comparison",
    "Report JSON only. Package checksums were not verified. Confirm fixes separately.",
    section("New gaps", added.map(line)),
    section("No longer reported", noLongerReported.map(line)),
    section("Changed gaps", changed.map(({ before, after, fields }) =>
      "- `" + after.id + "` (" + before.severity + " → " + after.severity + ") — " + fields.join(", ")))
  ].join("\n\n") + "\n";
}
