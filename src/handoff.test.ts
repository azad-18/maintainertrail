import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildHandoffReport } from "./handoff.js";
import { HANDOFF_REPORT_SCHEMA_VERSION } from "./handoff-types.js";
import type { HandoffReport } from "./handoff-types.js";

const temporaryDirectories: string[] = [];

function makeRepository(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-handoff-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function writeRepositoryFile(root: string, relativePath: string, content = ""): string {
  const path = join(root, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("buildHandoffReport", () => {
  it("returns a deterministic inventory for an empty repository", () => {
    const directory = makeRepository();
    const report: HandoffReport = buildHandoffReport(directory);

    expect(report.schemaVersion).toBe(HANDOFF_REPORT_SCHEMA_VERSION);
    expect(report.target).toBe(resolve(directory));
    expect(report.project).toEqual({
      ecosystem: "unknown",
      ecosystems: [],
      packageJson: "missing",
      scripts: []
    });
    expect(report.operations).toEqual({
      workflowsDirectory: "missing",
      workflows: []
    });
    expect(report.maintainers).toEqual({
      codeownersPath: null,
      codeownersStatus: "missing"
    });
    expect(report.continuity.documents).toEqual({
      readme: "missing",
      contributing: "missing",
      security: "missing",
      changelog: "missing"
    });
    expect(report.continuity.licenseDirectory).toBe("available");
    expect(report.continuity.licensePath).toBeNull();
    expect(report.maintainerContinuity?.manifestStatus).toBe("missing");
    expect(report.maintainerContinuity?.summary.total).toBe(0);
    expect(report.gapSummary.total).toBe(report.gaps.length);
    expect(report.gapSummary.high + report.gapSummary.medium + report.gapSummary.low).toBe(report.gapSummary.total);
    expect(report.gaps.some((gap) => gap.id === "docs.readme")).toBe(true);
    expect(buildHandoffReport(directory)).toEqual(report);
  });

  it("detects recognized script names without copying arbitrary script contents", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "package.json", JSON.stringify({
      name: "sample-project",
      scripts: {
        test: "node test.js && TOKEN=not-for-the-report",
        build: "tsc",
        lint: " ",
        typecheck: "tsc --noEmit",
        unrelated: "echo ignored"
      }
    }));

    const report = buildHandoffReport(directory);
    const serialized = JSON.stringify(report);

    expect(report.project.ecosystem).toBe("nodejs");
    expect(report.project.ecosystems).toEqual([{ id: "nodejs", markers: ["package.json"] }]);
    expect(report.project.packageJson).toBe("present");
    expect(report.project.scripts).toEqual(["build", "test", "typecheck"]);
    expect(serialized).not.toContain("TOKEN");
    expect(serialized).not.toContain("node test.js");
    expect(serialized).not.toContain("sample-project");
  });

  it("recognizes a Node.js project from a regular lockfile when package.json is missing", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "pnpm-lock.yaml");

    const report = buildHandoffReport(directory);

    expect(report.project.ecosystem).toBe("nodejs");
    expect(report.project.ecosystems).toEqual([{ id: "nodejs", markers: ["pnpm-lock.yaml"] }]);
    expect(report.project.packageJson).toBe("missing");
    expect(report.project.scripts).toEqual([]);
  });

  it("detects multiple ecosystems from sorted root-level regular-file markers", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "PYPROJECT.TOML");
    writeRepositoryFile(directory, "requirements.txt");
    writeRepositoryFile(directory, "Cargo.toml");
    writeRepositoryFile(directory, "go.mod");
    writeRepositoryFile(directory, "pom.xml");
    writeRepositoryFile(directory, "Sample.CSPROJ");
    writeRepositoryFile(directory, "Gemfile");
    writeRepositoryFile(directory, "composer.json");
    writeRepositoryFile(directory, "nested/pyproject.toml");

    const report = buildHandoffReport(directory);

    expect(report.project.ecosystem).toBe("unknown");
    expect(report.project.ecosystems).toEqual([
      { id: "dotnet", markers: ["Sample.CSPROJ"] },
      { id: "go", markers: ["go.mod"] },
      { id: "java", markers: ["pom.xml"] },
      { id: "php", markers: ["composer.json"] },
      { id: "python", markers: ["PYPROJECT.TOML", "requirements.txt"] },
      { id: "ruby", markers: ["Gemfile"] },
      { id: "rust", markers: ["Cargo.toml"] }
    ]);
  });

  it("reports malformed package metadata without inventing scripts", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "package.json", "{ invalid");

    const report = buildHandoffReport(directory);

    expect(report.project.ecosystem).toBe("nodejs");
    expect(report.project.packageJson).toBe("invalid");
    expect(report.project.scripts).toEqual([]);
  });

  it("reports oversized package metadata as unreadable", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "package.json", " ".repeat(1024 * 1024 + 1));

    const report = buildHandoffReport(directory);
    expect(report.project.packageJson).toBe("unreadable");
    expect(report.project.scripts).toEqual([]);
  });

  it("lists direct workflow files in stable order and ignores unrelated entries", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, ".github/workflows/z-release.yaml");
    writeRepositoryFile(directory, ".github/workflows/a-ci.yml");
    writeRepositoryFile(directory, ".github/workflows/notes.md");
    writeRepositoryFile(directory, ".github/workflows/nested/ignored.yml");

    const report = buildHandoffReport(directory);

    expect(report.operations.workflowsDirectory).toBe("available");
    expect(report.operations.workflows).toEqual([
      ".github/workflows/a-ci.yml",
      ".github/workflows/z-release.yaml"
    ]);
  });

  it.each([
    ".github/CODEOWNERS",
    "CODEOWNERS",
    "docs/CODEOWNERS"
  ])("detects a regular CODEOWNERS file at %s", (relativePath) => {
    const directory = makeRepository();
    writeRepositoryFile(directory, relativePath);

    const report = buildHandoffReport(directory);

    expect(report.maintainers).toEqual({
      codeownersPath: relativePath,
      codeownersStatus: "present"
    });
  });

  it("prefers the GitHub CODEOWNERS location when multiple files exist", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "CODEOWNERS");
    writeRepositoryFile(directory, ".github/CODEOWNERS");
    writeRepositoryFile(directory, "docs/CODEOWNERS");

    expect(buildHandoffReport(directory).maintainers.codeownersPath).toBe(".github/CODEOWNERS");
  });

  it("reports regular documentation and the recognized root license path", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "README.md");
    writeRepositoryFile(directory, "CONTRIBUTING.md");
    writeRepositoryFile(directory, "SECURITY.md");
    writeRepositoryFile(directory, "CHANGELOG.md");
    writeRepositoryFile(directory, "LICENSE-MIT");

    const report = buildHandoffReport(directory);

    expect(report.continuity.documents).toEqual({
      readme: "present",
      contributing: "present",
      security: "present",
      changelog: "present"
    });
    expect(report.continuity.licensePath).toBe("LICENSE-MIT");
  });

  it.skipIf(process.platform === "win32")(
    "does not follow package, documentation, workflow, or ownership symlinks",
    () => {
      const directory = makeRepository();
      const external = mkdtempSync(join(tmpdir(), "relay-handoff-external-"));
      temporaryDirectories.push(external);

      writeRepositoryFile(external, "package.json", JSON.stringify({
        scripts: { test: "echo external" }
      }));
      writeRepositoryFile(external, "README.md");
      writeRepositoryFile(external, "CODEOWNERS");
      writeRepositoryFile(external, "workflows/ci.yml");

      symlinkSync(join(external, "package.json"), join(directory, "package.json"));
      symlinkSync(join(external, "README.md"), join(directory, "README.md"));
      symlinkSync(join(external, "CODEOWNERS"), join(directory, "CODEOWNERS"));
      mkdirSync(join(directory, ".github"), { recursive: true });
      symlinkSync(join(external, "workflows"), join(directory, ".github", "workflows"), "dir");

      const report = buildHandoffReport(directory);

      expect(report.project.packageJson).toBe("not-file");
      expect(report.project.ecosystems).toEqual([]);
      expect(report.project.scripts).toEqual([]);
      expect(report.continuity.documents.readme).toBe("not-file");
      expect(report.maintainers.codeownersPath).toBeNull();
      expect(report.operations.workflowsDirectory).toBe("not-directory");
      expect(report.operations.workflows).toEqual([]);
    }
  );

  it("rejects a missing or non-directory target", () => {
    expect(() => buildHandoffReport(join(tmpdir(), "relay-handoff-missing-target")))
      .toThrow("Target directory does not exist");
    const filePath = writeRepositoryFile(makeRepository(), "not-a-directory");
    expect(() => buildHandoffReport(filePath)).toThrow("Target directory does not exist");
  });
});

