# MaintainerTrail Release Process

MaintainerTrail (formerly RELAY) is currently unpublished and its CLI and report contracts are still evolving. The existing npm package name (`relay-continuity-audit`) and CLI executable (`relay`) are intentionally retained for compatibility during development. Handoff schema 2.2 optionally embeds the independently versioned maintainer continuity report; schemas 1.0, 2.0 and 2.1 remain supported. This document defines the checks required before creating a public release. A release must not be made merely because CI is green.

## Release prerequisites

Before preparing a version:

- The release commit is on `main`, with a clean working tree and all required CI checks passing.
- The active `Protect main` repository ruleset requires pull requests and all nine CI status checks, and blocks branch deletion and force pushes. It currently requires zero approving reviews, so the maintainer must perform and record a deliberate self-review before merging.
- There are no unresolved release-blocking defects or known security regressions.
- The README accurately describes shipped behavior and labels previews and limitations.
- The audit, handoff, plugin, and package schemas match the implementation and their compatibility documentation.
- The changelog contains user-visible changes, compatibility notes, and known limitations.
- The package contents have been inspected; no tests, private fixtures, credentials, or unrelated files are included.
- Root and web dependency audits report no unresolved high-severity vulnerabilities.
- The repository and package metadata identify `azad-18/maintainertrail`.

## Prepare a release

1. Choose the version according to Semantic Versioning. While the project is below 1.0.0, public APIs and schemas may still evolve; breaking changes must still be documented clearly.
2. Update the version in `package.json`, the root entry in `package-lock.json`, and `src/version.ts`. Keep the web application's independent version unchanged unless it is also being released.
3. Update `CHANGELOG.md`: move completed entries out of Unreleased into a dated version section. Do not claim fixes or features that were not merged.
4. Review schema compatibility. A breaking report-shape or finding-ID meaning change requires a major schema version increment and migration notes.
5. Run the full verification sequence from a clean checkout:

   ```sh
   npm ci
   npm audit --audit-level=high
   npm run typecheck
   npm test
   npm run build
   npm pack --dry-run
   npm ci --prefix apps/relay-web
   npm audit --prefix apps/relay-web --audit-level=high
   npm run typecheck --prefix apps/relay-web
   npm run build --prefix apps/relay-web
   npm run build:offline --prefix apps/relay-web
   npm run test:offline --prefix apps/relay-web
   ```

6. Inspect the package file list and install the generated tarball into a clean temporary consumer. Verify the CLI, public JavaScript API, TypeScript declarations, schemas, handoff package generation, and package verification.
7. Confirm the GitHub Action still works from a clean consumer workflow. Publish a release reference only after the release commit has passed the full workflow.

## npm publication

The root package currently has `private: true` intentionally. Do not remove it until:

- The npm package name and ownership are confirmed.
- The package contents and public API are reviewed.
- The maintainers explicitly approve the first publication.
- npm trusted publishing with provenance is configured for the release workflow.

When npm publication is approved, set `private: false` in the release commit and verify that the package metadata contains the correct repository, license, entrypoints, declarations, and included specification files. Prefer npm trusted publishing/OIDC with provenance over a long-lived npm token. Never commit credentials or place tokens in source files, workflow YAML, issue comments, or chat.

After publishing, install the exact published version in a clean environment and verify its CLI and library entrypoints. If a release is defective, publish a corrected patch version; do not silently replace or rewrite an already published version.

## GitHub release and Action references

- Create an annotated Git tag matching the package version, for example `v0.1.0`, only after the release commit is on `main`.
- `.github/workflows/release.yml` verifies the tag is on `main`, reruns core and web verification, smoke-tests the composite Action, inspects the npm tarball contents, installs the tarball in a clean consumer, and creates a GitHub Release with the tarball and offline viewer. It does not publish to npm.
- Create no release tag until a maintainer explicitly approves the version and changelog contents.
- Keep third-party Actions pinned to full commit SHAs in workflows and `action.yml`.
- Tell Action users to pin MaintainerTrail to the full release commit SHA, not a mutable branch or tag, for reproducible production workflows.
- Do not update a moving major Action tag until the tagged commit has passed release verification.

## Post-release checks

- Confirm the npm package page and GitHub Release show the same version.
- Verify installation in a clean Node.js environment.
- Verify the documented CLI commands and GitHub Action reference.
- Check that the release tag points to the intended commit.
- Open follow-up issues for known limitations rather than hiding them in release notes.
