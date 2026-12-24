**Current version: `2.2`**

The schema 2.2 machine-readable contract is published in [`handoff-report-v2.2.schema.json`](handoff-report-v2.2.schema.json) using JSON Schema Draft 2020-12. Schema 2.1 remains in [`handoff-report.schema.json`](handoff-report.schema.json). The 2.0 contract is preserved in [`handoff-report-v2.0.schema.json`](handoff-report-v2.0.schema.json), and the legacy 1.0 contract is preserved in [`handoff-report-v1.0.schema.json`](handoff-report-v1.0.schema.json). TypeScript types and version constants are defined in `src/handoff-types.ts`; the producer is `buildHandoffReport` in `src/handoff.ts`.

## Purpose

The handoff report is a deterministic repository inventory and continuity-gap summary. It records observable paths, a small allowlist of operational script names, and audit findings with their existing evidence and recommendations. It does not claim that detected commands work, that workflows pass, or that named code owners have permission to review changes.

## Top-level fields

| Field | Meaning |
|---|---|
| `schemaVersion` | Independent handoff report contract version, currently `2.2`. |
| `target` | Absolute filesystem path of the inspected repository. |
| `project` | Legacy Node.js signal, detected ecosystem markers, package metadata status, and recognized script names. |
| `project.ecosystems` | Schema 2.1 and 2.2 optional, sorted list of recognized ecosystems and root-level regular-file markers. |
| `operations` | Workflow directory status and sorted workflow file paths. |
| `maintainers` | Supported CODEOWNERS path presence, without parsing its contents. |
| `continuity` | Root documentation statuses and recognized root license path. |
| `gaps` | Schema 2.0, 2.1 and 2.2: audit findings projected as continuity gaps with stable IDs, severity, evidence, and recommendations. |
| `gapSummary` | Schema 2.0, 2.1 and 2.2: total and per-severity gap counts, consistent with `gaps`. |
| `maintainerContinuity` | Schema 2.2 optional: complete, independently versioned continuity report schema 1.0, including explicit maintainers, responsibility areas, knowledge references and evidence-backed findings. |

## Evidence semantics

- `project.ecosystem` is a legacy Node.js-only signal. It is `nodejs` when a root package.json path exists or a regular Node.js marker file is present. Otherwise it is `unknown`.
- `project.ecosystems` in schemas 2.1 and 2.2 detects `dotnet`, `go`, `java`, `nodejs`, `php`, `python`, `ruby`, and `rust` from explicit root-level regular files. Each entry lists the exact marker filenames. It does not inspect nested directories, parse project manifests, or infer an ecosystem from source-code extensions alone. Symlinks and directories do not count as markers. If the repository root cannot be listed, the optional inventory is omitted rather than reported as empty.
- `project.packageJson` distinguishes regular metadata, missing paths, non-file paths (including symlinks), unreadable paths, and invalid JSON or top-level values.
- Each gap has a stable ID, severity, title, evidence, and recommendation. IDs must be unique within the report. The verifier rejects duplicate or malformed IDs even if a package manifest is recomputed. `gapSummary` is recalculated from the gap array and must equal its per-severity counts.
- `project.scripts` lists only non-empty names from the fixed allowlist: `build`, `dev`, `format`, `lint`, `start`, `test`, and `typecheck`. Raw script bodies are intentionally excluded because arbitrary shell strings can contain embedded credentials or other sensitive values.
- `operations.workflowsDirectory` describes whether the supported workflow directory could be inspected. `operations.workflows` contains sorted repository-relative paths for direct regular `.yml` and `.yaml` files. YAML is not parsed, and workflow run status is not queried.
- `maintainers.codeownersPath` selects the first regular file in GitHub's supported order: `.github/CODEOWNERS`, root `CODEOWNERS`, then `docs/CODEOWNERS`. Contents, user identities, team membership, and write permissions are not validated.
- Documentation statuses describe path type and inspectability, not document quality or readability. `licensePath` is a recognized root filename only; license text and legal suitability are not evaluated.
- `maintainerContinuity` embeds the complete schema 1.0 continuity report. Its records are declarations, not verified claims about a person’s availability or competence. File references are checked locally by the analyzer; staleness findings are produced only when an explicit `asOf` date is supplied. A missing manifest produces an empty, explicit report rather than inferred maintainer assignments.\n- Repository-relative paths use forward slashes and output arrays are sorted to keep repeated reports stable. No timestamp or network-derived state is added.

## Filesystem and privacy behavior

RELAY does not follow symlinks for package metadata, root documents, Node.js markers, workflow directories, CODEOWNERS paths, or license entries. The explicitly selected target directory may itself be a symlink. Package metadata is opened without following symlinks where the platform supports `O_NOFOLLOW`; root `package.json` inspection is limited to 1 MiB, and larger files are reported as unreadable. Handoff package entries are limited to 50 MiB each during creation and verification.

The absolute `target` can reveal a local username, directory layout, or CI runner path. Review or redact it before publishing reports in public issues, logs, or artifacts.

## Compatibility

The handoff schema is versioned independently from the audit report schema. New reports use schema 2.2; consumers and the package verifier continue to accept schema 2.1, 2.0 and legacy schema 1.0 reports. The 2.0 change added required `gaps` and `gapSummary` fields and was a major-version change:

- Non-shape changes do not increment the version.
- Additive optional fields increment the minor version. Schema 2.1 adds optional `project.ecosystems`; schema 2.2 adds required `maintainerContinuity` while retaining 2.1, 2.0 and 1.0 reader and verifier paths.
- Schema 2.0 added required gap fields while retaining the 1.0 reader and verifier path.
- Removing or renaming fields, changing types or meanings, or making an optional field required is breaking and increments the major version.

Consumers should ignore unknown properties and validate reports against the version they support.

## Handoff package directory

The CLI can create a new output directory using `relay handoff <target> --output <directory>`. The directory contains:

- `handoff.json`: the versioned handoff report.
- `handoff.md`: a human-readable rendering of the same report.
- `manifest.json`: package schema version, handoff report schema version, and SHA-256 checksums for both report files.

The destination directory must not already exist, its parent must exist, and it must be outside the inspected repository. RELAY resolves the destination parent before checking containment so a symlinked parent cannot bypass the repository-boundary check. It creates the directory with owner-only permissions where supported and refuses to overwrite existing paths. The package contains report data only; it does not copy arbitrary source files, workflow contents, script bodies, or credentials. The absolute target path remains in the report and may reveal local directory information.

## Package verification

Run `relay handoff verify <package-directory>` to validate a generated package. Verification requires exactly the three expected regular files, validates the manifest structure and supported version, checks the SHA-256 values for the JSON and Markdown reports, validates the report's required structure, and confirms the Markdown rendering matches the JSON report. Symlinked entries and unexpected files are rejected.

The manifest is stored alongside the files it describes. Verification therefore detects accidental corruption and changes that are not accompanied by a matching manifest update; it does not provide cryptographic authenticity or prove who created the package. For trusted distribution, deliver the manifest through a separate trusted channel or sign the package in a future release.
