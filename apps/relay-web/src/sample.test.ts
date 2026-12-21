import { expect, it } from "vitest";
import { compareReports } from "./comparison";
import { compareInventory } from "../../../src/compare-inventory";
import { readRelayFile } from "./report";
import { sampleFiles } from "./sample";

it("opens the fictional pair through the file reader and computes its changes", async () => {
  const [baseline, current] = await Promise.all(sampleFiles().map(readRelayFile));
  if (baseline.kind !== "handoff" || current.kind !== "handoff") throw new Error("Expected handoffs");
  const changes = compareReports(baseline, current);
  expect(changes.added.map(gap => gap.id)).toEqual(["python.tests-not-detected"]);
  expect(changes.noLongerReported.map(gap => gap.id)).toEqual(["docs.readme", "maintainers.codeowners-missing"]);
  expect(changes.changed).toEqual([]);
  const inventory = compareInventory(baseline, current);
  expect(inventory.workflows).toEqual({ added: [".github/workflows/new-ci.yml"], removed: [".github/workflows/old-ci.yml"] });
  expect(inventory.transitions.map(item => item.label)).toEqual(["CODEOWNERS", "README"]);
});
