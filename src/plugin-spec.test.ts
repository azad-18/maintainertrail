import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsePluginManifest } from "./plugin-manifest.js";

const manifestSchemaPath = join(process.cwd(), "spec", "plugin-manifest.schema.json");
const examplePath = join(process.cwd(), "spec", "examples", "relay-plugin.json");

describe("RELAY plugin manifest specification", () => {
  it("publishes a versioned Draft 2020-12 schema with a strict required contract", () => {
    const schema = JSON.parse(readFileSync(manifestSchemaPath, "utf8")) as {
      $schema: string;
      $id: string;
      additionalProperties: boolean;
      required: string[];
      properties: Record<string, { const?: string; enum?: string[]; items?: { enum?: string[] } }>;
    };

    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.$id).toBe("https://raw.githubusercontent.com/azad-18/maintainertrail/main/spec/plugin-manifest.schema.json");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual([
      "schemaVersion", "id", "name", "version", "apiVersion",
      "description", "entrypoint", "capabilities", "checks"
    ]);
    expect(schema.properties?.schemaVersion?.const).toBe("1.0");
    expect(schema.properties?.apiVersion?.const).toBe("1.0");
    expect(schema.properties?.capabilities?.items?.enum).toEqual(["repository.read", "report.findings"]);
  });

  it("keeps the example manifest aligned with the declared schema", () => {
    const manifest = JSON.parse(readFileSync(examplePath, "utf8")) as {
      schemaVersion: string;
      id: string;
      version: string;
      apiVersion: string;
      entrypoint: string;
      capabilities: string[];
      checks: Array<{ id: string; description: string }>;
    };

    expect(manifest.schemaVersion).toBe("1.0");
    expect(manifest.apiVersion).toBe("1.0");
    expect(manifest.id).toMatch(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/);
    expect(manifest.version).toMatch(/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)/);
    expect(manifest.entrypoint).not.toContain("..");
    expect(manifest.capabilities).toContain("repository.read");
    expect(manifest.checks.length).toBeGreaterThan(0);
    expect(parsePluginManifest(manifest).id).toBe(manifest.id);
    expect(manifest.checks.every((check) => /^[a-z][a-z0-9-]*$/.test(check.id))).toBe(true);
  });
});
