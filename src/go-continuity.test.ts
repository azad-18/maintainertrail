import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { inspectGoContinuity } from "./go-continuity.js";
import { auditRepository, buildHandoffReport, FINDING_IDS } from "./index.js";

const roots: string[] = [];

function fixture(...files: string[]) {
  const root = mkdtempSync(join(tmpdir(), "relay-go-"));
  roots.push(root);
  for (const file of files) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "");
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("reports the same low-severity root gap in audit and handoff even with nested tests", () => {
  const root = fixture("go.mod", "main.go", "pkg/main_test.go");
  const id = FINDING_IDS.goRootTestsNotDetected;
  const audit = auditRepository(root);
  const gap = audit.findings.find(item => item.id === id);
  expect(gap).toMatchObject({ id, severity: "low", evidence: expect.stringContaining("no regular *_test.go file there") });
  expect(buildHandoffReport(root).gaps).toContainEqual(gap);

  writeFileSync(join(root, "main_test.go"), "");
  expect(auditRepository(root).findings.some(item => item.id === id)).toBe(false);
  expect(buildHandoffReport(root).gaps.some(item => item.id === id)).toBe(false);
});

it.each([
  ["README.md", "LICENSE"],
  ["go.work", "main.go"],
  ["go.mod", "cmd/tool/main.go"],
  ["go.mod", "main_test.go"],
  ["go.mod", ".ignored.go", "_ignored.go"],
  ["go.mod", "main.go", "other_test.go"],
  ["go.mod", "main.go", "other_TEST.GO"],
  ["go.mod", "main.go", "other_test.go/child"],
  ["go.mod", "main.go", "other.go/child"],
  ["go.mod/child", "main.go"]
])("skips ineligible or ambiguous layouts (%s, %s)", (...files) => {
  expect(inspectGoContinuity(fixture(...files))).toEqual([]);
});

it.skipIf(process.platform === "win32").each(["go.mod", "extra.go", "main_test.go"])(
  "suppresses uncertain Go symlink %s", name => {
    const root = fixture("main.go");
    if (name !== "go.mod") writeFileSync(join(root, "go.mod"), "");
    symlinkSync(join(root, "main.go"), join(root, name));
    expect(inspectGoContinuity(root)).toEqual([]);
  }
);

it("treats a vanished root as unknown", () => {
  expect(inspectGoContinuity(join(fixture(), "missing"))).toEqual([]);
});
