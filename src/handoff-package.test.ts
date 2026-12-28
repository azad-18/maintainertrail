import { runActionComparison } from "./action-comparison.js";
import { runCli } from "./cli-runner.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createHandoffPackage, HANDOFF_PACKAGE_SCHEMA_VERSION, verifyHandoffPackage } from "./handoff-package.js";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import type { HandoffReport, HandoffReportV1, HandoffReportV2, HandoffReportV21 } from "./handoff-types.js";

const temporaryDirectories: string[] = [];

function makeDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "relay-handoff-package-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("createHandoffPackage", () => {
  it("writes deterministic Markdown, JSON, and a SHA-256 manifest", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "handoff-package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Example\n");

    const result = createHandoffPackage(target, output);
    const reportJson = readFileSync(join(output, "handoff.json"), "utf8");
    const markdown = readFileSync(join(output, "handoff.md"), "utf8");
    const manifest = JSON.parse(readFileSync(join(output, "manifest.json"), "utf8")) as {
      schemaVersion: string;
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };

    expect(result.outputDirectory).toBe(realpathSync(output));
    expect(result.files).toEqual(["handoff.json", "handoff.md", "manifest.json"]);
    expect(manifest.schemaVersion).toBe(HANDOFF_PACKAGE_SCHEMA_VERSION);
    expect(manifest.handoffReportSchemaVersion).toBe("2.2");
    expect(JSON.parse(reportJson).target).toBe(target);
    expect(JSON.parse(reportJson).maintainerContinuity.manifestStatus).toBe("missing");
    expect(markdown).toContain("## Maintainer continuity");
    expect(markdown).toContain("README: present");
    expect(manifest.files).toEqual([
      {
        path: "handoff.json",
        sha256: createHash("sha256").update(reportJson).digest("hex")
      },
      {
        path: "handoff.md",
        sha256: createHash("sha256").update(markdown).digest("hex")
      }
    ]);
    expect(lstatSync(output).isDirectory()).toBe(true);
    expect(lstatSync(join(output, "handoff.json")).isFile()).toBe(true);
    const verification = verifyHandoffPackage(output);
    expect(verification.valid).toBe(true);
    expect(verification.report.target).toBe(target);
  });


  it("embeds and verifies explicit maintainer continuity records", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const metadata = join(target, ".maintainertrail");
    const output = join(parent, "package");
    mkdirSync(metadata, { recursive: true });
    writeFileSync(join(metadata, "continuity.json"), JSON.stringify({
      schemaVersion: "1.0",
      maintainers: [{ id: "release-lead" }],
      areas: [{
        id: "release",
        title: "Release engineering",
        description: "Owns release preparation.",
        primaryMaintainerId: "release-lead",
        backupMaintainerIds: [],
        backupRequired: false,
        status: "active",
        runbookPaths: [],
        lastReviewed: null,
        reviewIntervalDays: null
      }],
      knowledge: []
    }));
    createHandoffPackage(target, output);

    const report = JSON.parse(readFileSync(join(output, "handoff.json"), "utf8")) as {
      schemaVersion: string;
      maintainerContinuity: { manifestStatus: string; areas: Array<{ id: string }> };
    };
    expect(report.schemaVersion).toBe("2.2");
    expect(report.maintainerContinuity.manifestStatus).toBe("present");
    expect(report.maintainerContinuity.areas.map(area => area.id)).toEqual(["release"]);
    expect(verifyHandoffPackage(output).valid).toBe(true);
    expect(readFileSync(join(output, "handoff.md"), "utf8")).toContain("Release engineering");
  });

  it("refuses to overwrite an existing output directory", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "existing-package");
    mkdirSync(target);
    mkdirSync(output);
    writeFileSync(join(output, "keep.txt"), "do not overwrite");

    expect(() => createHandoffPackage(target, output)).toThrow("already exists");
    expect(readFileSync(join(output, "keep.txt"), "utf8")).toBe("do not overwrite");
  });

  it("refuses an output directory inside the target repository", () => {
    const target = makeDirectory();
    const output = join(target, "handoff-package");

    expect(() => createHandoffPackage(target, output)).toThrow("outside the target repository");
    expect(() => lstatSync(output)).toThrow();
  });

  it("resolves symlinked output parents before checking repository containment", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const linkedParent = join(parent, "linked-parent");
    mkdirSync(target);
    symlinkSync(target, linkedParent, "dir");

    expect(() => createHandoffPackage(target, join(linkedParent, "package")))
      .toThrow("outside the target repository");
    expect(() => lstatSync(join(target, "package"))).toThrow();
  });

  it("rejects a missing output parent without creating directories", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const missingParent = join(parent, "missing-parent");
    mkdirSync(target);

    expect(() => createHandoffPackage(target, join(missingParent, "package"))).toThrow();
    expect(() => lstatSync(missingParent)).toThrow();
  });
});


