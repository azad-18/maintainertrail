# Changelog

Not yet released.

## Unreleased

- Replaced the placeholder README with installation, usage, supported-check, and limitation documentation; added the Apache License 2.0 text to match package metadata.
- Scope missing package.json findings to repositories with explicit Node.js markers, avoiding false positives for other ecosystems.
- Detect GitHub Actions workflow files by their .yml or .yaml extension instead of treating any workflows directory as sufficient.
- Report missing package.json metadata as a high-severity finding when Node.js project markers are present.
- Added deterministic checks for key project documentation, Node package scripts, and GitHub Actions workflow presence.
- Added an initial CLI and unit tests.
