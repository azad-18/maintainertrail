# Changelog

All notable changes to MaintainerTrail (formerly RELAY) are documented in this file. The root npm package remains `private: true` pending explicit maintainer approval and npm trusted publishing configuration; releases are distributed as verified GitHub Release assets.

## Unreleased

## 0.1.0 - 2026-12-28

- Harden release readiness and fail-safe handling: reject invalid or credential-bearing maintainer `profileUrl` values, enforce the 500-reference limit in shared continuity report validation, handle `EPERM` and UTF-8 BOM in continuity manifests, use locale-independent finding sorting, catch `statSync` errors cleanly on target directory checks, prevent `continuity --as-of --help` from triggering help, include `continuityUsage` in unknown-command errors, guard concurrent file reads in web comparisons, fix narrow-screen wrapping in `ContinuityView`, update remaining schema 2.2 messages, verify `continuity-path` in CI, and publish verified `SHA256SUMS.txt` with `--verify-tag` in the release workflow.

- Add a tag-triggered GitHub Release workflow that verifies the release commit, tests the core and web viewer, inspects and installs the distributable tarball, smoke-tests the composite Action, and attaches the package and offline viewer without publishing to npm.

- Add handoff report schema 2.2 with an embedded, independently versioned maintainer continuity report. Preserve handoff schema 1.0, 2.0 and 2.1 compatibility; validate embedded continuity during package verification and render it in Markdown and the static viewer.

- Add a versioned, optional maintainer continuity manifest and deterministic analyzer for explicit responsibility ownership, backup coverage, runbook and knowledge references, and review staleness with an explicit date. Share strict continuity report validation between package verification and the browser viewer. Expose the `continuity` CLI command and public TypeScript API, render continuity reports in the static viewer, and publish a separate Action output; retain existing audit and handoff report contracts.

- Identify unknown or duplicate options in text-mode handoff comparisons instead of reporting an incorrect package count.

- Add `npm run build:offline` in `apps/relay-web` to build the viewer as one portable HTML file.

- Add optional local `baseline-package` and `fail-on-regression` inputs to the composite Action. The new `comparison-path` output points to comparison JSON even when a policy threshold is reached.

- Add `--fail-on-regression <low|medium|high>` to handoff comparisons. Exit 1 for qualifying new or worsened gaps while preserving text and JSON output.

- Add `relay handoff compare --json` for machine-readable gap changes, with optional structured `--inventory` data.

- Add optional `--inventory` to `relay handoff compare` for workflow, ownership and documentation changes across verified packages.

