# RELAY Audit Report Contract

**Current version: `1.0`**

The machine-readable contract is published in [`audit-report.schema.json`](audit-report.schema.json), using JSON Schema Draft 2020-12. The TypeScript interfaces are defined in `src/types.ts`; the report producer uses the shared `REPORT_SCHEMA_VERSION` constant so the emitted version cannot silently drift from the type declaration.

## Top-level report

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | string | Contract version. Currently `1.0`. |
| `target` | string | Absolute filesystem path of the audited repository. |
| `findings` | array | Evidence-backed audit findings. The array may be empty. |
| `summary` | object | Count of all findings and counts by severity. |

## Finding

Every finding contains:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable machine-readable identifier, such as `docs.readme`. |
| `severity` | `low`, `medium`, or `high` | Maintainer review priority. |
| `title` | string | Human-readable finding name. |
| `evidence` | string | Observable repository evidence supporting the finding. |
| `recommendation` | string | Action a maintainer can consider. |

Finding identifiers are the programmatic keys. Consumers must not derive logic from titles, recommendation wording, array positions, or the ordering of findings. A finding ID must not be repurposed to describe a different condition. The current stable ID registry and each condition's default severity are listed in the [finding ID catalog](finding-ids.md).

## Summary invariants

- `summary.total` equals `findings.length`.
- `summary.high`, `summary.medium`, and `summary.low` equal the number of findings at each respective severity.
- The three severity counts sum to `summary.total`.
- Every finding has a unique ID within one report.

These values are derived from the same findings array. Consumers should not treat the summary as an independent or approximate score.

## Compatibility and versioning

The version is `major.minor`:

- A patch that does not change the report shape or meaning does not change the schema version.
- An additive, optional field increments the minor version. Consumers should ignore properties they do not recognize.
- Removing or renaming a field, changing a field's type or meaning, making an optional field required, or changing the meaning of a finding ID or severity is breaking and increments the major version.

The JSON Schema intentionally leaves unknown object properties permitted so older consumers can ignore additive fields. Producers must continue to emit every field listed as required for the report version they declare.

## Privacy note

`target` is an absolute local path. It can reveal a developer's local username, directory layout, or CI runner path. Review or redact this value before publishing reports in public issues, logs, or artifacts.

## Validation expectations

Consumers should validate reports against the schema version they support, then use finding IDs and severity values rather than matching prose. RELAY's tests check the schema artifact, the emitted TypeScript report shape, unique IDs, severity counts, and JSON serialization round-tripping.
