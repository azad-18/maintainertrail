# MaintainerTrail

**Open-source Maintainer Continuity Infrastructure**

**MaintainerTrail** (formerly RELAY) helps open-source maintainers audit a repository and compare handoff reports locally. Each finding includes evidence and a recommended action.

The GitHub repository is now [azad-18/maintainertrail](https://github.com/azad-18/maintainertrail). The CLI command (`relay`), package names, imports, report formats and download filenames are unchanged.

For an existing clone, run `git remote set-url origin https://github.com/azad-18/maintainertrail.git` to use the new address.

The long-term goal is to help maintainers understand project health, document critical workflows, assess release readiness, and prepare reliable maintainer handoffs.

## Project status

MaintainerTrail is in early development. The local audit CLI and first handoff-discovery library API are implemented, but the project is not yet published to npm. Its command-line interface and report schemas may change before the first stable release.

The current implementation focuses on deterministic checks. It does not require paid APIs, external AI services, or network access to scan a local directory.


## Maintainer continuity manifest (preview)

The optional `.maintainertrail/continuity.json` file lets a project explicitly record critical responsibility areas, primary and backup maintainer references, runbook paths, and curated operational-knowledge references. This feature does not infer identity, competence, availability or GitHub permissions.

Create the file using [the example manifest](spec/examples/continuity.json) and validate its structure against [the manifest JSON Schema](spec/continuity-manifest.schema.json). The generated report follows [continuity report schema 1.0](spec/continuity-report.schema.json). Then run:

```sh
# Analyze declared responsibility and knowledge coverage
npm run dev -- continuity /path/to/your-project

# Emit a machine-readable report
npm run --silent dev -- continuity /path/to/your-project --json

# Enable reproducible review-staleness checks with an explicit date
npm run --silent dev -- continuity /path/to/your-project --as-of 2026-12-24 --json
```

Without the optional manifest, the command returns an empty continuity report. Time-dependent findings are disabled unless `--as-of YYYY-MM-DD` is supplied. Findings use stable IDs, evidence and recommendations. The analyzer rejects malformed manifests, unknown references, unsafe repository-relative paths, symlinks and oversized input. Each record collection and the combined runbook/knowledge file references are limited to 500 entries. It does not execute manifest values or contact GitHub.

Continuity schema 1.0 remains an independently versioned contract. Handoff schema 2.2 optionally embeds the full continuity report while preserving readers and verifiers for handoff schemas 1.0, 2.0 and 2.1. The continuity analyzer is available through the public `analyzeContinuity` API. The static web viewer accepts continuity report JSON. The composite GitHub Action publishes a `continuity-path` output alongside its audit and handoff outputs.

## Requirements

- Node.js 22 or later (current LTS releases are tested in CI)
- npm
- A local checkout of the repository you want to audit

## Run MaintainerTrail from source

Clone the repository and install its development dependencies:

```sh
git clone https://github.com/azad-18/maintainertrail.git
cd maintainertrail
npm install
```

Audit the MaintainerTrail repository itself:

```sh
npm run dev -- audit .
```

Audit another repository by providing its path:

```sh
npm run dev -- audit /path/to/your-project
```

Use `--json` for structured output. When running from source, add `--silent` before `dev` to keep npm’s script banner out of the JSON. These examples work without a global `relay` command.

```sh
npm run --silent dev -- audit /path/to/your-project --json
```

Generate a readable maintainer handoff report:

```sh
npm run dev -- handoff /path/to/your-project

# Print the same inventory as JSON
npm run --silent dev -- handoff /path/to/your-project --json

# Create a new portable report package directory (must not already exist)
npm run dev -- handoff /path/to/your-project --output ./handoff-package

# Verify the generated package before sharing it
npm run dev -- handoff verify ./handoff-package
```

Compare two handoff packages from the same project:

```sh
npm run dev -- handoff compare ./previous-handoff ./latest-handoff
npm run dev -- handoff compare ./previous-handoff ./latest-handoff --inventory
npm run --silent dev -- handoff compare ./previous-handoff ./latest-handoff --json --inventory
```

To fail CI on new or worsened gaps, run `npm run --silent dev -- handoff compare ./previous-handoff ./latest-handoff --fail-on-regression medium`. Choose `low`, `medium` or `high`. Exit code `1` means a new ID or a severity increase reached or exceeded that level. Existing high-severity gaps, text edits, improvements and inventory changes alone do not trigger the gate. The complete comparison is still printed, including with `--json --inventory`.

For CI, use `--json` to emit one [versioned comparison object](spec/handoff-comparison.md) with counts, stable gap IDs, severity transitions and changed field names. Add `--inventory` for structured workflow, CODEOWNERS and documentation details.

With `--inventory`, RELAY appends workflow files added or removed, CODEOWNERS status or location changes, and status changes for README, CONTRIBUTING, SECURITY and CHANGELOG. Missing workflow directories count as empty. Unreadable or ambiguous inventories produce an unknown result while other status changes remain visible. Without this flag the CLI prints only gap changes.

RELAY verifies both packages, then lists new, no-longer-reported, and changed continuity gaps by stable finding ID. It displays severity and which gap fields changed, without echoing the evidence text or report target paths. Choose snapshots of the same project yourself: RELAY does not match repository identities, compare file contents, or prove that a gap no longer reported has actually been fixed. Handoff schemas 2.0, 2.1 and 2.2 are supported; 1.0 packages still verify but cannot be compared because they do not record gaps. By default, a successful comparison exits with code `0` even if gaps are present; invalid arguments or a package that cannot be compared exit with code `2`. To generate a handoff for a directory literally named `compare`, use `relay handoff -- compare`.

Display command usage with:

```sh
npm run dev -- --help
```

Print the current project version with:

```sh
npm run dev -- --version
```

Unknown or duplicate options are rejected. Use the POSIX `--` delimiter to pass a target directory whose name begins with `-` (for example, `relay audit -- -repository`). Help flags are recognized after the command and target.

By default, a completed audit returns exit code `0` even when findings are present. Use `--fail-on` to make the command suitable for CI:

```sh
# Fail only when high-severity findings exist
npm run dev -- audit /path/to/your-project --fail-on high

# Fail when medium- or high-severity findings exist
npm run dev -- audit /path/to/your-project --fail-on medium

# Fail when any finding exists
npm run dev -- audit /path/to/your-project --fail-on low
```

The report is still printed when a failure threshold is reached. Combine `--json` and `--fail-on` to retain machine-readable output while receiving a meaningful process exit code. Audit exit codes are `0` for a completed invocation that did not reach the threshold, `1` only for a completed audit that reached `--fail-on`, and `2` for invalid arguments or an execution error. A completed audit may contain findings and still return `0` when no threshold was requested.

The JSON output follows the versioned [audit report schema](spec/audit-report.schema.json). See the [report contract](spec/audit-report-contract.md) for field meanings, summary invariants, and compatibility rules. The `target` field contains an absolute local path; redact it before publishing reports where local paths should remain private.

The current stable finding IDs and their trigger conditions are listed in the [finding ID catalog](spec/finding-ids.md).

The target directory must already exist and be accessible to the process. In GitHub Codespaces, run these commands from the integrated terminal; this workflow also works when accessing the Codespace from an Android phone.

## Web report viewer (preview)

For a single offline file, run `npm ci` and `npm run build:offline` in `apps/relay-web` (Node.js 22.12 or later). Copy just `offline/MaintainerTrail.html` to your device and open it in a browser that allows JavaScript in local files. No server or internet connection is needed to view reports. Use **Try sample comparison** and **Download Markdown** to check local downloads. The regular `npm run build` still writes to `dist/`.

The first web application is a static, local-first viewer for MaintainerTrail audit, handoff, and maintainer continuity JSON reports. It runs entirely in the browser: selected files are read into browser memory and are not uploaded to a RELAY server, saved to local storage, or sent to an external API.

```sh
cd apps/relay-web
npm ci
npm run dev
```

Open the forwarded Vite port in Codespaces. The viewer accepts audit report schema 1.0 and handoff report schemas 1.0, 2.0, 2.1 and 2.2, up to 2 MB. It validates report structure, audit/gap summary counts, and finding fields before rendering evidence, recommendations, workflow inventory, ownership status, documentation coverage, and continuity gaps. React renders untrusted report strings as text; the application does not inject report content as HTML.

**Try sample comparison** opens two fictional Orchard snapshots locally. The sample download is marked as fictional and named `relay-sample-comparison.md`. **Exit sample** returns to the start. **Open my own report** starts a fresh review without mixing sample data into your files.

To compare reports, open the **baseline** handoff JSON first, then select **Choose current report**. The **Baseline** and **Current** controls show your selected files. Replacing the baseline starts a fresh comparison. **Download Markdown** sits above the three gap totals. Expand **Baseline report** to inspect the original details. Each file can use schema 2.0, 2.1 or 2.2. Schema 1.0 remains viewable but has no gaps to compare. The viewer matches stable IDs and shows new gaps, changes to severity, title, evidence or recommendation, and gaps no longer reported. A missing gap alone does not prove a fix. **Clear comparison** keeps the baseline open. **Close report** clears both files.

**Operational inventory changes** shows workflow files added or removed, CODEOWNERS status and location changes, and status changes for README, CONTRIBUTING, SECURITY and CHANGELOG. A missing workflow directory counts as empty. Unreadable or ambiguous inventories show an unknown result. Only gap changes are searched, filtered and exported. The comparison omits report target paths.

Search comparison results by ID, title, severity, evidence, recommendation or changed field name. Severity and search each match either version of a gap. **Reset filters** restores all changes. The Markdown download always includes all gap changes, even hidden ones. It contains counts, IDs, severities and changed field names, omitting paths, filenames, titles and raw evidence or recommendations. Review IDs before sharing.

The viewer does not verify handoff package checksums. Run `relay handoff verify <package-directory>` in the CLI before distributing a handoff package. Reports contain absolute local paths; review them before sharing.

## GitHub Action (preview)

RELAY includes a composite GitHub Action in [`action.yml`](action.yml). It audits the checked-out workspace and exposes the generated JSON report path:

```yaml
name: Repository continuity
on:
  pull_request:
permissions:
  contents: read
jobs:
  relay:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Audit repository continuity
        id: relay
        uses: azad-18/maintainertrail@main
        with:
          fail-on: high
```

If an existing workflow uses `azad-18/relay@…`, change the repository path to `azad-18/maintainertrail` and keep your chosen ref. [GitHub does not redirect Action calls after a repository rename](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository).

The action accepts `fail-on` values `low`, `medium`, or `high` (default: `high`). It always provides two outputs after a completed audit and handoff: `steps.relay.outputs.report-path` points to the audit JSON file, and `steps.relay.outputs.handoff-package-path` points to a directory containing `handoff.json`, `handoff.md`, and `manifest.json`. The handoff package is generated even when the audit fails its configured severity threshold. Later steps that must run after a threshold failure should use `if: always()`. The handoff report includes the absolute workspace path; review or redact it before sharing artifacts outside the workflow.

### Compare with a trusted local baseline

To compare against an earlier handoff package, supply its directory in the Action’s `with` block. This example assumes a trusted earlier step placed the package in runner temp.

```yaml
with:
  fail-on: high
  baseline-package: ${{ runner.temp }}/previous-handoff
  fail-on-regression: medium
```

- `baseline-package` alone enables [comparison JSON](spec/handoff-comparison.md) at `steps.relay.outputs.comparison-path`. The path is empty when omitted or comparison fails to complete. A relative directory resolves from the workspace. Absolute directories must be below the workspace or runner temp. URLs, parent traversal and symlinked package paths are unsupported. The Action does not fetch a baseline.
- `fail-on-regression` requires a baseline. Choose `low`, `medium` or `high` to fail on a new or worsened gap reaching that level. The normal audit threshold remains active independently. In this example an existing high gap fails the audit and a new medium gap fails the comparison. All three outputs remain available after either policy failure.
- Use a trusted snapshot of the same project, independent of the change under review. Verification checks package consistency, not provenance. An invalid package, unsupported schema (including 1.0), or invalid threshold fails the Action as an error. Use handoff schema 2.0, 2.1 or 2.2. The runner paths are local to this job.

The action is in preview while RELAY remains unpublished. The example uses the moving `main` branch for demonstration; production workflows should pin `uses` to a reviewed full commit SHA. The action requires an earlier checkout step and reads the current `github.workspace`; it does not need a GitHub token or elevated repository permissions.

## Current audit checks

| Area | What RELAY checks |
|---|---|
| Project documentation | Root-level `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `CHANGELOG.md` files, matched case-insensitively and deterministically across platforms |
| Maintainer ownership | Checks for a regular `.github/CODEOWNERS`, root `CODEOWNERS`, or `docs/CODEOWNERS` file |
| License | Checks for a recognized root-level license filename such as `LICENSE`, `LICENCE`, `COPYING`, or `UNLICENSE`; reports when the root cannot be listed |
| Node.js metadata | Parses a regular, non-symlink root `package.json` up to 1 MiB when present and checks for usable `test` and `build` scripts |
| Python continuity | Detects Python project markers and reports when conventional `test_*.py` or `*_test.py` files are not found at the root or directly inside root `test/` or `tests/` directories |
| Go root package | Checks for conventional root `*_test.go` files when regular `go.mod` and non-test Go source files are present at the root |
| Missing Node.js metadata | Reports a missing `package.json` only when it finds a root Node.js marker: `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`, `.nvmrc`, or `.node-version` |
| GitHub Actions | Checks for at least one direct `.yml` or `.yaml` file under real, non-symlink `.github` and `.github/workflows` directories |

Every finding includes an identifier, severity, title, evidence, and recommendation. The JSON report uses schema version `1.0` and includes the absolute target path, findings, and severity counts.

## Handoff report and package

The library exposes `buildHandoffReport` as a deterministic maintainer handoff report. Schema 2.2 includes the repository inventory, optional evidence-backed multi-ecosystem markers, audit-derived gaps, and an optional embedded maintainer continuity manifest analysis. Schema 2.1, 2.0 and 1.0 reports remain readable and verifiable for compatibility. The report includes:

- Evidence-backed root-level ecosystem markers for Node.js, Python, Rust, Go, Java, .NET, Ruby, and PHP. The legacy `ecosystem` field remains Node.js-only; schemas 2.1 and 2.2 include the optional `project.ecosystems` inventory.
- Node.js package metadata status and recognized script names (`build`, `dev`, `format`, `lint`, `start`, `test`, and `typecheck`).
- Direct workflow filenames under `.github/workflows`.
- The detected CODEOWNERS path, using GitHub's supported location priority.
- Root documentation file statuses and a recognized root license filename.
- Audit-derived continuity gaps with stable finding IDs, severity, evidence, recommendations, and summary counts.

Use `--output <directory>` to create a new package directory containing `handoff.md`, `handoff.json`, and a SHA-256 `manifest.json`. The destination must not exist and must be outside the inspected repository; RELAY refuses to overwrite existing data. The absolute target path in the report can reveal local directory information, so review it before sharing.

The handoff report records names and paths rather than arbitrary command bodies or workflow contents. It reuses audit findings as continuity gaps, preserving their evidence and recommendations without inventing new findings. This prevents shell strings from being copied into reports and avoids implying that a detected workflow has passed. Run `npm run --silent dev -- handoff .` for a Markdown report or add `--json` for machine-readable output. See the [handoff report contract](spec/handoff-report-contract.md), [schema 2.1](spec/handoff-report.schema.json) and [schema 2.2](spec/handoff-report-v2.2.schema.json).

## Plugin manifest validation (preview)

RELAY can statically validate an explicitly selected plugin package:

~~~sh
npm run dev -- plugin validate /path/to/plugin-package /path/to/another-plugin
~~~

Each explicitly supplied directory must contain `relay-plugin.json` and its declared entrypoint file. RELAY validates the set in stable plugin-ID order, rejects duplicate IDs, and limits one validation set to 64 packages. Validation checks manifest fields, strict SemVer syntax, RELAY version compatibility bounds, supported capabilities, unique check IDs, and package-relative paths. Manifest and entrypoint files must be regular files reached through non-symlink package paths. Manifest input is limited to 1 MiB.

This is a static preflight only. RELAY does **not** import or execute the plugin entrypoint, verify its named `relayPlugin` export, or claim the plugin is safe. The capability list is metadata, not a sandbox. Plugin execution remains disabled until an OS-enforced isolation design and security review are complete. See the [plugin contract](spec/plugin-contract.md).

Core also exposes a typed, read-only repository context for future plugin integrations:

~~~ts
import { createPluginRepositoryContext } from "relay-continuity-audit";

const context = createPluginRepositoryContext("/path/to/repository");
const readme = context.readFile("README.md");
const workflows = context.listDirectory(".github/workflows");
~~~

`readFile` defaults to a 256 KiB limit (maximum 1 MiB). `listDirectory` defaults to 1,000 direct entries (maximum 5,000), sorted by name; it never returns a partial listing. Absolute paths, traversal segments, backslashes, and symlinked path components are rejected. Symlink entries are identified in directory listings but are not followed. Results use explicit status values rather than throwing for ordinary missing/unreadable paths.

The context exposes no write, shell, network, credential, or GitHub-token methods. It is still **not a sandbox**: any future plugin executed as ordinary JavaScript in the RELAY process would retain the host process privileges. Plugin execution remains disabled.

RELAY also provides `normalizePluginFindings(pluginId, checkId, value)` to validate untrusted check results and generate host-owned namespaced IDs. It rejects duplicate IDs, unsupported fields, invalid severities, unsafe paths, and oversized results before a future runtime can incorporate those values into an audit report. See the [plugin finding schema](spec/plugin-finding.schema.json).
## Understanding the results

Findings are signals for maintainer review, not automatic proof that a project is unhealthy or insecure. In particular:

- A missing `package.json` is only reported when explicit Node.js project markers are present. This conservative rule avoids flagging Python, Rust, Go, and other repositories merely because they do not use Node.js.
- Python test discovery is a shallow, filename-based signal. It checks root `test_*.py` / `*_test.py` files and direct Python files in root `test/` and `tests/` directories; it does not parse pytest configuration, recurse into nested directories, or prove that tests pass. Unreadable test directories are treated as unknown rather than empty.
- Go discovery uses root filenames only. It skips workspace-only and subpackage-only layouts, ignores dot- and underscore-prefixed sources, and suppresses the finding on ambiguous Go entries or inspection errors. Nested tests may exist. RELAY does not parse Go code, build tags or configuration, or run Go commands.
- GitHub Actions detection checks file presence only. It does not parse YAML, validate workflow syntax, inspect permissions, or check whether a workflow has run successfully.
- Documentation checks currently look only for the named files at the repository root. They do not assess documentation quality or completeness.
- License detection checks recognized root filenames only. It does not parse the license text, verify SPDX identifiers, or determine whether the terms are legally appropriate for the project.
- If RELAY cannot list the repository root, it reports `license.directory-unreadable` rather than claiming the project has no license.
- RELAY does not follow symlinks for root documentation files, Node.js marker files, package metadata, or GitHub Actions workflow directories. A symlink is not treated as evidence that the repository contains the corresponding file or directory.
- CODEOWNERS detection checks file presence only. It does not parse ownership patterns, verify that referenced users or teams exist, or confirm that owners have repository write access. GitHub searches `.github/CODEOWNERS`, the root `CODEOWNERS`, then `docs/CODEOWNERS`; RELAY follows that precedence and reports an unreadable higher-priority location rather than assuming a lower-priority file applies. See [GitHub's CODEOWNERS documentation](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners).
- The handoff discovery API inventories local paths only. It does not inspect GitHub-hosted workflow runs, validate script behavior, parse CODEOWNERS rules, or verify owner permissions. The output package is a directory containing reports and a checksum manifest, not a compressed archive. Its manifest follows the [handoff package manifest schema](spec/handoff-package-manifest.schema.json). Run `relay handoff verify <package-directory>` to validate the manifest, file checksums, report structure, and JSON/Markdown consistency. Package entries are limited to 50 MiB each during creation and verification. Verification detects changes relative to the included manifest; it does not authenticate the manifest or prove who created the package.

## Development

Install dependencies before running the checks:

```sh
npm install
npm run typecheck
npm test
npm run build
```

The package defines a `relay` executable that points to the built CLI. To expose the current checkout as a global command in your development environment:

```sh
npm run build
npm link
relay --help
```

This links the local checkout; it does not publish RELAY to npm. The project remains unpublished while its command-line interface and report schemas are still evolving.

### Programmatic API

The package exposes audit, handoff, and maintainer-continuity functions for integrations that need structured results without invoking the CLI:

```ts
import {
  auditRepository,
  buildHandoffReport,
  analyzeContinuity,
  REPORT_SCHEMA_VERSION,
  HANDOFF_REPORT_SCHEMA_VERSION,
  FINDING_IDS
} from "relay-continuity-audit";
import type { AuditReport, HandoffReport, ContinuityReport } from "relay-continuity-audit";

const audit: AuditReport = auditRepository("/path/to/your-project");
const handoff: HandoffReport = buildHandoffReport("/path/to/your-project");
const continuity: ContinuityReport = analyzeContinuity("/path/to/your-project");

console.log(REPORT_SCHEMA_VERSION, HANDOFF_REPORT_SCHEMA_VERSION);
console.log(FINDING_IDS.docsReadme);
console.log(audit.summary);
console.log(handoff.project.scripts, handoff.operations.workflows);
console.log(handoff.gapSummary, handoff.gaps);
console.log(continuity.summary, continuity.findings);
```

The public entrypoint exports `auditRepository`, `buildHandoffReport`, `AuditReport`, `AuditFinding`, `FindingId`, `FindingSeverity`, `HandoffReport`, `HandoffReportV1`, `HandoffReportV2`, `HandoffReportV21`, `HandoffReportV22`, `HandoffReportCompatible`, `ContinuityReport`, `ContinuityManifest`, `HandoffGap`, `HandoffGapSummary` and supporting types, `REPORT_SCHEMA_VERSION`, `HANDOFF_REPORT_SCHEMA_VERSION`, `HANDOFF_REPORT_SCHEMA_VERSION_V21`, `FINDING_IDS`, and `RELAY_VERSION`. TypeScript declaration files are included in the package build. RELAY is still unpublished to npm; use a local link or workspace dependency while developing integrations.

Run the CLI directly from TypeScript during development:

```sh
npm run dev -- audit .
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for system boundaries and security decisions, [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance, [SECURITY.md](SECURITY.md) for vulnerability reporting, and [RELEASING.md](RELEASING.md) for release requirements.

## Design principles

- Deterministic checks before AI-assisted features.
- Evidence and a clear explanation for every finding.
- Conservative detection to avoid unsupported assumptions.
- Local-first operation and lightweight dependencies.
- Automated tests for core behavior.
- Honest reporting of current capabilities and limitations.

## License

RELAY is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
