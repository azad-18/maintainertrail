import { compareGaps } from "../../../src/compare-gaps";
import type { RelayDocument } from "./report";

export function compareReports(baseline: RelayDocument, current: RelayDocument) {
  function gaps(report: RelayDocument) {
    if (report.kind !== "handoff" || report.schemaVersion === "1.0" || !report.gaps) {
      throw new Error("Comparison requires two handoff reports with schema 2.0 or 2.1.");
    }
    return report.gaps;
  }
  return compareGaps(gaps(baseline), gaps(current));
}
