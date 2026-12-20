import { lstatSync, readdirSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { FINDING_IDS } from "./types.js";
import type { AuditFinding } from "./types.js";

const PYTHON_PROJECT_MARKERS = new Set([
  "pyproject.toml",
  "setup.py",
  "setup.cfg",
  "requirements.txt",
  "pipfile",
  "pipfile.lock",
  "poetry.lock",
  "uv.lock",
  "pdm.lock",
  "tox.ini",
  "pytest.ini",
  ".python-version",
  "environment.yml",
  "environment.yaml"
]);

function isRegularFile(entry: { name: string; isFile(): boolean }): boolean {
  return entry.isFile();
}

function hasPythonTestFile(directory: string): boolean {
  try {
    const metadata = lstatSync(directory);
    if (!metadata.isDirectory()) return false;
    return readdirSync(directory, { withFileTypes: true }).some((entry) =>
      isRegularFile(entry) && /^(?:test_.*|.*_test)\.py$/i.test(entry.name)
    );
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT") return false;
    // An unreadable test directory is unknown, not proof that tests are absent.
    return true;
  }
}

/**
 * Detects conventional Python test files without parsing or executing project code.
 * Only root files and direct children of root test/ and tests/ directories are inspected.
 */
export function inspectPythonContinuity(root: string): AuditFinding[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }

  const regularFiles = entries.filter(isRegularFile).map((entry) => entry.name);
  const projectMarkers = regularFiles.filter((name) =>
    PYTHON_PROJECT_MARKERS.has(name.toLowerCase())
  );
  const rootPythonFiles = regularFiles.filter((name) => name.toLowerCase().endsWith(".py"));
  const isPythonProject = projectMarkers.length > 0 || rootPythonFiles.length > 0;

  if (!isPythonProject) return [];

  const rootTestFiles = rootPythonFiles.filter((name) =>
    /^(?:test_.*|.*_test)\.py$/i.test(name)
  );
  const testDirectoryHasFiles = ["tests", "test"].some((name) =>
    hasPythonTestFile(join(root, name))
  );

  if (rootTestFiles.length > 0 || testDirectoryHasFiles) return [];

  const evidenceParts = [
    projectMarkers.length > 0
      ? `Python project marker(s): ${projectMarkers.sort().join(", ")}.`
      : `Python source file(s) at repository root: ${rootPythonFiles.sort().join(", ")}.`,
    "No conventional test_*.py or *_test.py files were found at the root or as direct files in root test/ or tests/ directories."
  ];

  return [{
    id: FINDING_IDS.pythonTestsNotDetected,
    severity: "low",
    title: "Python test files were not detected",
    evidence: evidenceParts.join(" "),
    recommendation: "Add discoverable Python tests (for example, test_*.py under tests/) or document the project's alternative test location and command."
  }];
}
