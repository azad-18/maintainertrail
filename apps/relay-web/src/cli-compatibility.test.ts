import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runCli } from "../../../src/cli-runner.js";
import { compareReports } from "./comparison";
import { readRelayFile } from "./report";

it("opens real CLI audit and verified handoff output in the viewer", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "relay-cli-viewer-"));
  const target = join(workspace, "project");
  const output = join(workspace, "handoff");
  const logs: string[] = [];
  const errors: string[] = [];
  const io = {
    log: (message: string) => { logs.push(message); },
    error: (message: string) => { errors.push(message); }
  };

  try {
    mkdirSync(target);
    writeFileSync(join(target, "pyproject.toml"), '[project]\nname = "fixture"\n');

    expect(runCli(["audit", target, "--json"], io)).toBe(0);
    const audit = await readRelayFile(new File(logs, "audit.json"));
    expect(audit.kind).toBe("audit");
    if (audit.kind !== "audit") throw new Error("Expected an audit report");
    expect(audit.schemaVersion).toBe("1.0");
    expect(audit.findings).toContainEqual(
      expect.objectContaining({ id: "python.tests-not-detected", severity: "low" })
    );

    expect(runCli(["handoff", target, "--output", output], io)).toBe(0);
    expect(runCli(["handoff", "verify", output], io)).toBe(0);
    const json = readFileSync(join(output, "handoff.json"), "utf8");
    const handoff = await readRelayFile(new File([json], "handoff.json"));
    expect(handoff.kind).toBe("handoff");
    if (handoff.kind !== "handoff") throw new Error("Expected a handoff report");
    expect(handoff.schemaVersion).toBe("2.2");
    expect(handoff.project.ecosystems).toContainEqual({
      id: "python",
      markers: ["pyproject.toml"]
    });
    expect(handoff.gaps).toContainEqual(
      expect.objectContaining({ id: "python.tests-not-detected", severity: "low" })
    );
    expect(errors).toEqual([]);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

it("matches CLI comparison results when opening two generated handoff files", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "relay-cli-comparison-"));
  const target = join(workspace, "project");
  const before = join(workspace, "before");
  const after = join(workspace, "after");
  const logs: string[] = [];
  const io = {
    log: (message: string) => { logs.push(message); },
    error: (message: string) => { throw new Error(message); }
  };

  function snapshot(directory: string) {
    expect(runCli(["handoff", target, "--output", directory], io)).toBe(0);
    const json = readFileSync(join(directory, "handoff.json"), "utf8");
    return readRelayFile(new File([json], "handoff.json"));
  }

  try {
    mkdirSync(target);
    const baseline = await snapshot(before);
    writeFileSync(join(target, "README.md"), "# Example\n");
    writeFileSync(join(target, "pyproject.toml"), '[project]\nname = "example"\n');
    const current = await snapshot(after);

    const changes = compareReports(baseline, current);
    expect(changes.added.map(gap => gap.id)).toEqual(["python.tests-not-detected"]);
    expect(changes.noLongerReported.map(gap => gap.id)).toEqual(["docs.readme"]);
    expect(changes.changed).toEqual([]);

    logs.length = 0;
    expect(runCli(["handoff", "compare", before, after], io)).toBe(0);
    const output = logs.join("\n");
    expect(output).toContain("New gaps: 1\n- python.tests-not-detected [low]");
    expect(output).toContain("No longer reported: 1\n- docs.readme [high]");
    expect(output).toContain("Changed gaps: 0");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
