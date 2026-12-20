import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const remoteActionReference = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[a-f0-9]{40}(?:\s+#\s*v\d+)?$/;

describe("GitHub Actions dependency pinning", () => {
  it("pins every third-party Action used by the composite Action and CI workflow to a full commit SHA", () => {
    const files = ["action.yml", ".github/workflows/ci.yml"];
    const references = files.flatMap((file) => {
      const content = readFileSync(resolve(process.cwd(), file), "utf8");
      return content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("uses:"))
        .map((line) => ({ file, reference: line.slice("uses:".length).trim() }))
        .filter(({ reference }) => !reference.startsWith("./"));
    });

    expect(references.length).toBeGreaterThan(0);
    for (const { file, reference } of references) {
      expect(reference, file + " contains an unpinned Action reference").toMatch(remoteActionReference);
    }
  });

  it("keeps weekly Dependabot updates enabled for GitHub Actions", () => {
    const configuration = readFileSync(resolve(process.cwd(), ".github/dependabot.yml"), "utf8");
    expect(configuration).toContain("package-ecosystem: github-actions");
    expect(configuration).toContain("interval: weekly");
  });
});
