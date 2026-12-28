import { auditRepository } from "./audit.js";
import { analyzeContinuity } from "./continuity.js";
import { buildHandoffReport } from "./handoff.js";
import { gapChanges, handoffComparisonJson, renderHandoffComparison } from "./handoff-compare.js";
import { createHandoffPackage, verifyHandoffPackage } from "./handoff-package.js";
import { renderHandoffMarkdown } from "./handoff-markdown.js";
import { validatePluginPackages } from "./plugin-manifest.js";
import { RELAY_VERSION } from "./version.js";
import type { FindingSeverity } from "./types.js";

interface CliOutput {
  log: (message: string) => void;
  error: (message: string) => void;
}

interface ParsedArguments {
  positionals: string[];
  options: string[];
  literalOptionValueIndexes: Set<number>;
}

const CLI_ERROR_EXIT_CODE = 2;
const auditUsage = "Usage: relay audit <directory> [--json] [--fail-on <low|medium|high>]";
const handoffUsage = "Usage: relay handoff <directory> [--json | --output <directory>] | relay handoff verify <package-directory>";
const handoffCompareUsage = "Usage: relay handoff compare <baseline-package> <current-package>";
const pluginUsage = "Usage: relay plugin validate <plugin-package-directory> [another-package-directory ...]";
const continuityUsage = "Usage: relay continuity <directory> [--json] [--as-of YYYY-MM-DD]";
const usage = auditUsage;
const severityRank: Record<FindingSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3
};

function printHelp(output: CliOutput): void {
  output.log(auditUsage);
  output.log(handoffUsage);
  output.log(handoffCompareUsage + " [--json] [--inventory] [--fail-on-regression <low|medium|high>]");
  output.log(pluginUsage);
  output.log(continuityUsage);
  output.log("Audit a local repository and print evidence-backed continuity findings.");
  output.log("Generate a maintainer handoff inventory as Markdown or JSON.");
  output.log("Use --output <directory> to create a new handoff package directory.");
  output.log("Use handoff verify <package-directory> to validate a generated package.");
  output.log("Use handoff compare <baseline-package> <current-package> to compare recorded continuity gaps.");
  output.log("Add --inventory to compare workflows, CODEOWNERS and document statuses.");
  output.log("Use --fail-on-regression with compare to exit 1 for new or worsened gaps at or above the threshold.");
  output.log("Use --fail-on <severity> with audit to exit nonzero at the selected severity.");
  output.log("Use plugin validate <directory> [more directories ...] to preflight explicit plugin packages without loading them.");
  output.log("Use continuity <directory> to analyze declared maintainer ownership, backup coverage and knowledge references.");
  output.log("Use --as-of YYYY-MM-DD to enable deterministic review-staleness checks.");
  output.log("Use --version to print the installed RELAY version.");
}

/**
 * Recognizes help flags anywhere they are not being consumed as an option value.
 * A POSIX -- delimiter ends option parsing, including help-flag recognition.
 */
function hasHelpFlag(args: string[]): boolean {
  let positionalOnly = false;

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? "";

    if (!positionalOnly && token === "--") {
      positionalOnly = true;
      continue;
    }
    if (positionalOnly) {
      continue;
    }

    if (token === "--output" || token === "--fail-on" ||
        (args[0] === "handoff" && args[1] === "compare" && token === "--fail-on-regression") ||
        (args[0] === "continuity" && token === "--as-of")) {
      if (args[index + 1] === "--") {
        positionalOnly = true;
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }

    if (token === "--help" || token === "-h") {
      return true;
    }
  }

  return false;
}

/**
 * Separates positional arguments from option tokens while honoring the POSIX
 * end-of-options delimiter. Value options consume their next token; a delimiter
 * between an option and its value permits a literal value beginning with "-".
 */
function splitArguments(args: string[], valueOptions: readonly string[] = []): ParsedArguments {
  const positionals: string[] = [];
  const options: string[] = [];
  const literalOptionValueIndexes = new Set<number>();
  let positionalOnly = false;

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? "";

    if (!positionalOnly && token === "--") {
      positionalOnly = true;
      continue;
    }

    if (!positionalOnly && valueOptions.includes(token)) {
      let value = args[index + 1];
      let literalValue = false;

      if (value === "--") {
        positionalOnly = true;
        literalValue = true;
        value = args[index + 2];
        index += 2;
      } else {
        index += 1;
      }

      options.push(token, value ?? "");
      if (literalValue) {
        literalOptionValueIndexes.add(options.length - 1);
      }
      continue;
    }

    if (!positionalOnly && token.startsWith("-")) {
      options.push(token);
    } else {
      positionals.push(token);
    }
  }

  return { positionals, options, literalOptionValueIndexes };
}

function runPluginValidation(directories: string[], output: CliOutput): number {
  if (directories.length === 0 || directories.some((directory) => directory.length === 0)) {
    output.error("Error: provide one or more plugin package directory paths; options are not supported.");
    output.log(pluginUsage);
    return CLI_ERROR_EXIT_CODE;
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
    return CLI_ERROR_EXIT_CODE;
  }
}

