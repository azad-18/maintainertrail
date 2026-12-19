# Contributing to RELAY

Thanks for considering a contribution.

## Development setup

- Install Node.js 20 or later.
- Clone the repository.
- Install dependencies with `npm install`.

## Local checks

Run these commands before opening a pull request:

- `npm run typecheck`
- `npm test`
- `npm run build`

## Pull requests

- Keep changes focused and explain the problem they solve.
- Add or update tests for behavior changes.
- Include evidence for new audit findings and explain why each recommendation is useful.
- Do not add network calls or paid-service requirements to the core audit engine without prior discussion.

## Reporting issues

Please include the Node.js version, operating system, command run, expected behavior, actual behavior, and a minimal reproduction where possible.