describe("verifyHandoffPackage", () => {
  function createPackage(): { parent: string; target: string; output: string } {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Verified project\n");
    createHandoffPackage(target, output);
    return { parent, target, output };
  }

  it("continues to verify legacy schema 2.0 packages", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown> & {
      project: Record<string, unknown>;
      gaps: HandoffReportV2["gaps"];
      gapSummary: HandoffReportV2["gapSummary"];
    };
    report.schemaVersion = "2.0";
    delete report.project.ecosystems;
    const reportText = JSON.stringify(report, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(report as unknown as HandoffReportV2);
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown);

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.handoffReportSchemaVersion = "2.0";
    manifest.files.find((file) => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    manifest.files.find((file) => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdown).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const verified = verifyHandoffPackage(output);
    expect(verified.valid).toBe(true);
    expect(verified.report.schemaVersion).toBe("2.0");

    const latest = createPackage();
    const logs: string[] = [];
    expect(runCli(["handoff", "compare", output, latest.output, "--inventory"], {
      log: line => logs.push(line),
      error: message => { throw new Error(message); }
    })).toBe(0);
    expect(logs.join("\n")).toContain("No operational inventory changes.");
    logs.length = 0;
    expect(runCli(["handoff", "compare", output, latest.output, "--json", "--inventory", "--fail-on-regression", "low"], {
      log: line => logs.push(line),
      error: message => { throw new Error(message); }
    })).toBe(0);
    expect(JSON.parse(logs.join("")).counts).toEqual({ added: 0, noLongerReported: 0, changed: 0 });
    const messages: string[] = [];
    expect(runActionComparison({
      workspace: latest.target, runnerTemp: tmpdir(), baseline: output, current: latest.output, threshold: "low"
    }, { log: line => messages.push(line), error: message => { throw new Error(message); } })).toBe(0);
    expect(JSON.parse(messages.join("")).counts).toEqual({ added: 0, noLongerReported: 0, changed: 0 });
  });

  it("continues to verify legacy schema 2.1 packages without embedded continuity", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown> & {
      project: Record<string, unknown>;
    };
    report.schemaVersion = "2.1";
    delete report.maintainerContinuity;
    const reportText = JSON.stringify(report, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(report as unknown as HandoffReportV21);
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown.endsWith("\n") ? markdown : markdown + "\n");

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.handoffReportSchemaVersion = "2.1";
    manifest.files.find(file => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    const markdownText = markdown.endsWith("\n") ? markdown : markdown + "\n";
    manifest.files.find(file => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdownText).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const verified = verifyHandoffPackage(output);
    expect(verified.valid).toBe(true);
    expect(verified.report.schemaVersion).toBe("2.1");
  });

  it("verifies schema 2.2 packages when the optional continuity section is absent", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
    delete report.maintainerContinuity;
    const reportText = JSON.stringify(report, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(report as unknown as HandoffReport);
    const markdownText = markdown.endsWith("\n") ? markdown : markdown + "\n";
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdownText);
    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files.find(file => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    manifest.files.find(file => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdownText).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const verified = verifyHandoffPackage(output);
    expect(verified.valid).toBe(true);
    expect(verified.report.schemaVersion).toBe("2.2");
  });

  it("rejects report tampering", () => {
    const { output } = createPackage();
    writeFileSync(join(output, "handoff.md"), "# altered report\n");
    expect(() => verifyHandoffPackage(output)).toThrow("checksum mismatch: handoff.md");
  });

  it("rejects JSON/Markdown disagreement even when a checksum is updated", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Legacy project\n");
    createHandoffPackage(target, output);
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
    report.target = "/changed/target";
    (report.maintainerContinuity as { target: string }).target = "/changed/target";
    const reportText = JSON.stringify(report, null, 2) + "\n";
    writeFileSync(reportPath, reportText);

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files.find((file) => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    expect(() => verifyHandoffPackage(output))
      .toThrow("Markdown does not match the structured JSON report");
  });

  it("rejects ecosystem markers that escape the repository root", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as HandoffReport;
    report.project.ecosystems = [{ id: "python", markers: ["../pyproject.toml"] }];

    const reportText = JSON.stringify(report, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(report);
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown);

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files.find((file) => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    manifest.files.find((file) => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdown).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    expect(() => verifyHandoffPackage(output))
      .toThrow("does not match its declared report schema");
  });

  it("rejects duplicate ecosystem IDs even when package checksums are updated", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as HandoffReport;
    report.project.ecosystems = [
      { id: "python", markers: ["pyproject.toml"] },
      { id: "python", markers: ["requirements.txt"] }
    ];

    const reportText = JSON.stringify(report, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(report);
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown);

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files.find((file) => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    manifest.files.find((file) => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdown).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    expect(() => verifyHandoffPackage(output))
      .toThrow("does not match its declared report schema");
  });

  it("rejects duplicate gap IDs even when checksums and Markdown are updated", () => {
    const { output } = createPackage();
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as HandoffReport;
    expect(report.gaps.length).toBeGreaterThan(1);
    const firstGap = report.gaps[0];
    const secondGap = report.gaps[1];
    if (firstGap === undefined || secondGap === undefined) {
      throw new Error("Expected multiple generated handoff gaps.");
    }
    report.gaps[1] = { ...secondGap, id: firstGap.id };

    const reportText = JSON.stringify(report, null, 2) + "\n";
    const renderedMarkdown = renderHandoffMarkdown(report);
    const markdown = renderedMarkdown.endsWith("\n") ? renderedMarkdown : renderedMarkdown + "\n";
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown);

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files.find((file) => file.path === "handoff.json")!.sha256 =
      createHash("sha256").update(reportText).digest("hex");
    manifest.files.find((file) => file.path === "handoff.md")!.sha256 =
      createHash("sha256").update(markdown).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    expect(() => verifyHandoffPackage(output))
      .toThrow("does not match its declared report schema");
  });

  it("rejects unexpected files", () => {
    const { output } = createPackage();
    writeFileSync(join(output, "extra.txt"), "unexpected");
    expect(() => verifyHandoffPackage(output)).toThrow("must contain exactly");
  });

  it.skipIf(process.platform === "win32")("rejects a FIFO package entry without blocking", () => {
    const { output } = createPackage();
    const markdownPath = join(output, "handoff.md");
    rmSync(markdownPath);
    execFileSync("mkfifo", [markdownPath]);

    expect(() => verifyHandoffPackage(output)).toThrow(
      "Handoff package entry is not a regular file: handoff.md"
    );
  });

  it("rejects symlinked package entries", () => {
    const { parent, output } = createPackage();
    const reportPath = join(output, "handoff.md");
    const externalFile = join(parent, "external.md");
    writeFileSync(externalFile, "external content");
    rmSync(reportPath);
    symlinkSync(externalFile, reportPath);
    expect(() => verifyHandoffPackage(output)).toThrow("not a regular file");
  });

  it("rejects malformed manifests and invalid package directories", () => {
    const { output } = createPackage();
    writeFileSync(join(output, "manifest.json"), JSON.stringify({
      schemaVersion: "9.9",
      handoffReportSchemaVersion: "1.0",
      files: []
    }));
    expect(() => verifyHandoffPackage(output)).toThrow("does not match schema version");
    expect(() => verifyHandoffPackage(join(output, "missing"))).toThrow();
  });
  it("rejects duplicate manifest paths even when their checksums differ", () => {
    const { output } = createPackage();
    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      schemaVersion: string;
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.files = [
      { path: "handoff.json", sha256: "a".repeat(64) },
      { path: "handoff.json", sha256: "b".repeat(64) }
    ];
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + String.fromCharCode(10));

    expect(() => verifyHandoffPackage(output)).toThrow("does not match schema version");
  });

});