function runHandoffVerification(directory: string, output: CliOutput): number {
  try {
    const result = verifyHandoffPackage(directory);
    output.log("Handoff package verified: " + directory);
    output.log("Files: " + result.files.join(", "));
    return 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Handoff package verification failed.");
    return CLI_ERROR_EXIT_CODE;
  }
}

function hasRegression(changes: ReturnType<typeof gapChanges>, threshold: FindingSeverity): boolean {
  const minimum = severityRank[threshold];
  return changes.added.some(gap => severityRank[gap.severity] >= minimum) ||
    changes.changed.some(({ before, after }) =>
      severityRank[after.severity] > severityRank[before.severity] &&
      severityRank[after.severity] >= minimum
    );
}

function runHandoffComparison(
  baselinePath: string,
  currentPath: string,
  options: { inventory: boolean; json: boolean; threshold: FindingSeverity | undefined },
  output: CliOutput
): number {
  const verify = (path: string, label: string) => {
    try {
      return verifyHandoffPackage(path).report;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Handoff package verification failed.";
      throw new Error(label + " package: " + (options.json ? "verification failed." : message));
    }
  };

  try {
    const baseline = verify(baselinePath, "Baseline");
    const current = verify(currentPath, "Current");
    const changes = gapChanges(baseline, current);
    output.log(options.json
      ? JSON.stringify(handoffComparisonJson(baseline, current, options.inventory, changes))
      : renderHandoffComparison(baseline, current, options.inventory, changes));
    return options.threshold && hasRegression(changes, options.threshold) ? 1 : 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Handoff comparison failed.");
    return CLI_ERROR_EXIT_CODE;
  }
}

