// Fictional inputs only. Compute the results through the regular report reader.
export function sampleFiles() {
  const snapshot = (current: boolean) => {
    const name = current ? "after" : "before";
    const gaps = current ? [{
      id: "python.tests-not-detected", severity: "low", title: "Python test files were not detected",
      evidence: "A Python project marker was added.", recommendation: "Document the test location."
    }] : [{
      id: "docs.readme", severity: "high", title: "README is missing",
      evidence: "No root README found.", recommendation: "Add a README."
    }, {
      id: "maintainers.codeowners-missing", severity: "medium", title: "CODEOWNERS is missing",
      evidence: "No ownership file found.", recommendation: "Document ownership."
    }];
    const status = current ? "present" : "missing";
    const report = {
      schemaVersion: "2.1", target: "/fictional/orchard",
      project: {
        ecosystem: "unknown", packageJson: "missing", scripts: [],
        ecosystems: current ? [{ id: "python", markers: ["pyproject.toml"] }] : []
      },
      operations: { workflowsDirectory: "available", workflows: [current ? ".github/workflows/new-ci.yml" : ".github/workflows/old-ci.yml"] },
      maintainers: { codeownersStatus: status, codeownersPath: current ? ".github/CODEOWNERS" : null },
      continuity: {
        documents: { readme: status, contributing: "present", security: "present", changelog: "present" },
        licenseDirectory: "available", licensePath: "LICENSE"
      },
      gaps,
      gapSummary: current ? { total: 1, low: 1, medium: 0, high: 0 } : { total: 2, low: 0, medium: 1, high: 1 }
    };
    return new File([JSON.stringify(report)], name + ".json", { type: "application/json" });
  };
  return [snapshot(false), snapshot(true)] as const;
}
