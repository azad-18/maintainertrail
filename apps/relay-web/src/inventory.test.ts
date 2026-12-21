import { expect, it } from "vitest";
import { compareInventory } from "../../../src/compare-inventory";

const snapshot = {
  operations: { workflowsDirectory: "available", workflows: [".github/workflows/ci.yml"] },
  maintainers: { codeownersStatus: "present", codeownersPath: "CODEOWNERS" },
  continuity: {
    documents: { readme: "present", contributing: "missing", security: "missing", changelog: "present" },
    licensePath: null, licenseDirectory: "missing"
  }
};

function inventory(workflowsDirectory: string, ...workflows: string[]) {
  return { ...snapshot, operations: { workflowsDirectory, workflows } };
}

it("sorts and deduplicates workflow changes in both directions", () => {
  const current = inventory("available", ".github/workflows/z.yaml", ".github/workflows/a.yml", ".github/workflows/z.yaml");
  const added = [".github/workflows/a.yml", ".github/workflows/z.yaml"];
  const removed = snapshot.operations.workflows;
  expect(compareInventory(snapshot, current).workflows).toEqual({ added, removed });
  expect(compareInventory(current, snapshot).workflows).toEqual({ added: removed, removed: added });
  expect(compareInventory(current, current)).toEqual({ workflows: { added: [], removed: [] }, transitions: [] });
});

it("compares known missing directories as empty", () => {
  const missing = inventory("missing");
  expect(compareInventory(snapshot, missing).workflows?.removed).toEqual(snapshot.operations.workflows);
  expect(compareInventory(missing, snapshot).workflows?.added).toEqual(snapshot.operations.workflows);
});

it.each(["unreadable", "not-directory", "unknown"])("suppresses workflow deltas for %s on either side", status => {
  const other = { ...inventory(status), maintainers: { codeownersStatus: "missing", codeownersPath: null } };
  expect(compareInventory(snapshot, other)).toEqual({
    workflows: null, transitions: [{ label: "CODEOWNERS", before: "present · CODEOWNERS", after: "missing" }]
  });
  expect(compareInventory(other, snapshot).workflows).toBeNull();
});

it("preserves stable document order and records ownership moves and uncertain statuses", () => {
  const current = {
    ...snapshot,
    maintainers: { codeownersStatus: "present", codeownersPath: "docs/CODEOWNERS" },
    continuity: { ...snapshot.continuity, documents: {
      changelog: "missing", security: "unreadable", contributing: "present", readme: "not-file"
    } }
  };
  expect(compareInventory(snapshot, current).transitions).toEqual([
    { label: "CODEOWNERS", before: "present · CODEOWNERS", after: "present · docs/CODEOWNERS" },
    { label: "README", before: "present", after: "not-file" },
    { label: "CONTRIBUTING", before: "missing", after: "present" },
    { label: "SECURITY", before: "missing", after: "unreadable" },
    { label: "CHANGELOG", before: "present", after: "missing" }
  ]);
});

it("does not echo absolute paths or infer removals from invalid inventories", () => {
  const result = compareInventory(snapshot, {
    ...inventory("available", "/private/ci.yml"),
    maintainers: { codeownersStatus: "present", codeownersPath: "/private/CODEOWNERS" }
  });
  expect(result.workflows).toBeNull();
  expect(JSON.stringify(result)).not.toContain("/private");
});
