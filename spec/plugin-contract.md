# RELAY plugin contract

**Manifest schema:** `1.0`  
**Plugin API version:** `1.0` (proposed; static manifest preflight implemented)

The plugin system is an explicit extension point for repository-specific continuity checks. This document defines the interoperability and security boundary before the runtime loader is implemented.

## Package layout

A plugin package publishes a `relay-plugin.json` manifest at its package root and an entrypoint module declared by `entrypoint`. The entrypoint exports one named value, `relayPlugin`.

The manifest is validated against [`plugin-manifest.schema.json`](plugin-manifest.schema.json). A sample is available at [`examples/relay-plugin.json`](examples/relay-plugin.json).

## Manifest schema identifier

The stable `$id` remains `https://raw.githubusercontent.com/azad-18/relay/main/spec/plugin-manifest.schema.json` for compatibility with existing `$ref` values and resolver registrations. The repository was renamed; fetch new copies from [the schema in `azad-18/maintainertrail`](https://raw.githubusercontent.com/azad-18/maintainertrail/main/spec/plugin-manifest.schema.json). The fetch URL and the declared `$id` serve different purposes. For reproducible validation, download from a pinned commit and register that local copy under the declared `$id`.

If an older validator references the original `relay.dev` schema URI, migrate its registry keys and external `$ref` values to the declared `$id`, or explicitly map that legacy URI to the same local copy. Preserve any JSON Pointer fragments. Manifest fields, validation rules, API version, and existing `relay-plugin.json` files are unchanged.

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

The core provides `createPluginRepositoryContext(target, options?)`, a read-only repository API for future plugin execution. Paths are repository-relative POSIX paths; absolute paths, drive paths, backslashes, empty segments, traversal segments, and symlinked path components are rejected. File reads are bounded to 256 KiB by default (configurable up to 1 MiB) and return explicit `missing`, `not-file`, `not-directory`, `symlink`, `unreadable`, `too-large`, or `invalid-path` states. Directory listings are sorted, identify symlink entries without following them, and return no partial result when the configured entry limit is exceeded. The default directory limit is 1,000 entries and the hard maximum is 5,000. The explicitly selected repository root may itself be a symlink; it is resolved to its canonical directory before the context is created. File and directory inspection uses `lstat`, canonical containment checks, and `O_NOFOLLOW` on opened files where supported. This is static path validation, not a race-free filesystem sandbox.

## Finding identity and ordering

- Plugin IDs and check IDs are stable public identifiers.
- Untrusted check output is validated with `normalizePluginFindings(pluginId, checkId, value)` before it can be converted into audit-report findings.
- Raw per-check output follows [`plugin-finding.schema.json`](plugin-finding.schema.json): an array of at most 100 objects with only `id`, `severity`, `title`, `evidence`, `recommendation`, and optional `path`.
- Finding IDs, title, evidence, recommendation, and path are length-bounded. Severity must be `low`, `medium`, or `high`.
- The host constructs each final ID as `plugin.<plugin-id>.<check-id>.<finding-id>`; plugins cannot supply or override the namespace.
- Duplicate local finding IDs within one plugin check are rejected; normalized output is sorted by final ID.
- Plugin result arrays and host-normalized finding objects are frozen at runtime to prevent callers from rewriting host-owned identities.
- Optional finding paths must be repository-relative POSIX paths without absolute paths, drive prefixes, backslashes, NUL bytes, empty segments, or traversal segments.
- Plugin execution must be deterministic and must not depend on wall-clock time, randomness, network responses, environment-specific secrets, or mutation of the target repository.
- Plugin output is validated before it can enter an audit report.

## Loading and trust model

### Current behavior

- RELAY currently supports static package preflight only. `relay plugin validate <directory>` reads the manifest and checks that the declared entrypoint exists as a regular, non-symlink file.
- No current RELAY command imports, loads, or executes plugin entrypoint code. There is no plugin runtime or automatic discovery.
- The read-only repository context and finding normalizer are library utilities. They validate data and paths, but they do not constrain arbitrary JavaScript execution.
- Declared capabilities are metadata only. They are **not** a sandbox or an enforceable permission boundary.

### Requirements before a future runtime can be enabled

- Plugin loading must remain explicit and opt-in. RELAY must never auto-discover or install code from a scanned repository.
- A future runtime must not execute third-party plugin code in the scanner's privileged process and must not treat the read-only context as isolation. In-process JavaScript can bypass that API and use the host process's filesystem, environment, network, and child-process privileges.
- The default execution design must use a separate unprivileged process and an OS-enforced isolation boundary. At minimum, the boundary must restrict filesystem access to a read-only repository view and a bounded temporary output area, disable network access by default, provide an allowlisted environment with no inherited credentials or GitHub tokens, and enforce CPU, memory, output-size, and wall-clock limits.
- If the current platform cannot provide the required isolation guarantees, plugin execution must remain disabled on that platform rather than silently falling back to in-process execution.
- The host must validate all process input and output, enforce the declared capability policy independently of manifest claims, namespace and sort findings, and return structured plugin errors without corrupting core audit findings.
- Plugins must not be able to modify the inspected repository, access secrets, or cause the host to run shell commands through the read-only repository API.


## Compatibility policy

- The manifest schema version and plugin API version are independent.
- Compatible additive manifest metadata may increment the manifest minor version.
- Breaking API changes increment the plugin API major version.
- A plugin declaring an unsupported API version or incompatible RELAY version is rejected before execution.
- The core audit engine remains usable when no plugins are configured.

## Implementation status

The manifest preflight is implemented through `parsePluginManifest`, `validatePluginPackage`, `validatePluginPackages`, and `relay plugin validate <directory> [more directories ...]`. It validates the v1 manifest fields, strict SemVer syntax and host-version bounds, supported capabilities, unique check IDs, package-relative entrypoint syntax, and the existence of the entrypoint as a regular file. It rejects symlinked manifest files and symlinked entrypoint path components. Manifest input is limited to 1 MiB. Optional repository metadata accepts absolute HTTP and HTTPS URLs only, rejects embedded username/password userinfo, and is never fetched by RELAY.

The package-set validator accepts only explicit directories, rejects duplicate plugin IDs, limits one set to 64 packages, and returns a frozen list sorted by plugin ID. It does not discover packages from a scanned repository. The validator and read-only repository context do not import plugin code, check the named `relayPlugin` export, or run plugin checks. The pure `normalizePluginFindings` function validates unknown result values, bounds fields, rejects duplicates, and applies the host-owned ID namespace. These utilities are not a sandbox. The process-isolated runtime, platform capability checks, deterministic execution, and structured plugin error isolation remain unimplemented. They require a separate threat model, security review, and platform-specific tests before plugin execution is enabled.


## Read-only repository context

The public API `createPluginRepositoryContext(target, options?)` is implemented for callers that need bounded, read-only repository evidence. It exposes only `readFile(path)` and `listDirectory(path?)`; it has no write, shell, network, credential, or token methods. `readFile` defaults to a 256 KiB maximum and can be configured up to 1 MiB. `listDirectory` returns sorted direct entries and defaults to 1,000 entries, with a hard maximum of 5,000; exceeding the configured limit returns `too-many-entries` instead of a partial inventory. Symlink entries are marked as `symlink` and are never read or traversed. The explicitly selected target root may itself be a symlink and is resolved to its canonical directory.

The context is a safe local API surface, not a sandbox or a guarantee against every concurrent filesystem race. It does not make future in-process plugin code untrusted-code-safe. Plugin execution remains disabled until a separate isolation and security design is completed.
