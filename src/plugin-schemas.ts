import { z } from "zod";

const semverPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const relativePathPattern = /^(?!\/)(?!.*(?:^|\/)\.\.?($|\/))(?!.*\\)[A-Za-z0-9._/-]+$/;

export const RELAY_PLUGIN_API_VERSION = "1.0" as const;
export const RELAY_PLUGIN_MANIFEST_SCHEMA_VERSION = "1.0" as const;

export const RelayPluginCheckManifestSchema = z.object({
  id: z.string().min(2).max(64).regex(/^[a-z][a-z0-9-]*$/),
  description: z.string().min(1).max(280)
}).strict();

export const RelayPluginManifestSchema = z.object({
  schemaVersion: z.literal(RELAY_PLUGIN_MANIFEST_SCHEMA_VERSION),
  id: z.string().min(3).max(96).regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
  name: z.string().min(1).max(80),
  version: z.string().regex(semverPattern),
  apiVersion: z.literal(RELAY_PLUGIN_API_VERSION),
  description: z.string().min(1).max(280),
  entrypoint: z.string().min(1).max(256).regex(relativePathPattern),
  capabilities: z.array(z.enum(["repository.read", "report.findings"]))
    .min(1).refine((values) => new Set(values).size === values.length, "Capabilities must be unique."),
  checks: z.array(RelayPluginCheckManifestSchema).min(1)
    .refine((values) => new Set(values.map((item) => item.id)).size === values.length, "Check IDs must be unique."),
  minRelayVersion: z.string().regex(semverPattern).optional(),
  maxRelayVersion: z.string().regex(semverPattern).optional(),
  license: z.string().min(1).max(64).optional(),
  repository: z.string().url().refine((value) => value.startsWith("https://"), "Repository URL must use HTTPS.").optional(),
  tags: z.array(z.string().min(1).max(32))
    .refine((values) => new Set(values).size === values.length, "Tags must be unique.")
    .optional()
}).strict();

export const RelayPluginFindingSchema = z.object({
  id: z.string().min(2).max(64).regex(/^[a-z][a-z0-9-]*$/),
  severity: z.enum(["low", "medium", "high"]),
  title: z.string().min(1).max(200),
  evidence: z.string().min(1).max(2000),
  recommendation: z.string().min(1).max(2000),
  path: z.string().min(1).max(1024).regex(relativePathPattern).optional()
}).strict();

export type RelayPluginManifest = z.infer<typeof RelayPluginManifestSchema>;
export type RelayPluginCheckManifest = z.infer<typeof RelayPluginCheckManifestSchema>;
