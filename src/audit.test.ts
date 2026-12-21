import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditRepository } from "./audit.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("auditRepository", () => {
  it("reports missing continuity documentation and workflows", () => {
    const directory = makeRepository();
    const report = auditRepository(directory);

    expect(report.findings.map((finding) => finding.id)).toContain("docs.readme");
    expect(report.findings.map((finding) => finding.id)).toContain("docs.contributing");
    expect(report.findings.map((finding) => finding.id)).toContain("github.actions-missing");
    expect(report.findings.map((finding) => finding.id)).toContain("maintainers.codeowners-missing");
    const codeOwnersFinding = report.findings.find((finding) => finding.id === "maintainers.codeowners-missing");
    expect(codeOwnersFinding?.evidence).toContain(".github/CODEOWNERS, CODEOWNERS, or docs/CODEOWNERS");
    expect(report.findings.find((finding) => finding.id === "docs.readme")?.evidence)
      .toContain("Expected root file was not found: README.md");
    const licenseFinding = report.findings.find((finding) => finding.id === "license.missing");
    expect(licenseFinding).toBeDefined();
    expect(licenseFinding?.severity).toBe("high");
    expect(licenseFinding?.evidence).toContain("LICENSE");
    expect(licenseFinding?.recommendation).toContain("Add a root license file");
    expect(report.summary.total).toBe(report.findings.length);
  });

  it("describes the root changelog check without claiming release notes are missing", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, "docs"));
    writeFileSync(join(directory, "docs", "changelog.mdx"), "# Release notes");

    const finding = auditRepository(directory).findings.find((item) => item.id === "docs.changelog");

    expect(finding).toMatchObject({
      title: "No root CHANGELOG.md found",
      severity: "low",
      evidence: "Expected root file was not found: CHANGELOG.md"
    });
    expect(finding?.recommendation).toContain("If release notes already live elsewhere");
  });

  it.each([
    ["README.md", "docs.readme"],
    ["CONTRIBUTING.md", "docs.contributing"],
    ["SECURITY.md", "docs.security"],
    ["CHANGELOG.md", "docs.changelog"]
  ])("reports %s as a non-file path when it is a directory", (filename, findingId) => {
    const directory = makeRepository();
    mkdirSync(join(directory, filename));

    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === findingId);

    expect(finding).toBeDefined();
    expect(finding?.title).toContain("not a regular file");
    expect(finding?.evidence).toContain(`Expected a regular root file but found a non-file path: ${filename}`);
    expect(finding?.evidence).not.toContain("was not found");
  });

  it.each([
    ".github/CODEOWNERS",
    "CODEOWNERS",
    "docs/CODEOWNERS"
  ])("accepts CODEOWNERS in the supported location %s", (relativePath) => {
    const directory = makeRepository();
    const codeOwnersPath = join(directory, relativePath);
    mkdirSync(dirname(codeOwnersPath), { recursive: true });
    writeFileSync(codeOwnersPath, "* @maintainers\\n");

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).not.toContain("maintainers.codeowners-missing");
    expect(ids).not.toContain("maintainers.codeowners-unreadable");
  });

  it.skipIf(process.platform === "win32")(
    "does not count a symlinked CODEOWNERS file",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-codeowners-"));
      temporaryDirectories.push(externalDirectory);
      const externalFile = join(externalDirectory, "CODEOWNERS");
      writeFileSync(externalFile, "* @external\\n");
      symlinkSync(externalFile, join(directory, "CODEOWNERS"));

      const report = auditRepository(directory);
      const finding = report.findings.find((item) => item.id === "maintainers.codeowners-missing");

      expect(finding).toBeDefined();
      expect(finding?.evidence).toContain("No regular CODEOWNERS file");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not count CODEOWNERS reached through a symlinked .github directory",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-codeowners-dir-"));
      temporaryDirectories.push(externalDirectory);
      writeFileSync(join(externalDirectory, "CODEOWNERS"), "* @external\\n");
      symlinkSync(externalDirectory, join(directory, ".github"), "dir");

      const report = auditRepository(directory);
      expect(report.findings.map((finding) => finding.id)).toContain("maintainers.codeowners-missing");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not count CODEOWNERS reached through a symlinked docs directory",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-docs-codeowners-"));
      temporaryDirectories.push(externalDirectory);
      writeFileSync(join(externalDirectory, "CODEOWNERS"), "* @external\\n");
      symlinkSync(externalDirectory, join(directory, "docs"), "dir");

      const report = auditRepository(directory);
      expect(report.findings.map((finding) => finding.id)).toContain("maintainers.codeowners-missing");
    }
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports unreadable CODEOWNERS locations separately from missing ownership",
    () => {
      const directory = makeRepository();
      const githubDirectory = join(directory, ".github");
      mkdirSync(githubDirectory);
      chmodSync(githubDirectory, 0o200);

      try {
        const report = auditRepository(directory);
        const ids = report.findings.map((finding) => finding.id);
        const finding = report.findings.find((item) => item.id === "maintainers.codeowners-unreadable");

        expect(finding).toBeDefined();
        expect(finding?.severity).toBe("medium");
        expect(finding?.evidence).toContain(".github/CODEOWNERS");
        expect(ids).not.toContain("maintainers.codeowners-missing");
      } finally {
        chmodSync(githubDirectory, 0o700);
      }
    }
  );

  it.each([
    "LICENSE",
    "LICENSE.md",
    "LICENSE.txt",
    "LICENCE",
    "COPYING",
    "COPYING.LESSER",
    "UNLICENSE",
    "LICENSE-MIT",
    "LICENSE-APACHE",
    "LICENSE-APACHE-2.0",
    "LICENSE-MIT.txt"
  ])("accepts a recognized root license filename: %s", (filename) => {
    const directory = makeRepository();
    writeFileSync(join(directory, filename), "License terms");
    const report = auditRepository(directory);

    expect(report.findings.map((finding) => finding.id)).not.toContain("license.missing");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports an unreadable root directory separately from a missing license",
    () => {
      const directory = makeRepository();
      chmodSync(directory, 0o300);

      try {
        const report = auditRepository(directory);
        const ids = report.findings.map((finding) => finding.id);
        const finding = report.findings.find((item) => item.id === "license.directory-unreadable");

        expect(finding).toBeDefined();
        expect(finding?.severity).toBe("high");
        expect(finding?.evidence).toContain("Could not inspect the repository root");
        expect(ids).not.toContain("license.missing");
        expect(report.summary.total).toBe(report.findings.length);
      } finally {
        chmodSync(directory, 0o700);
      }
    }
  );

  it("does not treat a license template as a license file", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "LICENSE.template"), "Choose a license");

    const report = auditRepository(directory);

    expect(report.findings.map((finding) => finding.id)).toContain("license.missing");
  });

  it.each([
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
    ".nvmrc",
    ".node-version"
  ])("reports a missing package.json when the Node.js marker %s exists", (marker) => {
    const directory = makeRepository();
    writeFileSync(join(directory, marker), "");
    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === "node.package-json-missing");

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe("medium");
    expect(finding?.evidence).toContain(marker);
    expect(finding?.recommendation).toContain("package.json");
    expect(report.summary.high).toBeGreaterThan(0);
  });

  it("does not require package.json for a repository without Node.js evidence", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "requirements.txt"), "requests==2.32.0\n");
    writeFileSync(join(directory, "main.py"), "print('hello')\n");

    const report = auditRepository(directory);

    expect(report.findings.map((finding) => finding.id)).not.toContain("node.package-json-missing");
  });

  it("includes evidence-backed Python continuity findings in the audit report", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "pyproject.toml"), "[project]\nname = 'sample'\n");

    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === "python.tests-not-detected");

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe("low");
    expect(finding?.evidence).toContain("pyproject.toml");
    expect(report.summary.low).toBe(report.findings.filter((item) => item.severity === "low").length);
    expect(report.summary.total).toBe(report.findings.length);
  });

  it("does not report missing test and build scripts when both exist", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), JSON.stringify({
      scripts: { test: "vitest run", build: "tsc" }
    }));

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).not.toContain("node.package-json-missing");
    expect(ids).not.toContain("node.script.test");
    expect(ids).not.toContain("node.script.build");
  });

  it("reports oversized package metadata as unreadable instead of parsing it", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), " ".repeat(1024 * 1024 + 1));

    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === "node.package-json-unreadable");

    expect(finding).toBeDefined();
    expect(finding?.evidence).toContain("safely opened and read");
    expect(report.findings.map((item) => item.id)).not.toContain("node.package-json-invalid");
  });

  it("reports invalid package metadata", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), "{ invalid json");

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).toContain("node.package-json-invalid");
    expect(report.findings.map((finding) => finding.id)).not.toContain("node.package-json-missing");
  });

  it("reports a package.json directory as a non-file instead of missing metadata", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, "package.json"));

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).toContain("node.package-json-not-file");
    expect(ids).not.toContain("node.package-json-missing");
    expect(ids).not.toContain("node.package-json-invalid");
  });

  it.skipIf(process.platform === "win32")(
    "does not follow a package.json symlink outside the target repository",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-package-"));
      temporaryDirectories.push(externalDirectory);
      const externalPackage = join(externalDirectory, "package.json");

      writeFileSync(externalPackage, JSON.stringify({
        scripts: { test: "vitest run", build: "tsc" }
      }));
      symlinkSync(externalPackage, join(directory, "package.json"));

      const report = auditRepository(directory);
      const ids = report.findings.map((finding) => finding.id);
      const finding = report.findings.find((item) => item.id === "node.package-json-not-file");

      expect(finding).toBeDefined();
      expect(finding?.evidence).toContain("non-symlink file");
      expect(ids).not.toContain("node.package-json-invalid");
      expect(ids).not.toContain("node.script.test");
      expect(ids).not.toContain("node.script.build");
    }
  );

  it.skipIf(process.platform === "win32")(
    "classifies a broken package.json symlink as a non-file path",
    () => {
      const directory = makeRepository();
      symlinkSync(join(directory, "missing-target.json"), join(directory, "package.json"));

      const report = auditRepository(directory);
      const ids = report.findings.map((finding) => finding.id);

      expect(ids).toContain("node.package-json-not-file");
      expect(ids).not.toContain("node.package-json-missing");
      expect(ids).not.toContain("node.package-json-invalid");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not treat a symlinked root README as an in-repository document",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-readme-"));
      temporaryDirectories.push(externalDirectory);
      writeFileSync(join(externalDirectory, "README.md"), "# External README\\n");
      symlinkSync(join(externalDirectory, "README.md"), join(directory, "README.md"));

      const report = auditRepository(directory);
      const finding = report.findings.find((item) => item.id === "docs.readme");

      expect(finding).toBeDefined();
      expect(finding?.title).toContain("not a regular file");
      expect(finding?.evidence).toContain("non-file path: README.md");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not count workflows reached through a symlinked .github directory",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-github-"));
      temporaryDirectories.push(externalDirectory);
      const externalWorkflows = join(externalDirectory, "workflows");
      mkdirSync(externalWorkflows);
      writeFileSync(join(externalWorkflows, "ci.yml"), "name: External CI\\n");
      symlinkSync(externalDirectory, join(directory, ".github"), "dir");

      const report = auditRepository(directory);
      const finding = report.findings.find((item) => item.id === "github.actions-missing");

      expect(finding).toBeDefined();
      expect(finding?.evidence).toContain(".github path exists but is not a regular, non-symlink directory");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not count workflows reached through a symlinked workflows directory",
    () => {
      const directory = makeRepository();
      const githubDirectory = join(directory, ".github");
      mkdirSync(githubDirectory);
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-workflows-"));
      temporaryDirectories.push(externalDirectory);
      writeFileSync(join(externalDirectory, "ci.yml"), "name: External CI\\n");
      symlinkSync(externalDirectory, join(githubDirectory, "workflows"), "dir");

      const report = auditRepository(directory);
      const finding = report.findings.find((item) => item.id === "github.actions-missing");

      expect(finding).toBeDefined();
      expect(finding?.evidence).toContain(".github/workflows path exists but is not a regular, non-symlink directory");
    }
  );

  it.skipIf(process.platform === "win32")(
    "does not use a symlinked lockfile as evidence of a Node.js project",
    () => {
      const directory = makeRepository();
      const externalDirectory = mkdtempSync(join(tmpdir(), "relay-external-lockfile-"));
      temporaryDirectories.push(externalDirectory);
      writeFileSync(join(externalDirectory, "package-lock.json"), "{}");
      symlinkSync(join(externalDirectory, "package-lock.json"), join(directory, "package-lock.json"));

      const report = auditRepository(directory);

      expect(report.findings.map((finding) => finding.id)).not.toContain("node.package-json-missing");
    }
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports unreadable package metadata separately from invalid JSON",
    () => {
      const directory = makeRepository();
      const packagePath = join(directory, "package.json");
      writeFileSync(packagePath, JSON.stringify({ scripts: { test: "vitest run", build: "tsc" } }));
      chmodSync(packagePath, 0);

      const report = auditRepository(directory);
      const ids = report.findings.map((finding) => finding.id);
      const finding = report.findings.find((item) => item.id === "node.package-json-unreadable");

      expect(finding).toBeDefined();
      expect(finding?.severity).toBe("high");
      expect(finding?.evidence.length).toBeGreaterThan(0);
      expect(ids).not.toContain("node.package-json-invalid");
      expect(ids).not.toContain("node.package-json-missing");
    }
  );

  it("reports an empty GitHub Actions workflows directory", () => {
    const directory = makeRepository();
    mkdirSync(join(directory, ".github", "workflows"), { recursive: true });

    const report = auditRepository(directory);
    const finding = report.findings.find((item) => item.id === "github.actions-missing");

    expect(finding).toBeDefined();
    expect(finding?.evidence).toContain("No .yml or .yaml workflow files");
  });

  it("does not treat unrelated files as GitHub Actions workflows", () => {
    const directory = makeRepository();
    const workflowsPath = join(directory, ".github", "workflows");
    mkdirSync(workflowsPath, { recursive: true });
    writeFileSync(join(workflowsPath, "README.md"), "Workflow documentation");

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).toContain("github.actions-missing");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports a workflow directory that exists but cannot be read",
    () => {
      const directory = makeRepository();
      const workflowsPath = join(directory, ".github", "workflows");
      mkdirSync(workflowsPath, { recursive: true });
      chmodSync(workflowsPath, 0);

      try {
        const report = auditRepository(directory);
        const finding = report.findings.find((item) => item.id === "github.actions-missing");

        expect(finding).toBeDefined();
        expect(finding?.evidence).toContain("Could not read .github/workflows directory");
      } finally {
        chmodSync(workflowsPath, 0o700);
      }
    }
  );

  it.each(["ci.yml", "release.yaml"])("accepts a workflow file named %s", (filename) => {
    const directory = makeRepository();
    const workflowsPath = join(directory, ".github", "workflows");
    mkdirSync(workflowsPath, { recursive: true });
    writeFileSync(join(workflowsPath, filename), "name: CI\n");

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).not.toContain("github.actions-missing");
  });

  it("rejects a missing target directory", () => {
    expect(() => auditRepository(join(tmpdir(), "relay-directory-that-does-not-exist")))
      .toThrow("Target directory does not exist");
  });
  it("accepts root documentation filenames with case-insensitive matching", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "readme.md"), "# Project\\n");
    writeFileSync(join(directory, "contributing.md"), "# Contributing\\n");
    writeFileSync(join(directory, "security.md"), "# Security\\n");
    writeFileSync(join(directory, "changelog.md"), "# Changelog\\n");

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).not.toContain("docs.readme");
    expect(ids).not.toContain("docs.contributing");
    expect(ids).not.toContain("docs.security");
    expect(ids).not.toContain("docs.changelog");
  });

  it("accepts a BOM-prefixed package.json as valid JSON", () => {
    const directory = makeRepository();
    writeFileSync(join(directory, "package.json"), String.fromCharCode(0xfeff) + JSON.stringify({
      scripts: { test: "vitest run", build: "tsc" }
    }));

    const report = auditRepository(directory);
    const ids = report.findings.map((finding) => finding.id);

    expect(ids).not.toContain("node.package-json-invalid");
    expect(ids).not.toContain("node.script.test");
    expect(ids).not.toContain("node.script.build");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "does not let an unreadable higher-priority CODEOWNERS hide behind the root file",
    () => {
      const directory = makeRepository();
      const githubDirectory = join(directory, ".github");
      mkdirSync(githubDirectory);
      writeFileSync(join(directory, "CODEOWNERS"), "* @fallback\\n");

      chmodSync(githubDirectory, 0o200);
      try {
        const report = auditRepository(directory);
        const ids = report.findings.map((finding) => finding.id);

        expect(ids).toContain("maintainers.codeowners-unreadable");
        expect(ids).not.toContain("maintainers.codeowners-missing");
      } finally {
        chmodSync(githubDirectory, 0o700);
      }
    }
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "does not infer Node.js metadata when the repository root cannot be searched",
    () => {
      const directory = makeRepository();
      chmodSync(directory, 0o400);

      try {
        const report = auditRepository(directory);
        const ids = report.findings.map((finding) => finding.id);

        expect(ids).not.toContain("node.package-json-unreadable");
        expect(ids).not.toContain("node.package-json-missing");
      } finally {
        chmodSync(directory, 0o700);
      }
    }
  );

  it("does not recognize a bare workflow extension dotfile", () => {
    const directory = makeRepository();
    const workflowsPath = join(directory, ".github", "workflows");
    mkdirSync(workflowsPath, { recursive: true });
    writeFileSync(join(workflowsPath, ".yml"), "name: Invalid workflow filename\\n");

    const report = auditRepository(directory);
    expect(report.findings.map((finding) => finding.id)).toContain("github.actions-missing");
  });

});
