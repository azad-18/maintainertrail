# SMAT-Inspired Maintainer Coordination Model

**Status:** Design proposal only. This document does not describe shipped behavior or change the current audit and handoff contracts.

**Applies to:** MaintainerTrail (formerly RELAY)

**Research basis:** Zhang et al., *Self-Managing Agent Teams: Achieve Collective Intelligence*, arXiv:2612.34628v1, especially Sections 2, 4 and 5 and Appendix A.2. The paper's central design separates team structure management from shared-context management.

## 1. Objective

Extend MaintainerTrail's continuity model from repository-level evidence to explicit, reviewable knowledge about who is responsible for critical project areas and where the operating knowledge for those areas lives.

The product adaptation is **self-managing maintainer continuity**, not an autonomous agent framework. The people maintaining a project remain in control. MaintainerTrail should make responsibility gaps, missing backups, stale runbook references and incomplete handoffs visible without guessing who is capable, available or authorized.

This complements the existing local audit and handoff report. It does not replace them.

## 2. Why the research maps to MaintainerTrail

The paper argues that a team needs to adapt both:
1. **Team structure:** who participates, who takes a task, and when responsibility is handed off.
2. **Shared context:** which notes are current, searchable and useful to later participants.

MaintainerTrail already inventories repository operations and continuity material, detects evidence-backed gaps, and packages handoff reports. Its current handoff model records a CODEOWNERS path/status, documentation status, workflow inventory, ecosystem markers and audit-derived gaps. It does not yet model responsibility assignments or a curated operational-knowledge index.

The useful transfer is therefore a small, explicit continuity contract on top of the existing deterministic scanner—not a general multi-agent orchestration layer.

## 3. Adaptation map

| SMAT concept | MaintainerTrail interpretation | Product boundary |
|---|---|---|
| Recruit | A maintainer proposes or accepts responsibility for an area; a backup is named where appropriate. | A declaration reviewed through the repository's normal contribution process. It must not invite accounts or grant permissions automatically. |
| Wait | A responsibility is marked blocked or awaiting a dependency. | A recorded state with an explanation and optional review date; no background worker is implied. |
| Wake | A blocked responsibility is made actionable after its dependency is resolved. | A reviewed state change in repository data. Notifications are a separate, optional future integration. |
| Retire | A maintainer releases an assignment and a successor or uncovered gap is recorded. | Preserve the handoff history; never silently erase completed work or its evidence. |
| Post / search | Publish and retrieve operational notes, runbook references, decisions and known constraints. | Search only explicit, versioned records and repository-relative references. |
| Edit | Correct or supersede a note when its scope or facts change. | Keep revision provenance and show which version is current. |
| Delete | Withdraw a duplicate, unsafe or obsolete note from current use. | Prefer an explicit withdrawal/tombstone with a reason; do not destructively erase history from the continuity record. |

SMAT grants each agent equal authority to reorganize its team. MaintainerTrail should not copy that authority model literally: an open-source repository has maintainers, contributors, reviewers and permission boundaries. A local JSON declaration is not proof of GitHub access, identity, consent or authority.

## 4. Proposed data model

If implementation is approved, introduce an **optional** repository-owned file at:

`.maintainertrail/continuity.json`

Use JSON initially, not YAML. Node.js can parse JSON without adding a runtime dependency, and strict JSON avoids a second parser and ambiguous YAML features. The file is declarative input; MaintainerTrail must never execute values in it.

The first schema should cover only three concepts:

### 4.1 Maintainer references

A maintainer reference is a stable local identifier plus an optional public profile handle or URL. Do not require email addresses, phone numbers, private availability details or credentials. A declared handle is user-provided metadata, not a verified identity.

### 4.2 Responsibility areas

A responsibility area represents a critical subsystem or operating workflow, such as release engineering, CI, packaging, security response or a core module. It should support:
- A stable area ID and human-readable title.
- A primary maintainer reference and optional backup references.
- A short scope statement.
- Repository-relative runbook or evidence paths.
- A last-reviewed date and optional review interval.
- An explicit state such as `active`, `blocked`, `needs-backup` or `retired`.

A missing primary or backup must be reported as a coverage gap only when the project has explicitly declared that area and its coverage expectations. MaintainerTrail must not infer ownership from commit counts, file authorship or CODEOWNERS syntax alone.

### 4.3 Knowledge references

A knowledge entry should be a small index record, not a second documentation system. It may point to a runbook, architecture decision, incident note, release procedure or known limitation using repository-relative paths. Include a stable ID, type, title, related area IDs, review date and a supersession/withdrawal reference when applicable.

Prefer links to maintained documentation over copying large blocks of text into JSON. Never place tokens, passwords, private keys, personal contact data or other secrets in this file. The file is version-controlled and may be public.

## 5. Evidence and deterministic analysis rules

This feature must preserve MaintainerTrail's strongest invariant: every reported gap has concrete evidence and a clear explanation.

1. **Explicit declarations only.** Responsibility areas and knowledge records come from the optional file. Do not infer a named owner or a maintainer's competence.
2. **Repository-relative paths only.** Reject absolute paths, traversal segments, symlink escapes and unsupported filesystem objects. Resolve references through the same defensive filesystem boundary used by the scanner.
3. **No hidden clock.** Time-based staleness checks must use an explicit `asOf` input. If no `asOf` value is supplied, do not emit time-dependent findings. This keeps repeated scans reproducible.
4. **No implicit GitHub lookups.** The core remains offline and token-free. It must not query GitHub to validate handles, permissions, team membership, branch protection or review status.
5. **No false claims of validation.** A path existing does not prove its instructions are correct. A maintainer reference does not prove the person is available. A backup declaration does not prove the backup has accepted the responsibility.
6. **Stable output.** Sort records and findings by stable IDs. Derive summary counts from the final findings array. Use stable finding IDs and explicit evidence paths/JSON pointers.
7. **Untrusted input.** Enforce file-size, string-length, array-count and path limits. Treat all manifest strings as text in the CLI and web viewer; never render them as HTML.

