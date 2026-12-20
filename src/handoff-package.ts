import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { buildHandoffReport } from "./handoff.js";
import { renderHandoffMarkdown } from "./handoff-markdown.js";

export const HANDOFF_PACKAGE_SCHEMA_VERSION = "1.0" as const;

export interface HandoffPackageManifest {
  schemaVersion: typeof HANDOFF_PACKAGE_SCHEMA_VERSION;
  handoffReportSchemaVersion: string;
  files: Array<{
    path: "handoff.json" | "handoff.md";
    sha256: string;
  }>;
}

export interface HandoffPackageResult {
  outputDirectory: string;
  files: string[];
}

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function pathIsInside(parent: string, candidate: string): boolean {
  const pathFromParent = relative(parent, candidate);
  return pathFromParent === "" || (
    pathFromParent !== ".."
    && !pathFromParent.startsWith(".." + sep)
    && !isAbsolute(pathFromParent)
  );
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error
      && (error as { code?: unknown }).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

export function createHandoffPackage(
  targetDirectory: string,
  outputDirectory: string
): HandoffPackageResult {
  const targetPath = resolve(targetDirectory);
  const targetRealPath = realpathSync(targetPath);

  if (!lstatSync(targetRealPath).isDirectory()) {
    throw new Error("Target directory is not a directory: " + targetPath);
  }

  if (!outputDirectory.trim()) {
    throw new Error("Output directory must not be empty.");
  }

  const requestedOutputPath = resolve(outputDirectory);
  const outputName = basename(requestedOutputPath);
  if (!outputName || outputName === "." || outputName === "..") {
    throw new Error("Output directory must have a valid directory name.");
  }

  const outputParent = realpathSync(dirname(requestedOutputPath));
  if (!lstatSync(outputParent).isDirectory()) {
    throw new Error("Output parent is not a directory: " + outputParent);
  }

  const destination = resolve(outputParent, outputName);
  if (pathIsInside(targetRealPath, destination)) {
    throw new Error("Output directory must be outside the target repository.");
  }

  if (pathExists(destination)) {
    throw new Error("Output directory already exists; refusing to overwrite: " + destination);
  }

  const report = buildHandoffReport(targetDirectory);
  const json = JSON.stringify(report, null, 2) + "\n";
  const renderedMarkdown = renderHandoffMarkdown(report);
  const markdown = renderedMarkdown.endsWith("\n") ? renderedMarkdown : renderedMarkdown + "\n";
  const manifest: HandoffPackageManifest = {
    schemaVersion: HANDOFF_PACKAGE_SCHEMA_VERSION,
    handoffReportSchemaVersion: report.schemaVersion,
    files: [
      { path: "handoff.json", sha256: sha256(json) },
      { path: "handoff.md", sha256: sha256(markdown) }
    ]
  };
  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";

  mkdirSync(destination, { mode: 0o700 });

  try {
    writeFileSync(join(destination, "handoff.json"), json, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
    writeFileSync(join(destination, "handoff.md"), markdown, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
    writeFileSync(join(destination, "manifest.json"), manifestJson, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600
    });
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }

  return {
    outputDirectory: destination,
    files: ["handoff.json", "handoff.md", "manifest.json"]
  };
}