describe("legacy handoff package compatibility", () => {
  it("continues to verify schema 1.0 packages without rewriting their Markdown", () => {
    const parent = makeDirectory();
    const target = join(parent, "repository");
    const output = join(parent, "package");
    mkdirSync(target);
    writeFileSync(join(target, "README.md"), "# Legacy project\n");
    createHandoffPackage(target, output);
    const reportPath = join(output, "handoff.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
    delete report.gaps;
    delete report.gapSummary;
    report.schemaVersion = "1.0";
    const legacyReport = report as unknown as HandoffReportV1;
    const reportText = JSON.stringify(legacyReport, null, 2) + "\n";
    const markdown = renderHandoffMarkdown(legacyReport);
    writeFileSync(reportPath, reportText);
    writeFileSync(join(output, "handoff.md"), markdown.endsWith("\n") ? markdown : markdown + "\n");

    const manifestPath = join(output, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      handoffReportSchemaVersion: string;
      files: Array<{ path: string; sha256: string }>;
    };
    manifest.handoffReportSchemaVersion = "1.0";
    manifest.files = [
      { path: "handoff.json", sha256: createHash("sha256").update(reportText).digest("hex") },
      { path: "handoff.md", sha256: createHash("sha256").update(markdown.endsWith("\n") ? markdown : markdown + "\n").digest("hex") }
    ];
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const verification = verifyHandoffPackage(output);
    expect(verification.report.schemaVersion).toBe("1.0");
    const errors: string[] = [];
    expect(runCli(["handoff", "compare", output, output, "--json", "--fail-on-regression", "low"], {
      log: line => { throw new Error("Unexpected stdout: " + line); },
      error: message => errors.push(message)
    })).toBe(2);
    expect(errors[0]).toContain("schema 1.0");
    const messages: string[] = [];
    expect(runActionComparison({
      workspace: target, runnerTemp: parent, baseline: output, current: output, threshold: "low"
    }, { log: line => { throw new Error(line); }, error: line => messages.push(line) })).toBe(2);
    expect(messages[0]).toContain("Baseline handoff report uses schema 1.0");
  });
});

describe("handoff package manifest schema", () => {
  it("requires handoff.json and handoff.md exactly once each", () => {
    const schema = JSON.parse(readFileSync(
      join(process.cwd(), "spec", "handoff-package-manifest.schema.json"),
      "utf8"
    )) as {
      properties?: {
        files?: {
          allOf?: Array<{
            contains?: { properties?: { path?: { const?: string } } };
            minContains?: number;
            maxContains?: number;
          }>;
        };
      };
    };

    const constraints = schema.properties?.files?.allOf ?? [];
    const requiredPaths = constraints
      .map((constraint) => constraint.contains?.properties?.path?.const)
      .sort();

    expect(requiredPaths).toEqual(["handoff.json", "handoff.md"]);
    expect(constraints.every((constraint) =>
      constraint.minContains === 1 && constraint.maxContains === 1
    )).toBe(true);
  });
});

