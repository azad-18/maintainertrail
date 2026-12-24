# MaintainerTrail Architecture

This document describes the implementation that exists in the repository today. It distinguishes shipped behavior from planned ecosystem components so contributors do not mistake a roadmap item for a working capability.

## Product boundary

MaintainerTrail (formerly RELAY) is a local-first repository continuity tool. The current repository contains one TypeScript core package with a CLI and programmatic API, a composite GitHub Action, a static web report viewer, and a static plugin contract/preflight system.

The core has no runtime npm dependencies beyond Node.js built-ins. Development and test tools are kept in `devDependencies`. The core does not require a GitHub token, network access, a database, or a paid API to scan a local directory.

The npm package is intentionally unpublished (`private: true`) while its CLI and report contracts continue to evolve.

## Components

| Component | Implementation | Responsibility |
|---|---|---|
| Repository scanner | `src/audit.ts`, `src/filesystem.ts`, `src/types.ts` | Inspect a repository root and produce deterministic, evidence-backed findings. |
| Continuity analyzer | `src/continuity.ts`, `src/continuity-types.ts`, `src/continuity-report-validation.ts` | Validate the optional maintainer manifest and produce deterministic, evidence-backed responsibility and knowledge findings. |
| Handoff engine | `src/handoff.ts`, `src/handoff-types.ts` | Build a versioned repository inventory, project scanner findings into continuity gaps, and optionally embed the continuity report in schema 2.2. |
| Handoff renderer | `src/handoff-markdown.ts` | Render the structured handoff report as Markdown without changing its meaning. |
| Handoff package | `src/handoff-package.ts` | Create a report directory with JSON, Markdown, and SHA-256 manifest; verify file types, sizes, checksums, schema shape, and JSON/Markdown agreement. |
| CLI | `src/cli.ts`, `src/cli-runner.ts` | Expose audit, handoff creation/verification, continuity analysis, and static plugin validation commands with predictable exit codes. |
| Public API | `src/index.ts` | Export supported report builders, constants, and TypeScript types for programmatic consumers. |
| GitHub Action | `action.yml` | Install/build the checked-out RELAY action source, run the CLI against the workspace, and publish validated report outputs. |
| Web viewer | `apps/relay-web/` | Load and validate user-provided report JSON in the browser and display the report. It has no server-side data store. |
| Plugin contract | `src/plugin-manifest.ts`, `src/plugin-context.ts`, `src/plugin-findings.ts`, `spec/plugin-*.json` | Validate plugin manifests, expose bounded read-only repository context, and normalize untrusted finding data. Plugin code is not executed. |

## Data flow

### Local audit

1. The CLI resolves the requested repository directory.
2. The scanner inspects only explicitly supported root paths and metadata.
3. Filesystem helpers reject non-regular files and symlinks, use non-blocking descriptor opens where supported, and compare the opened file identity before reading.
4. Metadata reads are bounded. Root `package.json` is limited to 1 MiB.
5. The scanner creates findings from observed conditions, then derives summary counts from the findings array.
6. The CLI prints human-readable output or the versioned JSON report. A threshold breach returns exit code 1; usage or execution errors return exit code 2.

The scanner does not infer project health from missing files alone. For example, it reports a missing `package.json` only when explicit Node.js markers are present.

### Handoff package

1. The handoff engine combines a local inventory with the audit engine's existing findings.
2. The renderer creates Markdown from the same structured report.
3. The package creator writes `handoff.json`, `handoff.md`, and `manifest.json` into a new directory outside the inspected repository. Schema 2.2 optionally embeds the complete, independently versioned continuity report in `handoff.json`.
4. Each package entry is limited to 50 MiB.
5. Verification requires exactly the expected entries, rejects symlinks and special files, verifies SHA-256 checksums, validates report structure and gap identifiers, and checks that Markdown is the deterministic rendering of JSON.

The manifest is not a digital signature. Because it is stored alongside the files, it detects accidental changes but does not authenticate the creator or protect against an attacker who can replace both the reports and manifest.

### GitHub Action

The composite action invokes the same CLI and report implementation used locally. It does not implement a second scanner. It validates generated report output before publishing output paths. Action users should pin RELAY to a full commit SHA for production workflows.

### Web viewer

The web application accepts report JSON supplied by the user. It validates schema version, required fields, finding/gap IDs, unique IDs, severity counts, and size limits before rendering. It does not call a RELAY server or query GitHub. A report's absolute `target` path may reveal a local username or runner path; users should review it before sharing.

## Trust boundaries and security

### Repository input is untrusted

