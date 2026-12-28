import { lstatSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { canSearchDirectory, inspectRootFile, readRegularFileNoFollow } from "./filesystem.js";
import { FINDING_IDS, REPORT_SCHEMA_VERSION } from "./types.js";
import type { AuditFinding, AuditReport } from "./types.js";
import { inspectPythonContinuity } from "./python-continuity.js";
import { inspectGoContinuity } from "./go-continuity.js";

function isTargetDirectory(path: string): boolean {
  // The selected target itself may be a symlink; the caller explicitly chose it.
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

type FileInspection =
  | { status: "file" }
  | { status: "missing" }
  | { status: "not-file" }
  | { status: "unreadable"; error: string };

type DirectoryInspection =
  | { status: "directory" }
  | { status: "missing" }
  | { status: "not-directory" }
  | { status: "unreadable"; error: string };

function filesystemErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
}

function filesystemErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown filesystem inspection error.";
}

function inspectFile(path: string): FileInspection {
  try {
    return lstatSync(path).isFile() ? { status: "file" } : { status: "not-file" };
  } catch (error) {
    const code = filesystemErrorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return { status: "missing" };
    }
    return { status: "unreadable", error: filesystemErrorMessage(error) };
  }
}

function inspectDirectory(path: string): DirectoryInspection {
  try {
    return lstatSync(path).isDirectory() ? { status: "directory" } : { status: "not-directory" };
  } catch (error) {
    const code = filesystemErrorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return { status: "missing" };
    }
    return { status: "unreadable", error: filesystemErrorMessage(error) };
  }
}

