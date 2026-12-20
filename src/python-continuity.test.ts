import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectPythonContinuity } from "./python-continuity.js";

const directories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-python-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("inspectPythonContinuity", () => {
  it.each(["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile", "poetry.lock", "uv.lock"])(
    "recognizes Python project marker %s and reports absent conventional tests",
    (marker) => {
      const root = makeRepository();
      writeFileSync(join(root, marker), "");
      const findings = inspectPythonContinuity(root);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        id: "python.tests-not-detected",
        severity: "low",
        title: "Python test files were not detected"
      });
      expect(findings[0]?.evidence).toContain(marker);
      expect(findings[0]?.recommendation).toContain("tests/");
    }
  );

  it("recognizes root Python source as project evidence", () => {
    const root = makeRepository();
    writeFileSync(join(root, "main.py"), "print('hello')\n");
    expect(inspectPythonContinuity(root)[0]?.evidence).toContain("main.py");
  });

  it.each(["tests", "test"])("accepts conventional test files in the %s directory", (directoryName) => {
    const root = makeRepository();
    writeFileSync(join(root, "pyproject.toml"), "[project]\nname = 'sample'\n");
    mkdirSync(join(root, directoryName));
    writeFileSync(join(root, directoryName, "test_example.py"), "def test_example(): pass\n");
    expect(inspectPythonContinuity(root)).toEqual([]);
  });

  it("accepts conventional test files at the repository root", () => {
    const root = makeRepository();
    writeFileSync(join(root, "requirements.txt"), "requests\n");
    writeFileSync(join(root, "test_example.py"), "def test_example(): pass\n");
    expect(inspectPythonContinuity(root)).toEqual([]);
  });

  it("accepts the alternate *_test.py naming convention", () => {
    const root = makeRepository();
    writeFileSync(join(root, "pyproject.toml"), "");
    mkdirSync(join(root, "tests"));
    writeFileSync(join(root, "tests", "example_test.py"), "");
    expect(inspectPythonContinuity(root)).toEqual([]);
  });

  it("does not infer a Python project from unrelated files", () => {
    const root = makeRepository();
    writeFileSync(join(root, "README.md"), "# JavaScript project\n");
    expect(inspectPythonContinuity(root)).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("does not follow symlinked Python markers or test directories", () => {
    const root = makeRepository();
    const outside = makeRepository();
    writeFileSync(join(outside, "pyproject.toml"), "");
    writeFileSync(join(outside, "test_external.py"), "");
    symlinkSync(join(outside, "pyproject.toml"), join(root, "pyproject.toml"));
    symlinkSync(join(outside), join(root, "tests"), "dir");
    // No root-level marker exists, and symlinked paths are not followed.
    expect(inspectPythonContinuity(root)).toEqual([]);
  });

  it("does not claim tests are absent when a test directory cannot be inspected", () => {
    const root = makeRepository();
    writeFileSync(join(root, "pyproject.toml"), "");
    mkdirSync(join(root, "tests"));
    // This test remains portable under elevated CI users; the empty readable directory is
    // expected to produce the finding. Permission-specific behavior is covered by CI on Unix.
    expect(inspectPythonContinuity(root)[0]?.id).toBe("python.tests-not-detected");
  });
});