function runHandoff(directory: string, parsed: ParsedArguments, output: CliOutput): number {
  let json = false;
  let outputDirectory: string | undefined;

  for (let index = 0; index < parsed.options.length; index += 1) {
    const option = parsed.options[index];

    if (option === "--json" && !json && outputDirectory === undefined) {
      json = true;
      continue;
    }

    if (option === "--output" && outputDirectory === undefined && !json) {
      const value = parsed.options[index + 1];
      const valueIndex = index + 1;
      const literalValue = parsed.literalOptionValueIndexes.has(valueIndex);
      if (!value || (!literalValue && value.startsWith("-"))) {
        output.error("Error: --output requires a directory path. Use --output -- <path> for paths beginning with '-'.");
        output.log(handoffUsage);
        return CLI_ERROR_EXIT_CODE;
      }
      outputDirectory = value;
      index += 1;
      continue;
    }

    output.error("Error: handoff accepts either --json or one --output <directory> option.");
    output.log(handoffUsage);
    return CLI_ERROR_EXIT_CODE;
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
    return CLI_ERROR_EXIT_CODE;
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

  if (hasHelpFlag(args)) {
    printHelp(output);
    return 0;
  }

  if (args[0] === "continuity") {
    const parsed = splitArguments(args.slice(1), ["--as-of"]);
    if (parsed.positionals.length !== 1) {
      output.error("Error: continuity accepts exactly one target directory.");
      output.log(continuityUsage);
      return CLI_ERROR_EXIT_CODE;
    }
    let json = false;
    let asOf: string | undefined;
    for (let index = 0; index < parsed.options.length; index += 1) {
      const option = parsed.options[index];
      if (option === "--json" && !json) { json = true; continue; }
      if (option === "--as-of" && asOf === undefined) {
        const value = parsed.options[index + 1];
        if (!value || parsed.literalOptionValueIndexes.has(index + 1)) {
          output.error("Error: --as-of requires a YYYY-MM-DD date.");
          return CLI_ERROR_EXIT_CODE;
        }
        asOf = value;
        index += 1;
        continue;
      }
      output.error("Error: unknown or duplicate continuity option.");
      output.log(continuityUsage);
      return CLI_ERROR_EXIT_CODE;
    }
    try {
      const report = analyzeContinuity(parsed.positionals[0] ?? "", asOf ? { asOf } : {});
      if (json) output.log(JSON.stringify(report, null, 2));
      else {
        output.log("MaintainerTrail continuity: " + report.target);
        output.log("Manifest: " + report.manifestStatus + " (" + report.manifestPath + ")");
        output.log("Findings: " + report.summary.total + " (high " + report.summary.high
          + ", medium " + report.summary.medium + ", low " + report.summary.low + ")");
        for (const finding of report.findings) {
          output.log("\n[" + finding.severity.toUpperCase() + "] " + finding.title);
          output.log("Evidence: " + finding.evidence);
          output.log("Recommendation: " + finding.recommendation);
        }
      }
      return 0;
    } catch (error) {
      output.error(error instanceof Error ? error.message : "Continuity analysis failed.");
      return CLI_ERROR_EXIT_CODE;
    }
  }

  if (args[0] === "plugin") {
    if (args[1] !== "validate") {
      output.error('Error: expected "plugin validate".');
      output.log(pluginUsage);
      return CLI_ERROR_EXIT_CODE;
    }

    const parsed = splitArguments(args.slice(2));
    if (parsed.positionals.length === 0 || parsed.options.length > 0) {
      output.error("Error: provide one or more plugin package directory paths; options are not supported.");
      output.log(pluginUsage);
      return CLI_ERROR_EXIT_CODE;
    }

    return runPluginValidation(parsed.positionals, output);
  }

  if (args[0] === "handoff") {
    if (args[1] === "compare") {
      const parsed = splitArguments(args.slice(2), ["--fail-on-regression"]);
      const thresholdIndex = parsed.options.indexOf("--fail-on-regression");
      let threshold: FindingSeverity | undefined;
      if (thresholdIndex !== -1) {
        const value = parsed.options[thresholdIndex + 1];
        if (parsed.literalOptionValueIndexes.has(thresholdIndex + 1) ||
            (value !== "low" && value !== "medium" && value !== "high")) {
          output.error("Error: --fail-on-regression requires low, medium or high.");
          return CLI_ERROR_EXIT_CODE;
        }
        threshold = value;
        parsed.options.splice(thresholdIndex, 2);
        if (parsed.options.includes("--fail-on-regression")) {
          output.error("Error: duplicate --fail-on-regression option.");
          return CLI_ERROR_EXIT_CODE;
        }
      }
      const [baseline, current] = parsed.positionals;
      const flags = new Set(parsed.options);
      const json = flags.has("--json");
      const invalidFlags = flags.size !== parsed.options.length ||
        parsed.options.some(flag => flag !== "--json" && flag !== "--inventory");
      if (!baseline || !current || parsed.positionals.length !== 2 || invalidFlags) {
        output.error(invalidFlags
          ? "Error: unknown or duplicate comparison option."
          : "Error: handoff compare accepts exactly two package directories.");
        if (!json) output.log(handoffCompareUsage);
        return CLI_ERROR_EXIT_CODE;
      }
      return runHandoffComparison(baseline, current, { inventory: flags.has("--inventory"), json, threshold }, output);
    }

    if (args[1] === "verify") {
      const parsed = splitArguments(args.slice(2));
      if (parsed.positionals.length === 0) {
        output.error("Error: provide a handoff package directory.");
        output.log(handoffUsage);
        return CLI_ERROR_EXIT_CODE;
      }
      if (parsed.positionals.length !== 1 || parsed.options.length > 0) {
        output.error("Error: handoff verify accepts only a package directory.");
        output.log(handoffUsage);
        return CLI_ERROR_EXIT_CODE;
      }
      return runHandoffVerification(parsed.positionals[0] ?? "", output);
    }

    const parsed = splitArguments(args.slice(1), ["--output", "--fail-on"]);
    if (parsed.positionals.length === 0) {
      output.error("Error: provide a target directory.");
      output.log(handoffUsage);
      return CLI_ERROR_EXIT_CODE;
    }
    if (parsed.positionals.length !== 1) {
      output.error("Error: handoff accepts exactly one target directory.");
      output.log(handoffUsage);
      return CLI_ERROR_EXIT_CODE;
    }

    const directory = parsed.positionals[0] ?? "";
    return runHandoff(directory, {
      positionals: [],
      options: parsed.options,
      literalOptionValueIndexes: parsed.literalOptionValueIndexes
    }, output);
  }

  if (args[0] !== "audit") {
    output.error('Error: expected the "audit", "handoff", "continuity", or "plugin" command.');
    output.log(usage);
    output.log(handoffUsage);
    output.log(continuityUsage);
    output.log(pluginUsage);
    return CLI_ERROR_EXIT_CODE;
  }

  const parsed = splitArguments(args.slice(1), ["--fail-on"]);
  let json = false;
  let failOn: FindingSeverity | undefined;

  const invalidOptions = (): number => {
    output.error("Error: expected --json and/or --fail-on <low|medium|high>.");
    output.log(usage);
    return CLI_ERROR_EXIT_CODE;
  };

  for (let index = 0; index < parsed.options.length; index += 1) {
    const option = parsed.options[index];

    if (option === "--json") {
      if (json) {
        return invalidOptions();
      }
      json = true;
      continue;
    }

    if (option === "--fail-on" && failOn === undefined) {
      const severity = parsed.options[index + 1];
      const valueIndex = index + 1;
      const literalValue = parsed.literalOptionValueIndexes.has(valueIndex);
      if (!severity || (!literalValue && severity.startsWith("-"))
        || (severity !== "low" && severity !== "medium" && severity !== "high")) {
        return invalidOptions();
      }

      failOn = severity;
      index += 1;
      continue;
    }

    return invalidOptions();
  }

  if (parsed.positionals.length !== 1) {
    output.error("Error: provide exactly one target directory.");
    output.log(usage);
    return CLI_ERROR_EXIT_CODE;
  }

  const directory = parsed.positionals[0] ?? "";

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

    // Exit code 1 is reserved exclusively for a completed audit that breaches
    // the configured threshold. Usage and execution errors always return 2.
    return thresholdReached ? 1 : 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Audit failed.");
    return CLI_ERROR_EXIT_CODE;
  }
}
