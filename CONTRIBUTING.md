# Contributing

## Tests

Run all offline package tests and validate publishable tarballs before opening a pull request:

```bash
mise run tests
```

Live Azure DevOps integration tests are opt-in and require a read-only PAT; do not run them in untrusted pull requests.

## Commits and releases

Use Conventional Commit messages so Release Please can determine version bumps:

- `fix: ...` for a patch release
- `feat: ...` for a minor release
- `feat!: ...` or a `BREAKING CHANGE:` footer for a major release

Release Please opens a release PR with package version and changelog updates. Merging it creates the package release, then GitHub Actions publishes that package to npm.
