## Summary

Describe the change and the user-visible or maintainer-visible result.

## Motivation

What problem does this solve? Link related issues where applicable.

## Implementation

- Main files or modules changed:
- Important design decisions:
- Compatibility or migration impact:

## Verification

List the commands actually run and their results. Do not mark checks as passed unless they were executed.

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] Web checks run if `apps/relay-web` changed
- [ ] Relevant regression tests added or updated
- [ ] CI checks pass on the proposed commit

## Documentation and maintenance

- [ ] README, specifications, or usage docs updated where needed
- [ ] CHANGELOG.md updated
- [ ] No unnecessary dependencies or paid-service requirements added
- [ ] No secrets, credentials, or private repository data included

## Security and evidence

- [ ] File paths and untrusted inputs are validated where relevant
- [ ] New findings include reproducible evidence and a clear recommendation
- [ ] Plugin code remains unexecuted unless a separately reviewed execution design is approved
- [ ] Limitations and unverified behavior are stated honestly
