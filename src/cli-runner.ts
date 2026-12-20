import { auditRepository } from "./audit.js";
import { buildHandoffReport } from "./handoff.js";
import { createHandoffPackage, verifyHandoffPackage } from "./handoff-package.js";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import { validatePluginPackages } from "./plugin-manifest.js";
import { RELAY_VERSION } from "./version.js";
import type { FindingSeverity } from "./types.js";

interface CliOutput {
  log: (message: string) => void;
  error: (message: string) => void;
}

const auditUsage = "Usage: relay audit <directory> [--json] [--fail-on <low|medium|high>]";
const handoffUsage = "Usage: relay handoff <directory> [--json | --output <directory>] | relay handoff verify <package-directory>";
const pluginUsage = "Usage: relay plugin validate <plugin-package-directory> [another-package-directory ...]";
const usage = auditUsage;
const severityRank: Record<FindingSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3
};

function printHelp(output: CliOutput): void {
  output.log(auditUsage);
  output.log(handoffUsage);
  output.log(pluginUsage);
  output.log("Audit a local repository and print evidence-backed continuity findings.");
  output.log("Generate a maintainer handoff inventory as Markdown or JSON.");
  output.log("Use --output <directory> to create a new handoff package directory.");
  output.log("Use handoff verify <package-directory> to validate a generated package.");
  output.log("Use --fail-on <severity> with audit to exit nonzero at the selected severity.");
  output.log("Use plugin validate <directory> [more directories ...] to preflight explicit plugin packages without loading them.");
  output.log("Use --version to print the installed RELAY version.");
}

function runPluginValidation(directories: string[], output: CliOutput): number {
  if (directories.length === 0 || directories.some((directory) =>
    directory.length === 0 || directory.startsWith("--")
  )) {
    output.error("Error: provide one or more plugin package directory paths; options are not supported.");
    output.log(pluginUsage);
    return 1;
  }

  try {
    const packages = validatePluginPackages(directories);
    output.log("Plugin packages valid: " + packages.length);
    for (const plugin of packages) {
      output.log("Plugin: " + plugin.manifest.id + "@" + plugin.manifest.version);
      output.log("Manifest: " + plugin.manifestPath);
      output.log("Checks: " + plugin.manifest.checks.map((check) => check.id).join(", "));
      output.log("Entrypoint exists and is a regular file: " + plugin.manifest.entrypoint);
    }
    output.log("Plugin code was not loaded or executed.");
    return 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Plugin manifest validation failed.");
    return 1;
  }
}

function runHandoffVerification(directory: string, args: string[], output: CliOutput): number {
  if (args.length !== 0) {
    output.error("Error: handoff verify accepts only a package directory.");
    output.log(handoffUsage);
    return 1;
  }

  try {
    const result = verifyHandoffPackage(directory);
    output.log("Handoff package verified: " + directory);
    output.log("Files: " + result.files.join(", "));
    return 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Handoff package verification failed.");
    return 1;
  }
}

function runHandoff(directory: string, args: string[], output: CliOutput): number {
  let json = false;
  let outputDirectory: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];

    if (option === "--json" && !json && outputDirectory === undefined) {
      json = true;
      continue;
    }

    if (option === "--output" && outputDirectory === undefined && !json) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        output.error("Error: --output requires a directory path.");
        output.log(handoffUsage);
        return 1;
      }
      outputDirectory = value;
      index += 1;
      continue;
    }

    output.error("Error: handoff accepts either --json or one --output <directory> option.");
    output.log(handoffUsage);
    return 1;
  }

  try {
    if (outputDirectory !== undefined) {
      const result = createHandoffPackage(directory, outputDirectory);
      output.log("Handoff package created: " + result.outputDirectory);
      output.log("Files: " + result.files.join(", "));
      return 0;
    }

    const report = buildHandoffReport(directory);
    output.log(json ? JSON.stringify(report, null, 2) : renderHandoffMarkdown(report));
    return 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Handoff report generation failed.");
    return 1;
  }
}

export function runCli(args: string[], output: CliOutput = {
  log: (message) => console.log(message),
  error: (message) => console.error(message)
}): number {
  const versionRequested = args.length === 1 && ["--version", "-V"].includes(args[0] ?? "");
  if (versionRequested) {
    output.log(RELAY_VERSION);
    return 0;
  }

  const helpRequested = (args.length === 1 && ["--help", "-h"].includes(args[0] ?? ""))
    || (args.length === 2
      && ["audit", "handoff", "plugin"].includes(args[0] ?? "")
      && ["--help", "-h"].includes(args[1] ?? ""));

  if (helpRequested) {
    printHelp(output);
    return 0;
  }

  if (args[0] === "plugin") {
    if (args[1] !== "validate") {
      output.error('Error: expected "plugin validate".');
      output.log(pluginUsage);
      return 1;
    }
    return runPluginValidation(args.slice(2), output);
  }

  if (args[0] === "handoff") {
    if (args[1] === "verify") {
      const packageDirectory = args[2];
      if (!packageDirectory || packageDirectory.startsWith("--")) {
        output.error("Error: provide a handoff package directory.");
        output.log(handoffUsage);
        return 1;
      }
      return runHandoffVerification(packageDirectory, args.slice(3), output);
    }

    const directory = args[1];
    if (!directory || directory.startsWith("--")) {
      output.error("Error: provide a target directory.");
      output.log(handoffUsage);
      return 1;
    }
    return runHandoff(directory, args.slice(2), output);
  }

  if (args[0] !== "audit") {
    output.error('Error: expected the "audit", "handoff", or "plugin" command.');
    output.log(usage);
    output.log(handoffUsage);
    output.log(pluginUsage);
    return 1;
  }

  const directory = args[1];
  if (!directory || directory.startsWith("--")) {
    output.error("Error: provide a target directory.");
    output.log(usage);
    return 1;
  }

  let json = false;
  let failOn: FindingSeverity | undefined;

  const invalidOptions = (): number => {
    output.error("Error: expected --json and/or --fail-on <low|medium|high>.");
    output.log(usage);
    return 1;
  };

  for (let index = 2; index < args.length; index += 1) {
    const option = args[index];

    if (option === "--json") {
      if (json) {
        return invalidOptions();
      }
      json = true;
      continue;
    }

    if (option === "--fail-on") {
      if (failOn !== undefined) {
        return invalidOptions();
      }

      const severity = args[index + 1];
      if (severity !== "low" && severity !== "medium" && severity !== "high") {
        return invalidOptions();
      }

      failOn = severity;
      index += 1;
      continue;
    }

    return invalidOptions();
  }

  try {
    const report = auditRepository(directory);
    if (json) {
      output.log(JSON.stringify(report, null, 2));
    } else {
      output.log("RELAY audit: " + report.target);
      output.log("Findings: " + report.summary.total + " (high " + report.summary.high
        + ", medium " + report.summary.medium + ", low " + report.summary.low + ")");
      for (const finding of report.findings) {
        output.log("\n[" + finding.severity.toUpperCase() + "] " + finding.title);
        output.log("Evidence: " + finding.evidence);
        output.log("Recommendation: " + finding.recommendation);
      }
    }

    const threshold = failOn;
    const thresholdReached = threshold !== undefined && report.findings.some(
      (finding) => severityRank[finding.severity] >= severityRank[threshold]
    );

    return thresholdReached ? 1 : 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Audit failed.");
    return 1;
  }
}
