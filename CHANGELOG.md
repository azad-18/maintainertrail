# Changelog

Not yet released.

## Unreleased

- Detect GitHub Actions workflow files by their .yml or .yaml extension instead of treating any workflows directory as sufficient.
- Report a missing root package.json as a high-severity, evidence-backed finding.
- Added deterministic checks for key project documentation, Node package scripts, and GitHub Actions workflow presence.
- Added an initial CLI and unit tests.