A repository being audited may contain malformed JSON, unusual filenames, symlinks, special files, unreadable directories, or very large metadata. The scanner must fail closed for unsupported filesystem objects, keep reads bounded, and report uncertainty instead of inventing evidence.

### Filesystem protections

- Root documents and metadata are inspected without following symlinks.
- File readers use `O_NOFOLLOW` where the platform supports it and `O_NONBLOCK` to avoid blocking on a raced FIFO.
- The opened descriptor's file type, device, and inode are checked against the object inspected before opening.
- Reads are bounded while streaming, not only by an initial file-size check.
- Handoff output directories must be new and outside the target repository.

These controls reduce common path-substitution and resource-exhaustion risks. They are not a claim of perfect race-free filesystem access on every filesystem or operating system.

### Plugin boundary

Plugin manifests and entrypoints are validated as files, but entrypoint code is never imported, evaluated, or executed. The read-only plugin repository context exposes bounded file reads and directory listings only. It has no write, shell, network, credential, or GitHub-token methods.

The context is not a sandbox. If plugin execution is ever introduced, it requires a separate threat model and reviewed isolation design; ordinary JavaScript execution inside the RELAY process would inherit the process's privileges.

### GitHub Action boundary

Workflows use read-only repository permissions where possible and third-party Actions are pinned to full commit SHAs. The action should not receive a GitHub token unless a future capability demonstrably requires one. Report paths and outputs must be validated before being written to GitHub Actions output files.

## Contracts and compatibility

The audit and handoff reports have independent schema versions. The machine-readable schemas and compatibility rules live under `spec/`; the stable audit finding IDs are catalogued in `spec/finding-ids.md`.

Consumers should:
- Validate the report version they support.
- Branch on stable IDs and severity, not prose or array order.
- Tolerate additive fields they do not recognize.
- Treat changes to field meaning, requiredness, or stable IDs as compatibility changes.
- Review and redact the absolute `target` path before publishing a report.

Handoff schemas 1.0, 2.0 and 2.1 remain readable and verifiable. New handoff reports use schema 2.2, include optional root-level ecosystem evidence, and embed the separate maintainer continuity report.

## Supported runtime and verification

The core requires Node.js 22 or newer. CI tests Node.js 22, 24, and 26 on Linux and runs a Node.js 22 compatibility matrix on Linux, macOS, and Windows.

Contributor verification commands:

```sh
npm ci
npm audit --audit-level=high
npm run typecheck
npm test
npm run build
npm ci --prefix apps/relay-web
npm audit --prefix apps/relay-web --audit-level=high
npm run typecheck --prefix apps/relay-web
npm run build --prefix apps/relay-web
```

CI is the authoritative verification record for a proposed commit. Do not claim tests passed unless they ran against the exact commit being discussed.

## Deliberate non-goals for the current release

- No arbitrary plugin execution.
- No remote GitHub repository crawling or GitHub REST API dependency in the core scanner.
- No workflow YAML semantic analysis or workflow-run status inspection.
- No license text/legal suitability analysis.
- No automatic claims that scripts, CODEOWNERS rules, or maintainers' permissions are valid.
- No server-side web dashboard, account system, or report database.
- No separate npm packages for every planned ecosystem component until stable module boundaries and independent release needs justify that split.


## Research-informed future direction

The [SMAT-Inspired Maintainer Coordination Model](spec/maintainer-coordination.md) has been implemented as an optional, local-first continuity analyzer. It records explicit maintainer responsibility coverage and curated operational-knowledge references for human maintainer workflows.

The analyzer is deterministic, evidence-backed and token-free. It does not add autonomous agents, infer maintainer identities or availability, change permissions, or require a hosted coordination service. Its report uses a separate schema 1.0 contract; embedding it into handoff packages requires a separately versioned handoff schema and is not yet implemented.


## Maintainer continuity analysis (preview)

The optional `src/continuity.ts` module reads `.maintainertrail/continuity.json` as declarative, untrusted input. It validates bounded JSON records, stable IDs and cross-references, then reports explicit responsibility coverage and knowledge-reference gaps. Review staleness is evaluated only when the caller supplies an `asOf` date. The analyzer does not infer human identity or availability and does not make network requests.

The continuity analyzer emits a separate continuity report schema 1.0 through the `continuity` CLI command and `analyzeContinuity` API. The static web viewer validates and renders this report, and the composite GitHub Action publishes it through the `continuity-path` output. Existing handoff schemas 1.0, 2.0 and 2.1 remain unchanged. Handoff schema 2.2 embeds continuity data as an independently versioned schema 1.0 report.
