# RELAY plugin contract

**Manifest schema:** `1.0`  
**Plugin API version:** `1.0` (proposed; implementation follows separately)

The plugin system is an explicit extension point for repository-specific continuity checks. This document defines the initial interoperability and security boundary before the host loader is implemented.

## Package layout

A plugin package publishes a `relay-plugin.json` manifest at its package root and an entrypoint module declared by `entrypoint`. The entrypoint exports one named value, `relayPlugin`.

The manifest is validated against [`plugin-manifest.schema.json`](plugin-manifest.schema.json). A sample is available at [`examples/relay-plugin.json`](examples/relay-plugin.json).

## Manifest fields

| Field | Contract |
|---|---|
| `schemaVersion` | Manifest format version; currently `1.0`. |
| `id` | Stable lowercase plugin identifier. Never reuse an ID for an unrelated plugin. |
| `name` / `description` | Human-readable plugin metadata. |
| `version` | Plugin package version using SemVer. |
| `apiVersion` | RELAY plugin API contract version; currently `1.0`. |
| `entrypoint` | Package-relative module path. Absolute paths and parent-directory traversal are forbidden. |
| `capabilities` | Declared host capabilities. Initial values are `repository.read` and `report.findings`. |
| `checks` | Stable check IDs and descriptions implemented by the plugin. |
| `minRelayVersion` / `maxRelayVersion` | Optional host-version compatibility bounds. |
| `license`, `repository`, `tags` | Optional discovery and provenance metadata. |

## Plugin API shape

The implementation will expose typed contracts equivalent to:

```ts
interface RelayPlugin {
  manifest: RelayPluginManifest;
  checks: readonly RelayPluginCheck[];
}

interface RelayPluginCheck {
  id: string;
  run(context: RelayPluginContext): readonly RelayPluginFinding[];
}

interface RelayPluginContext {
  target: string;
  readFile(path: string): PluginFileResult;
  listDirectory(path?: string): PluginDirectoryResult;
}

interface RelayPluginFinding {
  id: string;
  severity: "low" | "medium" | "high";
  title: string;
  evidence: string;
  recommendation: string;
  path?: string;
}
```

The host provides repository access through a read-only context. Paths are repository-relative POSIX paths; absolute paths, traversal segments, and symlink traversal are rejected. File reads are bounded and return explicit missing, non-file, and unreadable states rather than silently following links.

## Finding identity and ordering

- Plugin IDs and check IDs are stable public identifiers.
- The host namespaces each plugin finding ID as `plugin.<plugin-id>.<check-id>.<finding-id>`.
- Duplicate plugin IDs, check IDs within a plugin, and fully qualified finding IDs are rejected.
- Plugin execution and findings are ordered deterministically by plugin ID, check ID, and finding ID.
- Plugins must not depend on wall-clock time, randomness, network responses, environment-specific secrets, or mutation of the target repository.
- Plugin output is validated before it can enter an audit report.

## Loading and trust model

- Plugins are never auto-discovered from a repository and are never installed automatically.
- A caller must explicitly provide each plugin to the host.
- Plugin entrypoints execute as ordinary JavaScript in the host Node.js process. The manifest's capability list is descriptive metadata, **not a security sandbox**.
- A plugin can therefore access process privileges available to the host. Only install and execute code from sources the operator trusts.
- The initial plugin API provides no network, shell, write-file, credential, or GitHub-token service.
- Plugin execution errors are isolated from core scanner findings and returned as structured plugin errors; malformed plugin output is rejected.

## Compatibility policy

- The manifest schema version and plugin API version are independent.
- Compatible additive manifest metadata may increment the manifest minor version.
- Breaking API changes increment the plugin API major version.
- A plugin declaring an unsupported API version or incompatible RELAY version is rejected before execution.
- The core audit engine remains usable when no plugins are configured.

## Implementation status

The manifest schema, runtime API, safe repository context, validation, deterministic ordering, and isolated check-error handling are implemented and tested. Plugins must currently be imported and passed explicitly to `runPlugins(target, plugins)`. Dynamic package loading, CLI configuration, and integration of plugin findings into the core audit report are not implemented. Plugin entrypoints run with ordinary host-process privileges and are not sandboxed.
