import { describe, expect, it } from "vitest";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import type { HandoffReportV21, HandoffReportV1 } from "./handoff-types.js";

function makeReport(overrides: Partial<HandoffReportV1> = {}): HandoffReportV1 {
  return {
    schemaVersion: "1.0",
    target: "/workspace/sample",
    project: {
      ecosystem: "nodejs",
      packageJson: "present",
      scripts: ["build", "test"]
    },
    operations: {
      workflowsDirectory: "available",
      workflows: [".github/workflows/ci.yml"]
    },
    maintainers: {
      codeownersPath: ".github/CODEOWNERS",
      codeownersStatus: "present"
    },
    continuity: {
      documents: {
        readme: "present",
        contributing: "missing",
        security: "present",
        changelog: "present"
      },
      licenseDirectory: "available",
      licensePath: "LICENSE"
    },
    ...overrides
  };
}

describe("renderHandoffMarkdown", () => {
  it("renders the discovered repository inventory and its limitations", () => {
    const markdown = renderHandoffMarkdown(makeReport());

    expect(markdown).toContain("# RELAY maintainer handoff report");
    expect(markdown).toContain("Report schema: 1.0");
    expect(markdown).toContain("Ecosystem: nodejs");
    expect(markdown).toContain("Recognized scripts: build, test");
    expect(markdown).toContain(".github/workflows/ci.yml");
    expect(markdown).toContain("CODEOWNERS path: .github/CODEOWNERS");
    expect(markdown).toContain("CONTRIBUTING: missing");
    expect(markdown).toContain("This report inventories local repository paths");
    expect(markdown.endsWith("\n")).toBe(true);
  });

  it("distinguishes an unavailable ecosystem inventory from an empty one", () => {
    const report: HandoffReportV21 = {
      ...makeReport(),
      schemaVersion: "2.1",
      gaps: [],
      gapSummary: { total: 0, high: 0, medium: 0, low: 0 }
    };
    const markdown = renderHandoffMarkdown(report);

    expect(markdown).toContain("Inventory unavailable.");
    expect(markdown).not.toContain("None detected");
  });

  it("renders ecosystem marker evidence in schema 2.1 reports", async () => {
    const { buildHandoffReport } = await import("./handoff.js");
    const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const directory = mkdtempSync(join(tmpdir(), "relay-handoff-ecosystems-"));

    try {
      writeFileSync(join(directory, "pyproject.toml"), "[project]\\n");
      mkdirSync(join(directory, "src"));
      writeFileSync(join(directory, "src", "nested.pyproject.toml"), "ignored");
      const markdown = renderHandoffMarkdown(buildHandoffReport(directory));

      expect(markdown).toContain("python (markers: pyproject.toml)");
      expect(markdown).not.toContain("nested.pyproject.toml");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("escapes hostile paths and flattens newline characters before rendering", () => {
    const hostileName = "evil" + String.fromCharCode(96) + "[x]|<img>.yml";
    const report = makeReport({
      target: "/tmp/project\n# injected heading <script>alert(1)</script>",
      operations: {
        workflowsDirectory: "available",
        workflows: [".github/workflows/" + hostileName]
      }
    });

    const markdown = renderHandoffMarkdown(report);

    expect(markdown).toContain("&#96;&#91;x&#93;&#124;&lt;img&gt;.yml");
    expect(markdown).toContain("&#35; injected heading &lt;script&gt;");
    expect(markdown).not.toContain("<script>");
    expect(markdown).not.toContain("<img>");
    expect(markdown).not.toContain("\n# injected heading");
  });

  it("renders empty inventories without inventing evidence", () => {
    const report = makeReport({
      project: {
        ecosystem: "unknown",
        packageJson: "missing",
        scripts: []
      },
      operations: {
        workflowsDirectory: "missing",
        workflows: []
      },
      maintainers: {
        codeownersPath: null,
        codeownersStatus: "missing"
      },
      continuity: {
        documents: {
          readme: "missing",
          contributing: "missing",
          security: "missing",
          changelog: "missing"
        },
        licenseDirectory: "available",
        licensePath: null
      }
    });

    const markdown = renderHandoffMarkdown(report);

    expect(markdown).toContain("Recognized scripts: None detected");
    expect(markdown).toContain("None detected");
    expect(markdown).toContain("CODEOWNERS path: Not detected");
    expect(markdown).toContain("License file: Not detected");
  });
});


describe("renderHandoffMarkdown schema 2.1", () => {
  it("renders evidence-backed continuity gaps with severity and recommendations", async () => {
    const { buildHandoffReport } = await import("./handoff.js");
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const directory = mkdtempSync(join(tmpdir(), "relay-handoff-markdown-v11-"));

    try {
      const report = buildHandoffReport(directory);
      const markdown = renderHandoffMarkdown(report);

      expect(report.schemaVersion).toBe("2.2");
      expect(markdown).toContain("## Continuity gaps and recommended actions");
      expect(markdown).toContain("Detected ecosystems:");
      expect(markdown).toContain("## Maintainer continuity");
      expect(markdown).toContain("Responsibility areas: 0");
      expect(markdown).toContain("Finding ID: docs.readme");
      expect(markdown).toContain("Evidence:");
      expect(markdown).toContain("Recommendation:");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
