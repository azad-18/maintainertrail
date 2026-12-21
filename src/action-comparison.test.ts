import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { runActionComparison } from "./action-comparison.js";
import { createHandoffPackage } from "./handoff-package.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "relay-action-"));
  roots.push(root);
  const workspace = join(root, "workspace");
  const runnerTemp = join(root, "runner temp");
  const source = join(root, "source");
  const current = join(runnerTemp, "current");
  const baseline = join(runnerTemp, "previous snapshot");
  for (const path of [workspace, runnerTemp, source]) mkdirSync(path);
  writeFileSync(join(source, "CONTRIBUTING.md"), "Guide");
  createHandoffPackage(source, baseline);
  createHandoffPackage(workspace, current);

  function compare(path: string, threshold = "") {
    const logs: string[] = [];
    const errors: string[] = [];
    const code = runActionComparison({ workspace, runnerTemp, baseline: path, current, threshold }, {
      log: line => logs.push(line), error: line => errors.push(line)
    });
    return { code, logs, errors };
  }
  return { root, source, workspace, baseline, compare };
}

it("retains the same comparison JSON across reporting, pass and regression outcomes", () => {
  const { compare, baseline } = fixture();
  const result = compare(baseline);
  expect(result.code).toBe(0);
  expect(result.errors).toEqual([]);
  expect(JSON.parse(result.logs.join("")).added).toEqual([{ id: "docs.contributing", severity: "medium" }]);
  expect(compare(baseline, "high")).toEqual(result);
  expect(compare(baseline, "medium")).toEqual({ ...result, code: 1 });
});

it("accepts a workspace-relative unchanged package and rejects tampering", () => {
  const { workspace, compare } = fixture();
  const path = join(workspace, "saved handoff");
  const source = join(workspace, "empty");
  mkdirSync(source);
  createHandoffPackage(source, path);
  const result = compare("saved handoff", "low");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.logs.join("")).counts).toEqual({ added: 0, changed: 0, noLongerReported: 0 });
  writeFileSync(join(path, "handoff.md"), "invalid");
  expect(compare(path)).toEqual({ code: 2, logs: [], errors: ["Baseline package: verification failed."] });
});

it("rejects unsupported thresholds and paths outside the two runner roots", () => {
  const { root, source, compare, baseline } = fixture();
  const outside = join(root, "workspace-other");
  createHandoffPackage(source, outside);
  for (const path of [outside, "../workspace-other", "https://example.invalid/package", "file:///package", "", "missing"]) {
    const result = compare(path);
    expect(result.code).toBe(2);
    expect(result.logs).toEqual([]);
    expect(result.errors[0]).toContain("baseline-package");
  }
  expect(compare(baseline, "invalid").code).toBe(2);
});

it.skipIf(process.platform === "win32")("rejects symlinked baseline ancestors and directories", () => {
  const { workspace, root, baseline, compare } = fixture();
  symlinkSync(baseline, join(workspace, "linked"));
  symlinkSync(root, join(workspace, "parent"));
  expect(compare("linked").code).toBe(2);
  expect(compare("parent/runner temp/previous snapshot").code).toBe(2);
});
