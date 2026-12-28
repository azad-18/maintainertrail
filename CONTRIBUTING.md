# Contributing to MaintainerTrail

Thanks for considering a contribution.

## Development setup

- Install Node.js 22 or later.
- Clone the repository.
- Install the exact locked dependencies with `npm ci`.

## Local checks

CI tests the core package on Node.js 22, 24, and 26 on Linux, and runs a Node.js 22 compatibility matrix on Linux, macOS, and Windows. Platform-specific filesystem tests are skipped only where the operating system does not provide the required primitive.

Run these commands before opening a pull request:

- `npm run typecheck`
- `npm test`
- `npm run build`

## Pull requests

Use the repository's pull request template to record motivation, implementation scope, actual verification results, documentation changes, and security considerations. Bug reports and feature proposals should use the structured issue forms so maintainers can reproduce defects and evaluate proposals against MaintainerTrail's design constraints.

- Keep changes focused and explain the problem they solve.
- Add or update tests for behavior changes.
- Include evidence for new audit findings and explain why each recommendation is useful.
- Do not add network calls or paid-service requirements to the core audit engine without prior discussion.

## Reporting issues

Please include the Node.js version, operating system, command run, expected behavior, actual behavior, and a minimal reproduction where possible.

## Web report viewer

The independent web application lives in `apps/relay-web`. Install its locked dependencies and run its checks with:

- `npm ci --prefix apps/relay-web`
- `npm run typecheck --prefix apps/relay-web`
- `npm run build --prefix apps/relay-web`
- `npm run build:offline --prefix apps/relay-web`
- `npm run test:offline --prefix apps/relay-web`

Build the CLI from the repository root with `npm ci` and `npm run build` before running `test:offline`. The offline smoke test opens the built HTML via `file://` in installed Chrome with networking disabled, loads the sample and reads the downloaded Markdown. It also creates and verifies two temporary handoff packages with the built CLI and checks their JSON reports against the browser comparison and export. Set `CHROME_PATH` to an absolute Chromium executable path to use that browser instead. The test uses the development-only `playwright-core` package and does not download browsers.

The root `npm test` command also runs the web report parser tests. The viewer is a static client application; do not add a backend upload endpoint or persistent browser storage for repository reports without an explicit privacy and security review.

## GitHub Actions dependency updates

Third-party GitHub Actions in repository workflows and the composite Action are pinned to full commit SHAs. Keep the human-readable upstream release in a YAML comment (for example, `# v7`). Dependabot is configured to check GitHub Actions weekly; review the upstream release, resolved commit, and changelog before accepting a SHA update. Do not replace a full commit SHA with a mutable version tag in security-sensitive workflows.
