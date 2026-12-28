# Handoff comparison JSON 1.0

Run `relay handoff compare before after --json` on two verified handoff package directories. The CLI verifies both packages before emitting one JSON object on stdout. Either input can use handoff schema 2.0, 2.1, or 2.2. Comparison version 1.0 is independent of the input versions. Legacy handoff 1.0 has no gaps and cannot be compared.

By default a comparison exits with code 0 even when gaps change. In JSON mode invalid arguments, failed verification or incompatible packages produce exit code 2, an error on stderr and empty stdout. Explicit help still prints help. Each flag can appear once, in either order. Use `relay handoff compare --json -- before --inventory` to treat the last token as a literal directory name.

## Optional CI threshold

```sh
relay handoff compare before after --json --inventory --fail-on-regression medium
```

With `--fail-on-regression <low|medium|high>`, a verified comparison returns 1 when at least one of these conditions holds, otherwise 0.

- An ID in `added` has severity at or above the threshold.
- An ID in `changed` has a strictly higher severity than before and its new severity is at or above the threshold.

The order is `low < medium < high`. At threshold `medium`, both low → medium and medium → high trigger the gate. Unchanged, improved or disappeared gaps, text-only edits and inventory changes (including unknown inventory) do not. Both successful exit codes produce the same comparison payload. Invalid thresholds, duplicate options, verification failures and incompatible packages return 2. Place options before the POSIX `--` delimiter.

## Example

```json
{
  "kind": "handoff-comparison",
  "schemaVersion": "1.0",
  "counts": { "added": 1, "noLongerReported": 0, "changed": 1 },
  "added": [{ "id": "python.tests-not-detected", "severity": "low" }],
  "noLongerReported": [],
  "changed": [{
    "id": "docs.readme",
    "beforeSeverity": "medium",
    "afterSeverity": "high",
    "fields": ["severity", "evidence"]
  }]
}
```

Check `kind` and `schemaVersion` before reading fields. Each count equals the length of the corresponding array. Arrays are sorted by stable finding ID. Added entries carry the current severity and entries no longer reported carry the baseline severity. Disappearance alone does not prove a fix.

Changed entries always include both severities (`low`, `medium` or `high`), even when they match. The nonempty `fields` array lists only changed keys in this order — `severity`, `title`, `evidence`, `recommendation`. No raw title, evidence, recommendation, package location or report target is included.

## Optional inventory

Add `--inventory` to include the following members under `inventory`. Otherwise the key is absent. Inventory changes do not affect gap counts.

- `workflows` has `status` equal to `known` and sorted, unique `added` and `removed` path arrays. Two empty arrays indicate no file changes. A missing directory is empty. An unreadable, ambiguous or unsafe comparison yields only `{"status":"unknown"}`. Exported paths are direct files under `.github/workflows/` with ASCII letters, digits, spaces, dots, underscores or hyphens and a YAML extension.
- `codeowners.before` and `codeowners.after` each contain `status` (`present`, `missing` or `unreadable`) and `path`. A present file can have path `CODEOWNERS`, `.github/CODEOWNERS` or `docs/CODEOWNERS`. Other paths are reported as `null`, including when the location is unavailable.
- `documents` always lists `readme`, `contributing`, `security` and `changelog` in that order. Each entry has `name`, `before` and `after`. Status values are `present`, `missing`, `not-file` or `unreadable`.

Treat unreadable statuses as unknown. Keep sensitive information out of IDs and filenames, which can appear in CI artifacts.
