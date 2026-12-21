import { lstatSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { runCli } from "./cli-runner.js";

interface ActionComparison {
  workspace: string;
  runnerTemp: string;
  baseline: string;
  current: string;
  threshold: string;
}

function localBaseline({ baseline, workspace, runnerTemp }: ActionComparison): string | undefined {
  // Require a local directory below a runner-provided root. Check each component
  // before descending so a link cannot redirect the verifier outside that root.
  const drivePath = process.platform === "win32" && /^[a-z]:[\\/]/i.test(baseline);
  if (!baseline.trim() || /[\r\n\0]/.test(baseline) || /^[\\/]{2}/.test(baseline)) return;
  if (!drivePath && /^[a-z][a-z0-9+.-]*:/i.test(baseline)) return;
  if (baseline.split(/[\\/]/).includes("..")) return;
  if (!isAbsolute(workspace) || !isAbsolute(runnerTemp)) return;

  const candidate = resolve(workspace, baseline);
  for (const root of [workspace, runnerTemp]) {
    const suffix = relative(root, candidate);
    if (!suffix || isAbsolute(suffix) || suffix === ".." || suffix.startsWith(".." + sep)) continue;
    let directory = root;
    for (const component of suffix.split(sep)) {
      directory = join(directory, component);
      if (!lstatSync(directory).isDirectory()) return;
    }
    return directory;
  }
}

export function runActionComparison(input: ActionComparison, output: NonNullable<Parameters<typeof runCli>[1]>): number {
  const { threshold, current } = input;
  if (threshold && !["low", "medium", "high"].includes(threshold)) {
    output.error("fail-on-regression must be low, medium or high.");
    return 2;
  }
  let baseline: string | undefined;
  try {
    baseline = localBaseline(input);
  } catch {
    // Do not include a caller-supplied path in runner diagnostics.
  }
  if (!baseline) {
    output.error("baseline-package must be an existing local directory below the workspace or runner temp, without symlinks.");
    return 2;
  }
  const args = ["handoff", "compare", "--json"];
  if (threshold) args.push("--fail-on-regression", threshold);
  return runCli([...args, "--", baseline, current], output);
}

if (require.main === module) {
  process.exitCode = runActionComparison({
    workspace: process.env.RELAY_WORKSPACE ?? "",
    runnerTemp: process.env.RUNNER_TEMP ?? "",
    baseline: process.env.RELAY_BASELINE ?? "",
    current: process.argv[2] ?? "",
    threshold: process.env.RELAY_REGRESSION ?? ""
  }, { log: console.log, error: console.error });
}
