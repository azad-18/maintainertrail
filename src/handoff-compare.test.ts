import { createHash } from "node:crypto";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { runCli } from "./cli-runner.js";
import { buildHandoffReport } from "./handoff.js";
import { handoffComparisonJson, renderHandoffComparison } from "./handoff-compare.js";
import { createHandoffPackage } from "./handoff-package.js";
import type { HandoffGap, HandoffReport } from "./handoff-types.js";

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

it.each([[], ["one"], ["one", "two", "three"], ["one", "two", "--", "--inventory"]])(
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
  ["--inventory", "--inventory"], ["--inventory", "--unknown"], ["--inventory=true"], ["--unknown"]
])("rejects invalid comparison options %j", (...args) => {
  const result = invoke(["one", "two", ...args]);
  expect(result.code).toBe(2);
  expect(result.errors).toEqual(["Error: unknown or duplicate comparison option."]);
  expect(result.logs).toHaveLength(1);
  const json = invoke(["one", "two", ...args, "--json"]);
  expect(json).toEqual({ ...result, logs: [] });
});

it("prints one comparison JSON value and only includes inventory on request", () => {
  const root = makeWorkspace();
  const before = makePackage(root, "before", { ".github/workflows/old.yml": "" });
  const after = makePackage(root, "after", {
    ".github/workflows/new.yml": "", "README.md": "", "CODEOWNERS": "", "pyproject.toml": ""
  });
  const plain = invoke([before, after, "--json"]);
  expect(plain.code).toBe(0);
  expect(plain.errors).toEqual([]);
  expect(plain.logs).toHaveLength(1);
  expect(plain.logs[0]).not.toContain(root);
  const comparison = JSON.parse(plain.logs[0]!);
  expect(comparison).toEqual({
    kind: "handoff-comparison", schemaVersion: "1.0",
    counts: { added: 1, noLongerReported: 2, changed: 0 },
    added: [{ id: "python.tests-not-detected", severity: "low" }],
    noLongerReported: [
      { id: "docs.readme", severity: "high" },
      { id: "maintainers.codeowners-missing", severity: "medium" }
    ],
    changed: []
  });
  const both = invoke([before, after, "--json", "--inventory"]);
  expect(both).toEqual(invoke(["--inventory", "--json", "--", before, after]));
  expect(JSON.parse(both.logs[0]!)).toEqual({
    ...comparison,
    inventory: {
      workflows: { status: "known", added: [".github/workflows/new.yml"], removed: [".github/workflows/old.yml"] },
      codeowners: { before: { status: "missing", path: null }, after: { status: "present", path: "CODEOWNERS" } },
      documents: [
        { name: "readme", before: "missing", after: "present" },
        ...["contributing", "security", "changelog"].map(name => ({ name, before: "missing", after: "missing" }))
      ]
    }
  });
});

it("emits sorted severity transitions and changed field names without finding text", () => {
  const report = buildHandoffReport(makeWorkspace());
  const gap: HandoffGap = { id: "z", severity: "low", title: "Private", evidence: "Private", recommendation: "Private" };
  const before = { ...report, gaps: [gap, { ...gap, id: "a" }] };
  const after = { ...report, gaps: [
    { ...gap, evidence: "https://user:password@example.invalid", recommendation: "Private update" },
    { ...gap, id: "a", severity: "high" as const, title: "Private update" }
  ] };
  const result = handoffComparisonJson(before, after);
  expect(result.counts).toEqual({ added: 0, noLongerReported: 0, changed: 2 });
  expect(result.changed).toEqual([
    { id: "a", beforeSeverity: "low", afterSeverity: "high", fields: ["severity", "title"] },
    { id: "z", beforeSeverity: "low", afterSeverity: "low", fields: ["evidence", "recommendation"] }
  ]);
  expect(JSON.stringify(result)).not.toMatch(/Private|password/);
  expect(() => handoffComparisonJson({ ...report, schemaVersion: "1.0" }, after)).toThrow("schema 1.0");
});

it("distinguishes unchanged, unreadable and unsafe inventory data", () => {
  const report = buildHandoffReport(makeWorkspace());
  expect(handoffComparisonJson(report, report, true).inventory?.workflows)
    .toEqual({ status: "known", added: [], removed: [] });
  const current = buildHandoffReport(makeWorkspace());
  current.operations.workflowsDirectory = "unreadable";
  current.maintainers.codeownersStatus = "unreadable";
  current.continuity.documents.security = "unreadable";
  const unknown = handoffComparisonJson(report, current, true).inventory!;
  expect(unknown.workflows).toEqual({ status: "unknown" });
  expect(unknown.codeowners.after).toEqual({ status: "unreadable", path: null });
  expect(unknown.documents[2]?.after).toBe("unreadable");
  current.maintainers = { codeownersStatus: "present", codeownersPath: "/private/CODEOWNERS" };
  for (const path of ["/private/ci.yml", ".github/workflows/user:password@host.yml", ".github/workflows/bad\nname.yml"]) {
    current.operations = { workflowsDirectory: "available", workflows: [path] };
    const result = handoffComparisonJson(report, current, true);
    expect(result.inventory?.workflows).toEqual({ status: "unknown" });
    expect(result.inventory?.codeowners.after.path).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/private|password/);
  }
});

