import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { FINDING_IDS, REPORT_SCHEMA_VERSION } from "./types.js";
import type { AuditFinding, AuditReport } from "./types.js";

function isFile(path: string): boolean {
  return existsSync(path) && lstatSync(path).isFile();
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

type FileInspection =
  | { status: "file" }
  | { status: "missing" }
  | { status: "not-file" }
  | { status: "unreadable"; error: string };

function inspectFile(path: string, followSymlinks = true): FileInspection {
  try {
    const fileStats = followSymlinks ? statSync(path) : lstatSync(path);
    return fileStats.isFile() ? { status: "file" } : { status: "not-file" };
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;

    if (code === "ENOENT" || code === "ENOTDIR") {
      return { status: "missing" };
    }

    return {
      status: "unreadable",
      error: error instanceof Error ? error.message : "Unknown filesystem inspection error."
    };
  }
}

export function auditRepository(directory: string): AuditReport {
  const root = resolve(directory);

  if (!isDirectory(root)) {
    throw new Error(`Target directory does not exist or is not a directory: ${root}`);
  }

  const findings: AuditFinding[] = [];
  const documentation = [
    {
      file: "README.md",
      id: FINDING_IDS.docsReadme,
      title: "README is missing",
      recommendation: "Add a README describing the project, setup, and basic usage.",
      severity: "high" as const
    },
    {
      file: "CONTRIBUTING.md",
      id: FINDING_IDS.docsContributing,
      title: "Contribution guidance is missing",
      recommendation: "Add contribution instructions covering setup, tests, and pull requests.",
      severity: "medium" as const
    },
    {
      file: "SECURITY.md",
      id: FINDING_IDS.docsSecurity,
      title: "Security policy is missing",
      recommendation: "Add a security policy explaining how vulnerabilities should be reported.",
      severity: "medium" as const
    },
    {
      file: "CHANGELOG.md",
      id: FINDING_IDS.docsChangelog,
      title: "Changelog is missing",
      recommendation: "Add a changelog or document the project's release-note process.",
      severity: "low" as const
    }
  ];

  for (const item of documentation) {
    const inspection = inspectFile(join(root, item.file));

    if (inspection.status !== "file") {
      const title = inspection.status === "not-file"
        ? `${item.file} is not a regular file`
        : inspection.status === "unreadable"
          ? `${item.file} could not be inspected`
          : item.title;
      const evidence = inspection.status === "not-file"
        ? `Expected a regular root file but found a non-file path: ${item.file}`
        : inspection.status === "unreadable"
          ? `Could not inspect expected root file ${item.file}: ${inspection.error}`
          : `Expected root file was not found: ${item.file}`;

      findings.push({
        id: item.id,
        severity: item.severity,
        title,
        evidence,
        recommendation: item.recommendation
      });
    }
  }

  const recognizedLicenseFiles = new Set([
    "license",
    "license.md",
    "license.txt",
    "licence",
    "licence.md",
    "licence.txt",
    "copying",
    "copying.md",
    "copying.txt",
    "copying.lesser",
    "unlicense",
    "unlicense.md",
    "unlicense.txt",
    "license-mit",
    "license-mit.txt",
    "license-apache",
    "license-apache-2.0",
    "license-apache.txt",
    "license-apache-2.0.txt"
  ]);
  const hasLicenseFile = readdirSync(root, { withFileTypes: true })
    .some((entry) => entry.isFile() && recognizedLicenseFiles.has(entry.name.toLowerCase()));

  if (!hasLicenseFile) {
    findings.push({
      id: FINDING_IDS.licenseMissing,
      severity: "high",
      title: "A root license file was not detected",
      evidence: "No recognized root license file was found (LICENSE, LICENCE, COPYING, or UNLICENSE variants).",
      recommendation: "Add a root license file using a recognized name and verify that its terms match the license declared by the project."
    });
  }

  const packagePath = join(root, "package.json");
  const nodeProjectMarkers = [
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
    ".nvmrc",
    ".node-version"
  ];
  const detectedNodeMarkers = nodeProjectMarkers.filter((marker) => isFile(join(root, marker)));
  const packageInspection = inspectFile(packagePath, false);

  if (packageInspection.status === "missing") {
    if (detectedNodeMarkers.length > 0) {
      findings.push({
        id: FINDING_IDS.nodePackageJsonMissing,
        severity: "medium",
        title: "package.json is missing from a Node.js project",
        evidence: `Found Node.js project marker(s) without package.json: ${detectedNodeMarkers.join(", ")}.`,
        recommendation: "Add and commit a root package.json, or remove obsolete Node.js project markers if this is no longer a Node.js project."
      });
    }
  } else if (packageInspection.status === "not-file") {
    findings.push({
      id: FINDING_IDS.nodePackageJsonNotFile,
      severity: "high",
      title: "package.json is not a regular file",
      evidence: "The root package.json path exists but is not a regular, non-symlink file.",
      recommendation: "Replace the package.json directory, symlink, or special file with a regular JSON file inside the repository."
    });
  } else if (packageInspection.status === "unreadable") {
    findings.push({
      id: FINDING_IDS.nodePackageJsonUnreadable,
      severity: "high",
      title: "package.json could not be inspected",
      evidence: packageInspection.error,
      recommendation: "Check directory permissions and ensure the audit process can inspect the root package.json."
    });
  } else {
    let packageContent: string | undefined;

    try {
      packageContent = readFileSync(packagePath, "utf8");
    } catch (error) {
      findings.push({
        id: FINDING_IDS.nodePackageJsonUnreadable,
        severity: "high",
        title: "package.json could not be read",
        evidence: error instanceof Error ? error.message : "Unknown file read error.",
        recommendation: "Check file permissions and ensure the audit process can read the root package.json."
      });
    }

    if (packageContent !== undefined) {
      try {
        const parsed: unknown = JSON.parse(packageContent);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new Error("package.json must contain a JSON object");
        }

        const scripts = (parsed as { scripts?: unknown }).scripts;
        if (typeof scripts !== "object" || scripts === null || Array.isArray(scripts)) {
          findings.push({
            id: FINDING_IDS.nodeScriptsMissing,
            severity: "medium",
            title: "Package scripts are missing",
            evidence: "package.json does not define a scripts object.",
            recommendation: "Define the development, test, and build commands used by maintainers."
          });
        } else {
          const scriptMap = scripts as Record<string, unknown>;
          const requiredScripts = [
            { name: "test", id: FINDING_IDS.nodeTestScriptMissing },
            { name: "build", id: FINDING_IDS.nodeBuildScriptMissing }
          ] as const;

          for (const required of requiredScripts) {
            const scriptValue = scriptMap[required.name];
            if (typeof scriptValue !== "string" || scriptValue.trim() === "") {
              findings.push({
                id: required.id,
                severity: "medium",
                title: `The ${required.name} script is missing`,
                evidence: `package.json does not define a usable "${required.name}" script.`,
                recommendation: `Add a documented npm run ${required.name} command or explain the project's alternative workflow.`
              });
            }
          }
        }
      } catch (error) {
        findings.push({
          id: FINDING_IDS.nodePackageJsonInvalid,
          severity: "high",
          title: "package.json contains invalid JSON or an invalid top-level value",
          evidence: error instanceof Error ? error.message : "Unknown JSON parsing error.",
          recommendation: "Fix package.json so tooling can reliably inspect the project metadata."
        });
      }
    }
  }

  const workflowsPath = join(root, ".github", "workflows");
  const workflowDirectoryExists = isDirectory(workflowsPath);
  const hasWorkflowFile = workflowDirectoryExists && readdirSync(workflowsPath, { withFileTypes: true })
    .some((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name));

  if (!hasWorkflowFile) {
    findings.push({
      id: FINDING_IDS.githubActionsMissing,
      severity: "low",
      title: "GitHub Actions workflow files were not detected",
      evidence: workflowDirectoryExists
        ? "No .yml or .yaml workflow files were found in .github/workflows."
        : "The .github/workflows directory is missing.",
      recommendation: "If the project uses GitHub, add at least one .yml or .yaml workflow file under .github/workflows."
    });
  }

  const counts = {
    total: findings.length,
    high: findings.filter((finding) => finding.severity === "high").length,
    medium: findings.filter((finding) => finding.severity === "medium").length,
    low: findings.filter((finding) => finding.severity === "low").length
  };

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    target: root,
    findings,
    summary: counts
  };
}
