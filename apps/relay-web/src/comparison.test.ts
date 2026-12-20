import { expect, it } from "vitest";
import { compareGaps } from "../../../src/compare-gaps";
import { comparisonMarkdown, countChanges, filterChanges } from "./comparison";
import type { HandoffGapView } from "./report";

const before: HandoffGapView = {
  id: "docs.readme", severity: "high", title: "Private title",
  evidence: "/private/path", recommendation: "Private advice"
};
const after: HandoffGapView = { ...before, severity: "low", evidence: "New signal" };
const removed = { ...before, id: "old" };
const added = { ...after, id: "new" };
const changes = compareGaps([before, removed], [after, added]);

it.each(["high", "low"] as const)("keeps severity transitions under %s", severity => {
  const result = filterChanges(changes, severity, "");
  expect(result.changed).toEqual(changes.changed);
  expect(result.added).toEqual(severity === "low" ? [added] : []);
  expect(result.noLongerReported).toEqual(severity === "high" ? [removed] : []);
  expect(countChanges(result)).toBe(2);
});

it.each([" docs.README ", "/private/path", "NEW signal", "evidence", "Private advice", "Private title"])(
  "searches both versions and field names for %s", term => {
    expect(filterChanges(changes, "high", term).changed).toEqual(changes.changed);
  }
);

it("distinguishes an empty selection from an unchanged comparison and resets without data loss", () => {
  expect(countChanges(filterChanges(changes, "medium", "docs"))).toBe(0);
  expect(countChanges(filterChanges(changes, "all", "absent"))).toBe(0);
  expect(countChanges(changes)).toBe(3);
  expect(filterChanges(changes, "all", "  ")).toEqual(changes);
  expect(countChanges(compareGaps([before], [before]))).toBe(0);
});

it("exports only IDs, severities and changed field names from reports", () => {
  const markdown = comparisonMarkdown(changes);
  expect(markdown).toContain("New gaps (1)\n\n- `new` (low)");
  expect(markdown).toContain("No longer reported (1)\n\n- `old` (high)");
  expect(markdown).toContain("Changed gaps (1)\n\n- `docs.readme` (high → low) — severity, evidence");
  expect(markdown).not.toMatch(/private|new signal/i);
});
