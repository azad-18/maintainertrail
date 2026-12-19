import { auditRepository } from "./audit.js";

interface CliOutput {
  log: (message: string) => void;
  error: (message: string) => void;
}

const usage = "Usage: npm run dev -- audit <directory> [--json]";

export function runCli(args: string[], output: CliOutput = {
  log: (message) => console.log(message),
  error: (message) => console.error(message)
}): number {
  const helpRequested = (args.length === 1 && ["--help", "-h"].includes(args[0] ?? ""))
    || (args.length === 2 && args[0] === "audit" && ["--help", "-h"].includes(args[1] ?? ""));

  if (helpRequested) {
    output.log(usage);
    output.log("Audit a local repository and print evidence-backed continuity findings.");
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

  const options = args.slice(2);
  if (options.length > 1 || options.some((option) => option !== "--json")) {
    output.error("Error: unrecognized or duplicate option.");
    output.log(usage);
    return 1;
  }

  const json = options.includes("--json");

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
    return 0;
  } catch (error) {
    output.error(error instanceof Error ? error.message : "Audit failed.");
    return 1;
  }
}
