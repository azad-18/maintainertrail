# RELAY Finding ID Catalog

This catalog is the stable set of finding identifiers emitted by the current audit engine. The source registry is `FINDING_IDS` in `src/types.ts`; `AuditFinding.id` is typed from that registry so the scanner cannot introduce an unregistered identifier accidentally.

Consumers should branch on these identifiers, not on finding titles, evidence wording, recommendation text, or array position.

| Finding ID | Default severity | Condition |
|---|---|---|
| `docs.readme` | high | Root `README.md` is missing, is not a regular file, or cannot be inspected. |
| `docs.contributing` | medium | Root `CONTRIBUTING.md` is missing, is not a regular file, or cannot be inspected. |
| `docs.security` | medium | Root `SECURITY.md` is missing, is not a regular file, or cannot be inspected. |
| `docs.changelog` | low | Root `CHANGELOG.md` is missing, is not a regular file, or cannot be inspected. |
| `maintainers.codeowners-missing` | medium | No regular CODEOWNERS file was found in `.github/CODEOWNERS`, `CODEOWNERS`, or `docs/CODEOWNERS`. |
| `maintainers.codeowners-unreadable` | medium | No CODEOWNERS file could be confirmed because one or more supported locations could not be inspected. |
| `license.missing` | high | No recognized root license filename was detected. This is filename detection only. |
| `license.directory-unreadable` | high | RELAY could not list the repository root to inspect license filenames. |
| `node.package-json-missing` | medium | A real, non-symlink Node.js marker exists but root `package.json` does not. |
| `node.package-json-not-file` | high | Root `package.json` is a directory, symlink, or other non-regular filesystem object. |
| `node.package-json-unreadable` | high | Root `package.json` is unreadable or exceeds RELAY's 1 MiB metadata inspection limit. |
| `node.package-json-invalid` | high | Root `package.json` contains malformed JSON or a non-object top-level JSON value. |
| `node.scripts` | medium | `package.json` does not define a usable `scripts` object. |
| `node.script.test` | medium | The `test` script is missing, not a string, or empty. |
| `node.script.build` | medium | The `build` script is missing, not a string, or empty. |
| `github.actions-missing` | low | No direct `.yml` or `.yaml` workflow file was detected inside real, non-symlink `.github` and `.github/workflows` directories. |
| `python.tests-not-detected` | low | A Python project marker or root Python source file exists, but no conventional `test_*.py` or `*_test.py` file was detected at the root or directly inside root `test/` or `tests/` directories. |
| `go.root-tests-not-detected` | low | Regular root `go.mod` and non-test `.go` source detected without a conventional root `*_test.go` file. Limited to the root package candidate. |

## Stability rules

- Once released, an ID must never be repurposed to describe a different condition.
- Improving title, evidence, or recommendation wording does not change the ID.
- A materially different condition requires a new ID.
- Deprecated IDs remain reserved and must not be reused.
- Every emitted ID must be declared in `FINDING_IDS`, satisfy the report schema's ID pattern, and have a regression test for its triggering condition.

Severity describes default review priority. It is not a probability, legal judgement, or guarantee that a project is unsafe.