- Move the plugin manifest schema `$id` to the repository’s raw GitHub URL. Consumers using the previous URI should [update their schema mappings](spec/plugin-contract.md#manifest-schema-identifier).

- Redesign the local report viewer with paired file controls, compact change totals, a prominent Markdown download and separate inventory and baseline details.

- Introduce MaintainerTrail as the display name in the viewer and README. Existing `relay` commands and file formats are unchanged.

- Show workflow, CODEOWNERS and documentation changes in local handoff comparisons, including when gaps stay unchanged.

- Report `go.root-tests-not-detected` for Go module roots with source files and no detected root `*_test.go` file. Skip uncertain layouts.

- Search and filter handoff changes by severity in the viewer and download a local Markdown summary of all changes.

- Compare two local handoff JSON reports (2.0 or 2.1) in the web viewer using the same gap matching rules as the CLI.

- Add `relay handoff compare` to list new, no-longer-reported, and changed continuity gaps between verified handoff packages.

- Add deterministic Python continuity analysis that detects Python project markers and reports when conventional root-level or direct `test/` / `tests/` test files are absent; do not follow symlinks or treat unreadable test directories as empty.

- Add evidence-backed root-level ecosystem detection for Node.js, Python, Rust, Go, Java, .NET, Ruby, and PHP in handoff schema 2.1 while preserving schema 2.0 and 1.0 readers.

- Align handoff package verification with the report contract by validating gap identifier syntax and rejecting duplicate gap IDs, even when package checksums are recomputed.

- Bound repository `package.json` inspection to 1 MiB and handoff package verification entries to 50 MiB, using chunked reads that also enforce limits if a file grows after inspection.

- Honor the POSIX end-of-options delimiter for plugin package paths beginning with `--` instead of rejecting literal paths after option parsing has ended.

- Harden plugin repository-context reads, plugin manifest reads, and plugin entrypoint validation against FIFO blocking and file substitution by using non-blocking opens and opened-file identity checks; add FIFO regression tests.

- Reject duplicate finding IDs in audit reports and duplicate gap IDs in handoff reports loaded by the web viewer, matching the report contract and avoiding ambiguous UI entries.

- Harden handoff package verification against concurrent file substitution by reusing identity-checked, non-blocking, no-follow byte reads; add FIFO regression coverage.

- Fix eight verified repository audit regressions: harden package reads, correct inaccessible-root inference and CODEOWNERS precedence, accept BOM-prefixed package JSON, make root documentation matching case-insensitive, reject empty workflow filename stems, distinguish CLI threshold failures from execution errors, validate Action report output before publishing paths, and require each handoff manifest file exactly once. Add focused regression tests.
- Add explicit plugin set preflight: validate caller-supplied package directories together, reject duplicate plugin IDs, cap sets at 64 packages, sort deterministically, and expose public API and CLI without executing plugin code.
- Fix web report viewer drag-and-drop state so moving over nested drop-zone content does not clear the active drag state; add inside/outside transition tests.
- Pin third-party GitHub Actions used by RELAY workflows and the composite Action to the exact commit SHAs resolved by successful CI; retain release comments and document Dependabot-based updates.
- Reject plugin repository metadata URLs containing embedded username/password userinfo to prevent credentials being propagated as manifest metadata; align runtime validation, tests, and JSON Schema.
- Add pure plugin-finding output normalization with host-owned namespaced IDs, duplicate rejection, deterministic ordering, strict field/severity/path validation, limits, public TypeScript exports, and a versioned JSON Schema contract.
- Add a bounded read-only plugin repository context with safe relative paths, no-follow file reads, deterministic directory listings, symlink identification, and explicit filesystem result states; export its API and test path, size, and entry limits.
- Implement explicit plugin package preflight: validate manifest fields, strict SemVer and RELAY compatibility bounds, capabilities, unique check IDs, safe relative paths, regular non-symlink manifest/entrypoint files, and a 1 MiB manifest limit; add `relay plugin validate` without loading or executing plugin code.
- Specify the proposed RELAY plugin manifest and API v1.0, including explicit loading, namespaced findings, deterministic ordering, safe read-only repository context requirements, and the plugin trust boundary; add a schema fixture test.
- Upgrade generated handoff reports to schema 2.0 with audit-derived continuity gaps and severity summaries; preserve schema 1.0 reading, Markdown rendering, and package verification.
- Add a React and Tailwind static report viewer for audit and handoff JSON, with local file loading, strict schema checks, severity filtering, search, mobile layouts, and no server-side upload or persistence; add isolated web dependency locking and CI type-check/build/audit.
- Extend the composite GitHub Action to emit a verified handoff package directory alongside the audit JSON report, expose `handoff-package-path`, and smoke-test the package with the built CLI.
- Add `relay handoff verify <package-directory>` and a public verification API to validate package structure, manifest schema, SHA-256 checksums, report shape, and Markdown/JSON consistency; reject symlinked entries and unexpected files.
- Add a portable handoff report directory with Markdown, JSON, and a SHA-256 manifest; enforce output-path containment, no-overwrite behavior, owner-only file permissions, and checksum validation in CI.
- Add `relay handoff <directory> --output <directory>` to create a new report package with Markdown, JSON, and SHA-256 manifest; refuse overwrite and destinations inside the inspected repository.
- Add `relay handoff <directory>` with a safe Markdown renderer by default and `--json` output; document and test command parsing, hostile path escaping, and installed-package CLI behavior.
- Add a typed, deterministic handoff discovery API with a separate versioned JSON Schema; inventory recognized package script names, workflow paths, CODEOWNERS location, documentation status, and license filename without copying raw script bodies or interpreting workflow contents.
- Detect CODEOWNERS files in GitHub's supported locations, distinguish missing ownership from unreadable locations, test symlink/permission boundaries, and add a default owner policy for this repository.
- Add a preview composite GitHub Action with severity thresholds and a JSON report-path output; smoke-test it against RELAY in CI.
- Compile an independent NodeNext TypeScript consumer against the installed package tarball in CI to verify public type resolution through the package exports map.
- Expose a reusable `auditRepository` package API with public report types, schema/finding registries, project version, and emitted TypeScript declarations; verify a clean tarball import and audit call in CI.
- Report `license.directory-unreadable` when the repository root cannot be listed instead of incorrectly claiming no license file exists; add a permission regression test.
- Reject symlinked root documentation, Node.js markers, and `.github` workflow directory paths; return evidence for unreadable workflow directories instead of aborting the audit.
- Refuse to follow symlinked root documentation, Node.js markers, and `.github/workflows` directories; report unreadable workflow directories instead of aborting the entire audit.
- Prevent package metadata reads through symlinks, classify broken symlinks as non-files, and ignore symlinked Node.js marker files; add security regression tests for external and broken targets.
- Distinguish missing, non-file, and uninspectable documentation paths so evidence does not incorrectly claim that an existing directory was not found.
- Centralize all emitted finding IDs in a TypeScript literal registry, type findings against it, publish a severity/condition catalog, and test ID uniqueness and schema-pattern compatibility.
- Add `relay --version` and `-V` output, with a regression test keeping the CLI version synchronized with package metadata.
- Publish a versioned Draft 2020-12 JSON Schema for audit reports; centralize the TypeScript schema version and test report structure, stable IDs, severity counts, and serialization invariants.
- Define a `relay` executable for the built CLI, keep test files out of package output, and verify the packed artifact in CI.
- Distinguish missing, non-file, unreadable, and malformed package.json states so audit evidence identifies the actual filesystem condition.
- Require supported Node.js 22+ runtimes and test Node.js 22, 24, and 26 in CI; add an `.nvmrc` default for local development.
- Configure weekly Dependabot pull requests for npm and GitHub Actions, grouping routine patch/minor updates while leaving major upgrades individually reviewable.
- Upgrade Vitest to patched 4.1.12, commit the npm dependency lockfile, use reproducible npm ci installs, and fail CI on high or critical npm advisories.
- Detect missing root license files using a conservative set of common license filenames; report evidence without claiming to validate license terms.
- Add configurable CLI failure thresholds using --fail-on low|medium|high, with severity ordering and regression tests.
- Add tested CLI help output and reject unknown or duplicate command-line options.
- Return explicit exit codes from the CLI and cover JSON, human-readable, invalid-argument, and invalid-directory behavior.
- Replaced the placeholder README with installation, usage, supported checks, and limitation documentation; added the Apache License 2.0 text to match package metadata.
- Scope missing package.json findings to repositories with explicit Node.js markers, avoiding false positives for other ecosystems.
- Detect GitHub Actions workflow files by their .yml or .yaml extension instead of treating any workflows directory as sufficient.
- Report missing package.json metadata as a medium-severity finding when Node.js project markers are present.
- Added deterministic checks for key project documentation, Node package scripts, and GitHub Actions workflow presence.
- Added an initial CLI and unit tests.
