# Contributing

## Tests

Run all package tests—including the read-only Azure DevOps integration test, Pi/Ollama skill test, and tarball validation—before opening a pull request:

```bash
mise run tests
```

Tests require `AZDO_PAT` with **Code: Read**, `AZDO_ORG`, `AZDO_PROJECT`, `OLLAMA_API_KEY`, an active PR in the configured project, and access to the configured Ollama model. They can make live read-only Azure requests and Ollama Cloud requests; do not expose credentials to untrusted pull requests.

## Commits and releases

Use Conventional Commit messages so Release Please can determine version bumps:

- `fix: ...` for a patch release
- `feat: ...` for a minor release
- `feat!: ...` or a `BREAKING CHANGE:` footer for a major release

Release Please opens a release PR with package version and changelog updates. Merging it creates the package release, then GitHub Actions publishes that package to npm.
