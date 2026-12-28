import type { HandoffReportCompatible } from "./handoff-types.js";

const escapedCharacters: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
  [String.fromCharCode(96)]: "&#96;",
  "|": "&#124;",
  "\\": "&#92;",
  "[": "&#91;",
  "]": "&#93;",
  "{": "&#123;",
  "}": "&#125;",
  "(": "&#40;",
  ")": "&#41;",
  "*": "&#42;",
  "_": "&#95;",
  "#": "&#35;",
  "!": "&#33;"
};

function safeText(value: string): string {
  return Array.from(value.replace(/[\r\n]+/g, " "))
    .map((character) => escapedCharacters[character] ?? character)
    .join("");
}

function listOrNone(values: string[]): string {
  return values.length > 0 ? values.map(safeText).join(", ") : "None detected";
}

export function renderHandoffMarkdown(report: HandoffReportCompatible): string {
  const documents = [
    ["README", report.continuity.documents.readme],
    ["CONTRIBUTING", report.continuity.documents.contributing],
    ["SECURITY", report.continuity.documents.security],
    ["CHANGELOG", report.continuity.documents.changelog]
  ] as const;

  const ecosystemLines = report.schemaVersion === "2.1" || report.schemaVersion === "2.2"
    ? [
      " - Detected ecosystems:",
      ...(report.project.ecosystems === undefined
        ? ["   - Inventory unavailable."]
        : report.project.ecosystems.length > 0
          ? report.project.ecosystems.map((ecosystem) => "   - " + safeText(ecosystem.id)
            + " (markers: " + listOrNone(ecosystem.markers) + ")")
          : ["   - None detected"])
    ]
    : [];

  const gapLines = report.schemaVersion === "2.0" || report.schemaVersion === "2.1" || report.schemaVersion === "2.2"
    ? [
      "## Continuity gaps and recommended actions",
      "",
      " - Total gaps: " + report.gapSummary.total + " (high " + report.gapSummary.high
        + ", medium " + report.gapSummary.medium + ", low " + report.gapSummary.low + ")",
      ...(report.gaps.length > 0
        ? report.gaps.flatMap((gap) => [
          "",
          "### [" + safeText(gap.severity.toUpperCase()) + "] " + safeText(gap.title),
          "",
          " - Finding ID: " + safeText(gap.id),
          " - Evidence: " + safeText(gap.evidence),
          " - Recommendation: " + safeText(gap.recommendation)
        ])
        : ["", "No continuity gaps were detected by the current audit checks."]),
      ""
    ]
    : [];

  const lines = [
    "# RELAY maintainer handoff report",
    "",
    " - Report schema: " + safeText(report.schemaVersion),
    " - Target: " + safeText(report.target),
    "",
    "## Project",
    "",
    " - Ecosystem: " + safeText(report.project.ecosystem),
    ...ecosystemLines,
    " - package.json: " + safeText(report.project.packageJson),
    " - Recognized scripts: " + listOrNone(report.project.scripts),
    "",
    "## Operations",
    "",
    " - Workflows directory: " + safeText(report.operations.workflowsDirectory),
    " - Workflow files:",
    ...(report.operations.workflows.length > 0
      ? report.operations.workflows.map((path) => "   - " + safeText(path))
      : ["   - None detected"]),
    "",
    "## Maintainer ownership",
    "",
    " - CODEOWNERS status: " + safeText(report.maintainers.codeownersStatus),
    " - CODEOWNERS path: " + (report.maintainers.codeownersPath === null
      ? "Not detected"
      : safeText(report.maintainers.codeownersPath)),
    "",
    "## Continuity documentation",
    "",
    ...documents.map(([name, status]) => " - " + name + ": " + safeText(status)),
    " - License directory: " + safeText(report.continuity.licenseDirectory),
    " - License file: " + (report.continuity.licensePath === null
      ? "Not detected"
      : safeText(report.continuity.licensePath)),
    "",
    ...gapLines,
    ...(report.schemaVersion === "2.2" && report.maintainerContinuity !== undefined ? [
      "## Maintainer continuity",
      "",
      " - Manifest: " + safeText(report.maintainerContinuity.manifestStatus),
      " - Responsibility areas: " + report.maintainerContinuity.areas.length,
      " - Declared maintainers: " + report.maintainerContinuity.maintainers.length,
      " - Operational knowledge records: " + report.maintainerContinuity.knowledge.length,
      ...(report.maintainerContinuity.areas.length > 0
        ? report.maintainerContinuity.areas.map(area => "   - " + safeText(area.title)
          + " [status: " + safeText(area.status) + "; primary: "
          + (area.primaryMaintainerId === null ? "not declared" : safeText(area.primaryMaintainerId)) + "]")
        : ["   - No responsibility areas declared"]),
      ...(report.maintainerContinuity.knowledge.length > 0
        ? report.maintainerContinuity.knowledge.map(item => "   - " + safeText(item.title)
          + " [type: " + safeText(item.type) + "]")
        : ["   - No operational knowledge records declared"]),
      " - Continuity findings: " + report.maintainerContinuity.summary.total,
      ...(report.maintainerContinuity.findings.length > 0
        ? report.maintainerContinuity.findings.flatMap((finding) => [
          "",
          "### [" + safeText(finding.severity.toUpperCase()) + "] " + safeText(finding.title),
          "",
          " - Finding ID: " + safeText(finding.id),
          " - Evidence: " + safeText(finding.evidence),
          " - Recommendation: " + safeText(finding.recommendation)
        ])
        : ["", "No maintainer continuity gaps were detected."]),
      ""
    ] : []),
    "## Interpretation and limitations",
    "",
    "- This report inventories local repository paths and recognized package script names; it does not execute commands.",
    "- Workflow files are listed by filename only. Their YAML syntax, permissions, and run results are not evaluated.",
    "- CODEOWNERS contents and referenced owner permissions are not validated.",
    "- File presence does not establish documentation quality or license suitability.",
    "- The target is an absolute local path and may reveal usernames or runner directory details. Review it before sharing this report.",
    ""
  ];

  return lines.join("\n");
}
