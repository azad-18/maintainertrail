import {
  lstatSync,
  readdirSync,
  statSync
} from "node:fs";
import { join, resolve } from "node:path";
import { canSearchDirectory, inspectRootFile, readRegularFileNoFollow } from "./filesystem.js";
import { auditRepository } from "./audit.js";
import { analyzeContinuity } from "./continuity.js";
import { HANDOFF_REPORT_SCHEMA_VERSION } from "./handoff-types.js";
import type {
  HandoffDirectoryStatus,
  HandoffDocumentName,
  HandoffEcosystem,
  HandoffEcosystemId,
  HandoffFileStatus,
  HandoffPackageStatus,
  HandoffReport,
  HandoffScriptName
} from "./handoff-types.js";

const nodeProjectMarkers = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  ".nvmrc",
  ".node-version"
] as const;

const ecosystemRootMarkers: Record<HandoffEcosystemId, readonly string[]> = {
  dotnet: ["Directory.Build.props", "global.json"],
  go: ["go.mod", "go.sum"],
  java: ["build.gradle", "build.gradle.kts", "gradlew", "mvnw", "pom.xml", "settings.gradle", "settings.gradle.kts"],
  nodejs: ["package.json", ...nodeProjectMarkers],
  php: ["composer.json", "composer.lock"],
  python: [
    "Pipfile",
    "Pipfile.lock",
    "environment.yml",
    "poetry.lock",
    "pyproject.toml",
    "requirements.txt",
    "setup.cfg",
    "setup.py",
    "tox.ini",
    "uv.lock"
  ],
  ruby: [".ruby-version", "Gemfile", "Gemfile.lock"],
  rust: ["Cargo.lock", "Cargo.toml"]
};

const ecosystemRootSuffixes: Partial<Record<HandoffEcosystemId, readonly string[]>> = {
  dotnet: [".csproj", ".fsproj", ".sln", ".slnx", ".vbproj"],
  ruby: [".gemspec"]
};

function inspectEcosystems(root: string, rootSearchable: boolean): HandoffEcosystem[] | undefined {
  if (!rootSearchable) return undefined;

  let regularRootFiles: string[];
  try {
    regularRootFiles = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return undefined;
  }

  const ecosystems: HandoffEcosystem[] = [];

  for (const id of Object.keys(ecosystemRootMarkers).sort() as HandoffEcosystemId[]) {
    const exactMarkers = ecosystemRootMarkers[id];
    const suffixes = ecosystemRootSuffixes[id] ?? [];
    const markers = regularRootFiles.filter((name) => {
      const lowerName = name.toLowerCase();
      return exactMarkers.some((marker) => marker.toLowerCase() === lowerName)
        || suffixes.some((suffix) => lowerName.endsWith(suffix));
    });

    if (markers.length > 0) {
      ecosystems.push({ id, markers: [...new Set(markers)].sort() });
    }
  }

  return ecosystems;
}

const recognizedScripts: readonly HandoffScriptName[] = [
  "build",
  "dev",
  "format",
  "lint",
  "start",
  "test",
  "typecheck"
];

const documentationFiles: Record<HandoffDocumentName, string> = {
  readme: "README.md",
  contributing: "CONTRIBUTING.md",
  security: "SECURITY.md",
  changelog: "CHANGELOG.md"
};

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

function filesystemErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
}

function fileStatus(path: string): HandoffFileStatus {
  try {
    return lstatSync(path).isFile() ? "present" : "not-file";
  } catch (error) {
    const code = filesystemErrorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return "missing";
    }
    return "unreadable";
  }
}