it.each([
  ["--json"], ["one", "two", "--json", "--json"], ["--json", "one", "two", "--bogus"],
  ["one", "--json", "two", "--inventory", "--inventory"], ["one", "two", "--json", "--", "--inventory"]
])("rejects invalid JSON comparison arguments with empty stdout %j", (...args) => {
  const result = invoke(args);
  expect(result.code).toBe(2);
  expect(result.logs).toEqual([]);
  expect(result.errors).toHaveLength(1);
});

it("reports the failing package on stderr without exposing paths or partial JSON", () => {
  const root = makeWorkspace();
  const good = makePackage(root, "good");
  const bad = makePackage(root, "bad");
  writeFileSync(join(bad, "handoff.json"), "invalid");
  for (const [before, after, label] of [[bad, good, "Baseline"], [good, bad, "Current"]] as const) {
    expect(invoke([before, after, "--json", "--inventory"])).toEqual({
      code: 2, logs: [], errors: [label + " package: verification failed."]
    });
  }
});

// Model two producer versions reporting the same ID at different severities.
// Rebuild both artifacts and their manifest so the real verifier runs in every case.
function snapshot(root: string, name: string, severity: HandoffGap["severity"], unreadable = false) {
  const directory = makePackage(root, name);
  const report = JSON.parse(readFileSync(join(directory, "handoff.json"), "utf8")) as HandoffReport;
  report.gaps = [{ id: "docs.readme", severity, title: name, evidence: name, recommendation: name }];
  report.gapSummary = { total: 1, low: 0, medium: 0, high: 0 };
  report.gapSummary[severity] = 1;
  if (unreadable) report.operations.workflowsDirectory = "unreadable";
  const manifestPath = join(directory, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    files: Array<{ path: string; sha256: string }>;
  };
  for (const entry of manifest.files) {
    const content = entry.path === "handoff.json" ? JSON.stringify(report) : renderHandoffMarkdown(report);
    writeFileSync(join(directory, entry.path), content);
    entry.sha256 = createHash("sha256").update(content).digest("hex");
  }
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return directory;
}

it.each([
  ["low", "medium", "medium", 1],
  ["low", "medium", "high", 0],
  ["medium", "high", "low", 1],
  ["medium", "high", "high", 1],
  ["high", "medium", "low", 0],
  ["high", "high", "low", 0]
] as const)("gates %s to %s at %s while preserving JSON", (from, to, threshold, code) => {
  const root = makeWorkspace();
  const before = snapshot(root, "before", from);
  const after = snapshot(root, "after", to, true);
  const normal = invoke([before, after, "--inventory", "--json"]);
  const result = invoke(["--json", "--fail-on-regression", threshold, "--inventory", "--", before, after]);
  expect(normal.code).toBe(0);
  expect(result).toEqual({ code, logs: normal.logs, errors: [] });
  const json = JSON.parse(result.logs[0]!);
  expect(json.inventory.workflows).toEqual({ status: "unknown" });
  expect(json.changed[0]).toMatchObject({ beforeSeverity: from, afterSeverity: to });
});

it("gates only new gaps at or above the threshold and keeps the text output", () => {
  const root = makeWorkspace();
  const before = makePackage(root, "before");
  const after = makePackage(root, "after", { "pyproject.toml": "" });
  const plain = invoke([before, after]);
  expect(plain.code).toBe(0);
  expect(invoke([before, after, "--fail-on-regression", "low"])).toEqual({ ...plain, code: 1 });
  expect(invoke([before, after, "--fail-on-regression", "medium"])).toEqual(plain);
  expect(invoke([after, before, "--fail-on-regression", "low"]).code).toBe(0);
  expect(invoke([before, before, "--fail-on-regression", "low"]).code).toBe(0);
});

it.each([[], ["critical"], ["--help"], ["HIGH"], ["--inventory"], ["--", "low"], ["low", "--fail-on-regression", "high"]])(
  "rejects invalid regression thresholds %j", (...values) => {
    const result = invoke(["--json", "before", "after", "--fail-on-regression", ...values]);
    expect(result.code).toBe(2);
    expect(result.logs).toEqual([]);
    expect(result.errors[0]).toContain("--fail-on-regression");
  }
);

it("keeps verification failures distinct from a regression", () => {
  const root = makeWorkspace();
  const pkg = makePackage(root, "good");
  writeFileSync(join(pkg, "handoff.json"), "invalid");
  expect(invoke([pkg, pkg, "--fail-on-regression", "low", "--json"])).toEqual({
    code: 2, logs: [], errors: ["Baseline package: verification failed."]
  });
});