Potential first checks, subject to schema review:
- A responsibility refers to an unknown maintainer ID.
- A critical area has no primary maintainer.
- A critical area has no declared backup where the project marked one as required.
- A required runbook reference is missing or is not a regular file.
- A knowledge record refers to an unknown area or supersedes an unknown record.
- A review date exceeds an explicitly configured interval when an explicit `asOf` date is provided.
- A retired assignment remains the only declared coverage for an area.

Do **not** report that a maintainer is inactive merely because they have not authored recent commits. That signal is too weak and can be misleading.

## 6. Proposed integration with current contracts

Do not silently add coordination fields to handoff schema 2.1. That schema already has published compatibility expectations and validation logic.

Use this sequence:

1. Define a separate versioned coordination schema and contract.
2. Implement a bounded parser/validator that returns normalized records or structured validation errors.
3. Add deterministic continuity checks that consume the normalized records.
4. Only after those contracts are stable, add an optional coordination section to a new handoff schema version. Keep existing 1.0, 2.0 and 2.1 readers and verification behavior intact.
5. Update the Markdown renderer, package verifier, static viewer and GitHub Action together when the report schema changes.

The scanner must behave exactly as it does today when `.maintainertrail/continuity.json` is absent. An invalid optional file should produce a clear validation result; it must not be silently treated as an empty, healthy continuity plan.

## 7. Implementation milestones

### M0 — Contract and threat-model review
- Agree the minimal JSON schema, stable IDs, limits and date semantics.
- Decide which responsibility types are in scope for the first version.
- Review public-data and personal-information risks.
- Acceptance: schema examples, invalid examples, compatibility notes and threat model reviewed before implementation.

### M1 — Parser and schema
- Add the schema under `spec/`.
- Add TypeScript types and a pure parser/validator.
- Add fixtures for valid input, malformed JSON, unknown references, duplicate IDs, invalid dates, unsafe paths, oversized data and unknown fields.
- Acceptance: deterministic normalized output; no filesystem writes, network calls or runtime dependencies.

### M2 — Evidence-backed checks
- Integrate the normalized declarations into the continuity analysis.
- Add stable finding IDs, evidence and remediation guidance.
- Add an explicit `asOf` input for time-based checks.
- Acceptance: tests prove that absent configuration preserves existing reports and that each finding can be traced to a declaration and repository path.

### M3 — Handoff and comparison
- Add an optional coordination section to a new handoff schema version only after the standalone contract is stable.
- Extend Markdown rendering, verification, comparison and compatibility tests.
- Acceptance: old handoff packages remain verifiable; new packages are deterministic and reject inconsistent JSON/Markdown representations.

### M4 — Viewer and Action
- Display responsibility coverage and knowledge references in the static viewer.
- Expose the same report through the existing GitHub Action without adding a GitHub API dependency.
- Acceptance: browser rendering treats input as untrusted text; Action outputs remain backward compatible.

### M5 — Optional integrations, only if justified
- Consider GitHub issue/PR links or notifications as separate adapters.
- Keep integrations opt-in, least-privilege and outside the deterministic core.
- Do not introduce autonomous assignment, invitation, permission changes or agent execution as part of this feature.

## 8. Security, privacy and governance

- The repository manifest is public project data unless the repository is private. Contributors must review it before publishing.
- Do not store secrets or personal contact details.
- Do not expose GitHub tokens to the scanner or web viewer.
- Treat manifest content and referenced files as untrusted.
- Do not execute scripts, plugins, workflow files or command strings from the manifest.
- Do not automatically add collaborators, change permissions, assign issues or merge pull requests.
- Preserve retired and superseded records sufficiently to explain handoffs, while supporting explicit withdrawal of unsafe content.
- Do not label the manifest as cryptographically authenticated. Git commit metadata alone is not proof of identity.

## 9. Success measures

Evaluate usefulness using reproducible repository fixtures and real maintainer feedback, not agent count or model usage.

Useful measures include:
- Percentage of declared critical areas with a primary and required backup.
- Percentage of required runbook references that resolve to regular files.
- Number of unknown or uncovered responsibility references.
- Number of stale records detected under an explicit `asOf` date.
- Whether a new maintainer can locate the runbook and responsible contact route for a critical workflow.
- Regression rate and runtime overhead on repositories without the optional file.

The feature should add **zero model/API cost** to local scans. A future external adapter must disclose its own cost and permissions.

## 10. Explicit non-goals

- Building a general-purpose multi-agent runtime.
- Recruiting or running AI agents inside MaintainerTrail.
- Requiring an LLM, hosted service, database, GitHub token or paid API.
- Inferring human availability, skill, trustworthiness or permission from repository activity.
- Replacing CODEOWNERS, GitHub teams, issue assignment or human review.
- Treating a self-declared responsibility as proof that a handoff has been accepted.

## Research-to-product conclusion

SMAT's strongest lesson for MaintainerTrail is that continuity depends on keeping both responsibility and shared knowledge current. The product should apply that lesson through explicit, reviewable, evidence-linked maintainer records, while retaining its local-first, deterministic and security-conscious architecture.

This is an adaptation of design principles, not an implementation or reproduction of the SMAT system.
