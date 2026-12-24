import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("publishes a separate validated continuity report from the composite Action", () => {
  const action = readFileSync(resolve(process.cwd(), "action.yml"), "utf8");
  expect(action).toContain("continuity-path:");
  expect(action).toContain('relay continuity "$RELAY_WORKSPACE" --json');
  expect(action).toContain('echo "continuity-path=$continuity_path" >> "$GITHUB_OUTPUT"');
  expect(action).toContain("report.schemaVersion !== \"1.0\"");
});