describe("RELAY handoff report contract", () => {
  it("keeps the versioned JSON Schema aligned with the TypeScript report", async () => {
    const schemaPath = resolve(process.cwd(), "spec", "handoff-report-v2.2.schema.json");
    const schema = JSON.parse((await import("node:fs")).readFileSync(schemaPath, "utf8")) as {
      $schema?: string;
      type?: string;
      required?: string[];
      properties?: Record<string, { const?: unknown; required?: string[]; items?: { required?: string[] }; properties?: Record<string, { enum?: string[]; required?: string[] }> }>;
    };

    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual([
      "schemaVersion",
      "target",
      "project",
      "operations",
      "maintainers",
      "continuity",
      "gaps",
      "gapSummary"
    ]);
    expect(schema.properties?.schemaVersion?.const).toBe(HANDOFF_REPORT_SCHEMA_VERSION);
    expect(schema.properties?.maintainerContinuity).toBeDefined();
    expect(schema.properties?.gaps?.items?.required).toEqual(["id", "severity", "title", "evidence", "recommendation"]);
    expect(schema.properties?.gapSummary?.required).toEqual(["total", "high", "medium", "low"]);
    expect(schema.properties?.project?.required).toEqual(["ecosystem", "packageJson", "scripts"]);
    expect(schema.properties?.project?.properties?.ecosystems).toBeDefined();
    expect(schema.properties?.operations?.required).toEqual(["workflowsDirectory", "workflows"]);
    expect(schema.properties?.maintainers?.required).toEqual(["codeownersPath", "codeownersStatus"]);
    expect(schema.properties?.continuity?.required).toEqual([
      "documents",
      "licenseDirectory",
      "licensePath"
    ]);
  });

  it("preserves the handoff report shape through JSON serialization", () => {
    const directory = makeRepository();

    try {
      const report = buildHandoffReport(directory);
      const roundTripped = JSON.parse(JSON.stringify(report)) as HandoffReport;

      expect(roundTripped).toEqual(report);
      expect(Object.keys(roundTripped).sort()).toEqual([
        "continuity",
        "gapSummary",
        "gaps",
        "maintainerContinuity",
        "maintainers",
        "operations",
        "project",
        "schemaVersion",
        "target"
      ]);
    } finally {
      // The shared afterEach hook owns this temporary directory.
    }
  });
  it("accepts root documentation filenames with case-insensitive matching", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "readme.md", "# Project\\n");
    writeRepositoryFile(directory, "contributing.md", "# Contributing\\n");
    writeRepositoryFile(directory, "security.md", "# Security\\n");
    writeRepositoryFile(directory, "changelog.md", "# Changelog\\n");

    const report = buildHandoffReport(directory);

    expect(report.continuity.documents).toEqual({
      readme: "present",
      contributing: "present",
      security: "present",
      changelog: "present"
    });
  });

  it("parses a BOM-prefixed package.json and retains its scripts", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, "package.json", String.fromCharCode(0xfeff) + JSON.stringify({
      scripts: { test: "vitest run", build: "tsc" }
    }));

    const report = buildHandoffReport(directory);

    expect(report.project.ecosystem).toBe("nodejs");
    expect(report.project.packageJson).toBe("present");
    expect(report.project.scripts).toEqual(["build", "test"]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "does not infer Node.js from package metadata hidden by root permissions",
    () => {
      const directory = makeRepository();
      chmodSync(directory, 0o400);

      try {
        const report = buildHandoffReport(directory);
        expect(report.project.ecosystem).toBe("unknown");
        expect(report.project.packageJson).toBe("unreadable");
      } finally {
        chmodSync(directory, 0o700);
      }
    }
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "does not fall back to root CODEOWNERS when .github is unreadable",
    () => {
      const directory = makeRepository();
      const githubDirectory = join(directory, ".github");
      mkdirSync(githubDirectory);
      writeRepositoryFile(directory, "CODEOWNERS", "* @fallback\\n");
      chmodSync(githubDirectory, 0o200);

      try {
        const report = buildHandoffReport(directory);
        expect(report.maintainers).toEqual({
          codeownersPath: null,
          codeownersStatus: "unreadable"
        });
      } finally {
        chmodSync(githubDirectory, 0o700);
      }
    }
  );

  it("does not recognize a bare workflow extension dotfile", () => {
    const directory = makeRepository();
    writeRepositoryFile(directory, ".github/workflows/.yaml", "name: Invalid workflow filename\\n");

    const report = buildHandoffReport(directory);

    expect(report.operations.workflowsDirectory).toBe("available");
    expect(report.operations.workflows).toEqual([]);
  });

});
