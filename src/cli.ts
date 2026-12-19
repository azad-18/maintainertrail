import { auditRepository } from "./audit.js";

function printUsage(): void {
  console.log("Usage: npm run dev -- audit <directory> [--json]");
}

const args = process.argv.slice(2);
if (args.length < 2 || args[0] !== "audit") {
  printUsage();
  process.exitCode = 1;
} else {
  const directory = args[1];
  const json = args.includes("--json");

  if (!directory || directory.startsWith("--")) {
    console.error("Error: provide a target directory.");
    printUsage();
    process.exitCode = 1;
  } else try {
    const report = auditRepository(directory);
    if (json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`RELAY audit: ${report.target}`);
      console.log(`Findings: ${report.summary.total} (high ${report.summary.high}, medium ${report.summary.medium}, low ${report.summary.low})`);
      for (const finding of report.findings) {
        console.log(`\n[${finding.severity.toUpperCase()}] ${finding.title}`);
        console.log(`Evidence: ${finding.evidence}`);
        console.log(`Recommendation: ${finding.recommendation}`);
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Audit failed.");
    process.exitCode = 1;
  }
}