function directoryStatus(path: string): HandoffDirectoryStatus {
  try {
    return lstatSync(path).isDirectory() ? "available" : "not-directory";
  } catch (error) {
    const code = filesystemErrorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return "missing";
    }
    return "unreadable";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inspectPackageJson(root: string): {
  status: HandoffPackageStatus;
  scripts: HandoffScriptName[];
} {
  const path = join(root, "package.json");
  const initialStatus = fileStatus(path);

  if (initialStatus !== "present") {
    return { status: initialStatus, scripts: [] };
  }

  const readResult = readRegularFileNoFollow(path);
  if (readResult.status !== "present") {
    return { status: readResult.status, scripts: [] };
  }

  try {
    const parsed: unknown = JSON.parse(readResult.content.replace(/^\uFEFF/, ""));
    if (!isRecord(parsed)) {
      return { status: "invalid", scripts: [] };
    }

    const scripts = isRecord(parsed.scripts) ? parsed.scripts : {};
    const availableScripts = recognizedScripts
      .filter((name) => typeof scripts[name] === "string" && (scripts[name] as string).trim().length > 0)
      .sort();

    return { status: "present", scripts: availableScripts };
  } catch {
    return { status: "invalid", scripts: [] };
  }
}

function inspectWorkflows(root: string): {
  directory: HandoffDirectoryStatus;
  files: string[];
} {
  const githubPath = join(root, ".github");
  const githubStatus = directoryStatus(githubPath);

  if (githubStatus !== "available") {
    return { directory: githubStatus, files: [] };
  }

  const workflowsPath = join(githubPath, "workflows");
  const workflowsStatus = directoryStatus(workflowsPath);
  if (workflowsStatus !== "available") {
    return { directory: workflowsStatus, files: [] };
  }

  try {
    const files = readdirSync(workflowsPath, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^.+\.ya?ml$/i.test(entry.name))
      .map((entry) => ".github/workflows/" + entry.name)
      .sort();

    return { directory: "available", files };
  } catch {
    return { directory: "unreadable", files: [] };
  }
}

function inspectCodeowners(root: string): {
  path: string | null;
  status: "present" | "missing" | "unreadable";
} {
  const locations: Array<{ path: string; parent?: string }> = [
    { path: ".github/CODEOWNERS", parent: ".github" },
    { path: "CODEOWNERS" },
    { path: "docs/CODEOWNERS", parent: "docs" }
  ];
  for (const location of locations) {
    if (location.parent !== undefined) {
      const parentStatus = directoryStatus(join(root, location.parent));
      if (parentStatus === "unreadable") {
        return { path: null, status: "unreadable" };
      }
      if (parentStatus !== "available") {
        continue;
      }
    }

    const status = fileStatus(join(root, location.path));
    if (status === "present") {
      return { path: location.path, status: "present" };
    }
    if (status === "unreadable") {
      return { path: null, status: "unreadable" };
    }
  }

  return { path: null, status: "missing" };
}

function inspectLicense(root: string): {
  directory: "available" | "unreadable";
  path: string | null;
} {
  try {
    const names = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile() && recognizedLicenseFiles.has(entry.name.toLowerCase()))
      .map((entry) => entry.name)
      .sort();

    return {
      directory: "available",
      path: names.length > 0 ? names[0] ?? null : null
    };
  } catch {
    return { directory: "unreadable", path: null };
  }
}

export function buildHandoffReport(directory: string): HandoffReport {
  const root = resolve(directory);

  // The selected target itself may be a symlink because the caller chose it explicitly.
  let isDirectory = false;
  try {
    isDirectory = statSync(root).isDirectory();
  } catch {
    isDirectory = false;
  }
  if (!isDirectory) {
    throw new Error("Target directory does not exist or is not a directory: " + root);
  }

  const rootSearchable = canSearchDirectory(root);
  const packagePathStatus = fileStatus(join(root, "package.json"));
  const packageInspection = inspectPackageJson(root);
  const hasNodeMarker = rootSearchable
    && nodeProjectMarkers.some((marker) => fileStatus(join(root, marker)) === "present");
  const packageConfirmsNode = packagePathStatus === "present" || packagePathStatus === "not-file";
  const ecosystem = packageConfirmsNode || hasNodeMarker ? "nodejs" : "unknown";
  const ecosystems = inspectEcosystems(root, rootSearchable);

  const documents = Object.fromEntries(
    Object.entries(documentationFiles).map(([name, filename]) => {
      const status = inspectRootFile(root, filename).status;
      return [name, status === "file" ? "present" : status];
    })
  ) as Record<HandoffDocumentName, HandoffFileStatus>;

  const workflows = inspectWorkflows(root);
  const codeowners = inspectCodeowners(root);
  const license = inspectLicense(root);
  const audit = auditRepository(root);

  return {
    schemaVersion: HANDOFF_REPORT_SCHEMA_VERSION,
    target: root,
    project: {
      ecosystem,
      ...(ecosystems === undefined ? {} : { ecosystems }),
      packageJson: packageInspection.status,
      scripts: packageInspection.scripts
    },
    operations: {
      workflowsDirectory: workflows.directory,
      workflows: workflows.files
    },
    maintainers: {
      codeownersPath: codeowners.path,
      codeownersStatus: codeowners.status
    },
    continuity: {
      documents,
      licenseDirectory: license.directory,
      licensePath: license.path
    },
    gaps: audit.findings.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      title: finding.title,
      evidence: finding.evidence,
      recommendation: finding.recommendation
    })),
    gapSummary: audit.summary,
    maintainerContinuity: analyzeContinuity(root)
  };
}
