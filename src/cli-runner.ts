import { auditRepository } from "./audit.js";
import { RELAY_VERSION } from "./version.js";
import type { FindingSeverity } from "./types.js";

interface CliOutput {
  log: (message: string) => void;
  error: (message: string) => void;
}

const usage = "Usage: relay audit <directory> [--json] [--fail-on <low|medium|high>]";
const severityRank: Record<FindingSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3
};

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
    || (args.length === 2 && args[0] === "audit" && ["--help", "-h"].includes(args[1] ?? ""));

  if (helpRequested) {
    output.log(usage);
    output.log("Audit a local repository and print evidence-backed continuity findings.");
    output.log("Use --fail-on <severity> to exit nonzero when findings meet or exceed low, medium, or high.");
    output.log("Use --version to print the installed RELAY version.");
    return 0;
  }

  if (args[0] !== "audit") {
    output.error('Error: expected the "audit" command.');
    output.log(usage);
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
      output.log(`RELAY audit: ${report.target}`);
      output.log(`Findings: ${report.summary.total} (high ${report.summary.high}, medium ${report.summary.medium}, low ${report.summary.low})`);
      for (const finding of report.findings) {
        output.log(`\n[${finding.severity.toUpperCase()}] ${finding.title}`);
        output.log(`Evidence: ${finding.evidence}`);
        output.log(`Recommendation: ${finding.recommendation}`);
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
