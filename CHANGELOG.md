# Changelog

Not yet released.

## Unreleased

- Scope missing package.json findings to repositories with explicit Node.js markers, avoiding false positives for other ecosystems.
- Detect GitHub Actions workflow files by their .yml or .yaml extension instead of treating any workflows directory as sufficient.
- Report a missing root package.json as a high-severity, evidence-backed finding.
- Added deterministic checks for key project documentation, Node package scripts, and GitHub Actions workflow presence.
- Added an initial CLI and unit tests.