export function auditRepository(directory: string): AuditReport {
  const root = resolve(directory);

  if (!isTargetDirectory(root)) {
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
      title: "No root CHANGELOG.md found",
      recommendation: "If release notes already live elsewhere, make them easy to find from the README. Otherwise, consider adding a changelog.",
      severity: "low" as const
    }
  ];

  for (const item of documentation) {
    const inspection = inspectRootFile(root, item.file);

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

  const codeOwnersLocations: Array<{
    label: string;
    path: string;
    parentDirectory?: string;
  }> = [
    {
      label: ".github/CODEOWNERS",
      path: join(root, ".github", "CODEOWNERS"),
      parentDirectory: join(root, ".github")
    },
    {
      label: "CODEOWNERS",
      path: join(root, "CODEOWNERS")
    },
    {
      label: "docs/CODEOWNERS",
      path: join(root, "docs", "CODEOWNERS"),
      parentDirectory: join(root, "docs")
    }
  ];
  let hasCodeOwners = false;
  const unreadableCodeOwnersPaths: string[] = [];

  for (const location of codeOwnersLocations) {
    if (location.parentDirectory !== undefined) {
      const parentInspection = inspectDirectory(location.parentDirectory);
      if (parentInspection.status === "missing" || parentInspection.status === "not-directory") {
        continue;
      }
      if (parentInspection.status === "unreadable") {
        unreadableCodeOwnersPaths.push(location.label);
        break;
      }
    }

    const inspection = inspectFile(location.path);
    if (inspection.status === "file") {
      hasCodeOwners = true;
      break;
    }
    if (inspection.status === "unreadable") {
      unreadableCodeOwnersPaths.push(location.label);
      break;
    }
  }

  if (!hasCodeOwners && unreadableCodeOwnersPaths.length > 0) {
    findings.push({
      id: FINDING_IDS.codeownersUnreadable,
      severity: "medium",
      title: "CODEOWNERS locations could not be inspected",
      evidence: `Could not inspect supported CODEOWNERS location(s): ${unreadableCodeOwnersPaths.join(", ")}.`,
      recommendation: "Check directory and file permissions so RELAY can determine whether maintainer ownership is documented."
    });
  } else if (!hasCodeOwners) {
    findings.push({
      id: FINDING_IDS.codeownersMissing,
      severity: "medium",
      title: "A CODEOWNERS file was not detected",
      evidence: "No regular CODEOWNERS file was found in .github/CODEOWNERS, CODEOWNERS, or docs/CODEOWNERS.",
      recommendation: "Add a CODEOWNERS file in one of GitHub's supported locations to make code review ownership explicit."
    });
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
  let hasLicenseFile = false;
  let licenseDirectoryReadError: string | undefined;

  try {
    hasLicenseFile = readdirSync(root, { withFileTypes: true })
      .some((entry) => entry.isFile() && recognizedLicenseFiles.has(entry.name.toLowerCase()));
  } catch (error) {
    licenseDirectoryReadError = filesystemErrorMessage(error);
  }

  if (licenseDirectoryReadError !== undefined) {
    findings.push({
      id: FINDING_IDS.licenseDirectoryUnreadable,
      severity: "high",
      title: "Root license files could not be inspected",
      evidence: `Could not inspect the repository root while checking for license files: ${licenseDirectoryReadError}`,
      recommendation: "Check repository directory permissions and ensure the audit process can list the root directory."
    });
  } else if (!hasLicenseFile) {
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
  const rootSearchable = canSearchDirectory(root);
  const detectedNodeMarkers = rootSearchable
    ? nodeProjectMarkers.filter((marker) => inspectFile(join(root, marker)).status === "file")
    : [];
  findings.push(...inspectPythonContinuity(root));
  if (rootSearchable) findings.push(...inspectGoContinuity(root));
  const packageInspection = inspectFile(packagePath);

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
    if (rootSearchable) {
      findings.push({
        id: FINDING_IDS.nodePackageJsonUnreadable,
        severity: "high",
        title: "package.json could not be inspected",
        evidence: packageInspection.error,
        recommendation: "Check directory permissions and ensure the audit process can inspect the root package.json."
      });
    }
  } else {
    let packageContent: string | undefined;

    try {
      const packageRead = readRegularFileNoFollow(packagePath);
      if (packageRead.status !== "present") {
        const isNotFile = packageRead.status === "not-file";
        findings.push({
          id: isNotFile ? FINDING_IDS.nodePackageJsonNotFile : FINDING_IDS.nodePackageJsonUnreadable,
          severity: "high",
          title: isNotFile ? "package.json is not a regular file" : "package.json could not be read",
          evidence: isNotFile
            ? "The root package.json changed to a non-regular file while it was being inspected."
            : "The root package.json could not be safely opened and read.",
          recommendation: isNotFile
            ? "Replace package.json with a regular JSON file inside the repository."
            : "Check file permissions and ensure the audit process can read the root package.json."
        });
      } else {
        packageContent = packageRead.content.replace(/^\uFEFF/, "");
      }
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

  const githubPath = join(root, ".github");
  const workflowsPath = join(githubPath, "workflows");
  const githubInspection = inspectDirectory(githubPath);
  const workflowsInspection = githubInspection.status === "directory"
    ? inspectDirectory(workflowsPath)
    : undefined;
  let hasWorkflowFile = false;
  let workflowReadError: string | undefined;

  if (workflowsInspection?.status === "directory") {
    try {
      hasWorkflowFile = readdirSync(workflowsPath, { withFileTypes: true })
        .some((entry) => entry.isFile() && /^.+\.ya?ml$/i.test(entry.name));
    } catch (error) {
      workflowReadError = filesystemErrorMessage(error);
    }
  }

  if (!hasWorkflowFile) {
    let evidence: string;

    if (githubInspection.status === "missing") {
      evidence = "The .github directory is missing.";
    } else if (githubInspection.status === "not-directory") {
      evidence = "The .github path exists but is not a regular, non-symlink directory.";
    } else if (githubInspection.status === "unreadable") {
      evidence = `Could not inspect the .github directory: ${githubInspection.error}`;
    } else if (workflowsInspection?.status === "missing") {
      evidence = "The .github/workflows directory is missing.";
    } else if (workflowsInspection?.status === "not-directory") {
      evidence = "The .github/workflows path exists but is not a regular, non-symlink directory.";
    } else if (workflowsInspection?.status === "unreadable") {
      evidence = `Could not inspect .github/workflows: ${workflowsInspection.error}`;
    } else if (workflowReadError !== undefined) {
      evidence = `Could not read .github/workflows directory: ${workflowReadError}`;
    } else {
      evidence = "No .yml or .yaml workflow files were found in .github/workflows.";
    }

    findings.push({
      id: FINDING_IDS.githubActionsMissing,
      severity: "low",
      title: "GitHub Actions workflow files were not detected",
      evidence,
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
