import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runCli } from "../../../src/cli-runner.js";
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
    expect(handoff.schemaVersion).toBe("2.1");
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
