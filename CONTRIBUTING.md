# Contributing

## Tests

Run all package tests—including the read-only Azure DevOps integration test—and validate publishable tarballs before opening a pull request:

```bash
mise run tests
```

The Azure integration test requires `AZDO_PAT` with **Code: Read**, `AZDO_ORG`, `AZDO_PROJECT`, and an active PR in the configured project. Do not expose credentials to untrusted pull requests.

## Commits and releases

Use Conventional Commit messages so Release Please can determine version bumps:

- `fix: ...` for a patch release
- `feat: ...` for a minor release
- `feat!: ...` or a `BREAKING CHANGE:` footer for a major release

Release Please opens a release PR with package version and changelog updates. Merging it creates the package release, then GitHub Actions publishes that package to npm.
