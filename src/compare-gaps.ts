import type { HandoffGap } from "./handoff-types.js";

const comparableFields = ["severity", "title", "evidence", "recommendation"] as const;

/** Compare validated gaps with unique IDs in deterministic ID order. */
export function compareGaps(baseline: readonly HandoffGap[], current: readonly HandoffGap[]) {
  const before = new Map(baseline.map((gap) => [gap.id, gap]));
  const after = new Map(current.map((gap) => [gap.id, gap]));
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort();
  const added: HandoffGap[] = [];
  const noLongerReported: HandoffGap[] = [];
  const changed: { before: HandoffGap; after: HandoffGap; fields: (typeof comparableFields)[number][] }[] = [];

  for (const id of ids) {
    const oldGap = before.get(id);
    const newGap = after.get(id);

    if (newGap !== undefined && oldGap === undefined) {
      added.push(newGap);
    } else if (oldGap !== undefined && newGap === undefined) {
      noLongerReported.push(oldGap);
    } else if (oldGap !== undefined && newGap !== undefined) {
      const fields = comparableFields.filter((field) => oldGap[field] !== newGap[field]);
      if (fields.length > 0) {
        changed.push({ before: oldGap, after: newGap, fields });
      }
    }
  }
  return { added, noLongerReported, changed };
}
