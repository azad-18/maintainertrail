import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { runCli } from "./cli-runner.js";
import { buildHandoffReport } from "./handoff.js";
import { renderHandoffComparison } from "./handoff-compare.js";
import { createHandoffPackage } from "./handoff-package.js";
import type { HandoffGap } from "./handoff-types.js";

const workspaces: string[] = [];

function makeWorkspace(): string {
  const workspace = mkdtempSync(join(tmpdir(), "relay-compare-test-"));
  workspaces.push(workspace);
  return workspace;
}

function makePackage(workspace: string, name: string, files: Record<string, string> = {}): string {
  const repository = join(workspace, name);
  const output = join(workspace, name + "-package");
  mkdirSync(repository);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    writeFileSync(join(repository, file), content);
  }
  createHandoffPackage(repository, output);
  return output;
}

function invoke(args: string[]) {
  const logs: string[] = [];
  const errors: string[] = [];
  const code = runCli(["handoff", "compare", ...args], {
    log: (message) => { logs.push(message); },
    error: (message) => { errors.push(message); }
  });
  return { code, logs, errors };
}

afterEach(() => {
  for (const workspace of workspaces.splice(0)) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

it("compares generated packages and shows new and no-longer-reported gaps without local target paths", () => {
  const workspace = makeWorkspace();
  const baseline = makePackage(workspace, "previous");
  const current = makePackage(workspace, "latest", {
    "README.md": "# Sample\n",
    "pyproject.toml": '[project]\nname = "sample"\n'
  });
  const result = invoke([baseline, current]);
  expect(result.code).toBe(0);
  expect(result.errors).toEqual([]);
  const text = result.logs.join("\n");
  expect(text).toContain("New gaps: 1\n- python.tests-not-detected [low]");
  expect(text).toMatch(/No longer reported: 1\n- docs\.readme \[/);
  expect(text).toContain("Changed gaps: 0");
  expect(text).not.toContain(workspace);
});

it("reports a changed evidence field without printing the evidence", () => {
  const workspace = makeWorkspace();
  const baseline = makePackage(workspace, "previous", { "requirements.txt": "" });
  const current = makePackage(workspace, "latest", { "pyproject.toml": "" });
  const result = invoke([baseline, current]);
  expect(result.code).toBe(0);
  expect(result.logs.join("\n")).toContain(
    "Changed gaps: 1\n- python.tests-not-detected [low]: evidence"
  );
  expect(result.logs.join("\n")).not.toContain("pyproject.toml");
});

it("reports no differences when the verified package is unchanged", () => {
  const workspace = makeWorkspace();
  const before = makePackage(workspace, "previous");
  const after = makePackage(workspace, "latest");
  const result = invoke([before, after]);
  expect(result.code).toBe(0);
  expect(result.logs).toEqual([
    "RELAY handoff comparison:\nNew gaps: 0\nNo longer reported: 0\nChanged gaps: 0"
  ]);
});

it("fails without a comparison if either package does not verify", () => {
  const workspace = makeWorkspace();
  const good = makePackage(workspace, "good");
  const incomplete = join(workspace, "incomplete");
  mkdirSync(incomplete);
  for (const [baseline, current, label] of [
    [incomplete, good, "Baseline"],
    [good, incomplete, "Current"]
  ] as const) {
    const result = invoke([baseline, current]);
    expect(invoke([baseline, current, "--inventory"])).toEqual(result);
    expect(result.code).toBe(2);
    expect(result.logs).toEqual([]);
    expect(result.errors[0]).toMatch(new RegExp("^" + label + " package: "));
  }
});

it.each([[], ["one"], ["one", "two", "three"], ["one", "two", "--json"]])(
  "rejects invalid input %j",
  (...args) => {
    const result = invoke(args);
    expect(result.code).toBe(2);
    expect(result.errors[0]).toContain("exactly two package directories");
  }
);

it("rejects 1.0 gap comparisons but accepts 2.0 compared with 2.1", () => {
  const current = buildHandoffReport(makeWorkspace());
  expect(() => renderHandoffComparison({ ...current, schemaVersion: "1.0" }, current))
    .toThrow("Baseline handoff report uses schema 1.0");
  expect(() => renderHandoffComparison(current, { ...current, schemaVersion: "1.0" }))
    .toThrow("Current handoff report uses schema 1.0");
  expect(renderHandoffComparison({ ...current, schemaVersion: "2.0" }, current))
    .toContain("Changed gaps: 0");
});

it("sorts IDs, reports severity transitions, and ignores array order", () => {
  const report = buildHandoffReport(makeWorkspace());
  const gap = (id: string): HandoffGap => ({
    id, severity: "low", title: "Sample", evidence: "Evidence", recommendation: "Recommendation"
  });
  const baseline = { ...report, gaps: [gap("sample.second"), gap("sample.first")] };
  const reordered = { ...report, gaps: [...baseline.gaps].reverse() };
  expect(renderHandoffComparison(baseline, reordered)).toContain("Changed gaps: 0");
  const current = { ...report, gaps: [
    { ...gap("sample.second"), title: "Updated" },
    { ...gap("sample.first"), severity: "high" as const }
  ] };
  expect(renderHandoffComparison(baseline, current)).toContain(
    "Changed gaps: 2\n- sample.first [low -> high]: severity\n- sample.second [low]: title"
  );
});

it("appends sorted operational changes only on request", () => {
  const root = makeWorkspace();
  const before = makePackage(root, "before", {
    ".github/workflows/old.yml": "", "CODEOWNERS": "", "SECURITY.md": ""
  });
  const after = makePackage(root, "after", {
    ".github/workflows/z.yml": "", ".github/workflows/a.yaml": "",
    "docs/CODEOWNERS": "", "README.md": ""
  });
  const plain = invoke([before, after]);
  const result = invoke([before, after, "--inventory"]);
  expect(result.code).toBe(0);
  expect(plain.logs.join("")).not.toContain("Operational inventory");
  expect(result.logs).toEqual([[
    plain.logs[0], "", "Operational inventory changes:",
    '- Workflow added: ".github/workflows/a.yaml"',
    '- Workflow added: ".github/workflows/z.yml"',
    '- Workflow removed: ".github/workflows/old.yml"',
    "- CODEOWNERS: present · CODEOWNERS -> present · docs/CODEOWNERS",
    "- README: missing -> present",
    "- SECURITY: present -> missing"
  ].join("\n")]);
  expect(result.logs[0]).not.toContain(root);
  expect(invoke(["--inventory", "--", before, after])).toEqual(result);
});

it("does not treat unreadable inventories as removals or hide other status changes", () => {
  const report = buildHandoffReport(makeWorkspace());
  report.operations = { workflowsDirectory: "available", workflows: [".github/workflows/ci.yml"] };
  const unknown = buildHandoffReport(makeWorkspace());
  unknown.operations = { workflowsDirectory: "unreadable", workflows: [] };
  unknown.maintainers.codeownersStatus = "unreadable";
  unknown.continuity.documents.readme = "unreadable";
  const text = renderHandoffComparison(report, unknown, true);
  expect(text).toContain("Workflow changes: unknown");
  expect(text).toContain("CODEOWNERS: missing -> unreadable");
  expect(text).toContain("README: missing -> unreadable");
  expect(text).not.toContain("Workflow removed");
  expect(renderHandoffComparison(unknown, report, true)).not.toContain("Workflow added");
});

it("keeps absolute inventory paths out of CLI output", () => {
  const root = makeWorkspace();
  const before = buildHandoffReport(root);
  const after = buildHandoffReport(root);
  after.operations = { workflowsDirectory: "available", workflows: [join(root, "ci.yml")] };
  after.maintainers = { codeownersStatus: "present", codeownersPath: join(root, "CODEOWNERS") };
  const text = renderHandoffComparison(before, after, true);
  expect(text).toContain("Workflow changes: unknown");
  expect(text).toContain("CODEOWNERS: missing -> present · path unavailable");
  expect(text).not.toContain(root);
});

it.each([
  ["--inventory", "--inventory"], ["--inventory", "--json"], ["--inventory=true"], ["--", "--inventory"]
])("rejects invalid inventory arguments %j", (...args) => {
  const result = invoke(["one", "two", ...args]);
  expect(result.code).toBe(2);
  expect(result.errors[0]).toContain("exactly two package directories");
});
