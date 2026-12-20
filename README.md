# Pi Toolbox

A collection of independently installable packages for Pi: skills, extensions, prompts, and themes.

## Repository layout

- `packages/` — independently versioned and installable Pi packages
- `templates/` — starter templates for new packages
- `.agents/skills/` — repository-local agent skills (not published as packages)
- `AGENTS.md` — instructions for agents working in this repository

Install a package locally from the repository root with `pi install ./packages/<package-directory>`. After publishing, install Azure DevOps with:

```bash
pi install npm:@klab365/pi-skill-azure-devops
```

## Releases and CI

GitHub Actions runs `mise run tests` on pull requests and pushes to `main`. This task runs each package's tests—including a read-only Azure DevOps live test—validates each npm tarball, and tests Pi resources in every package's conventional `extensions/`, `skills/`, `prompts/`, and `themes/` directories. The Azure test needs `AZDO_PAT` with **Code: Read** and an active PR in the configured project. Pi skill packages also get a live Ollama Cloud model test and require `OLLAMA_API_KEY`.

Release Please manages independent package versions and changelogs. Each package gets its own `packages/<package>/CHANGELOG.md`; `changelog-path: "CHANGELOG.md"` is relative to that package's path in `.release-please-config.json`. When a package release is created, it is published publicly to npm.

GitHub Actions configuration:

- Secrets: `AZDO_PAT` and `OLLAMA_API_KEY`.
- Organization/project: `AZDO_ORG` and `AZDO_PROJECT` as Actions variables or secrets.
- npm publishing uses Trusted Publishing (OIDC); configure the GitHub Actions publisher on each npm package.

## Pi resource smoke tests

`mise run tests` automatically checks that Pi loads resources from every package's conventional `extensions/`, `skills/`, `prompts/`, and `themes/` directories. For packages with skills, it also makes one live Ollama Cloud request using a temporary model configuration. Set `OLLAMA_API_KEY` in `.env` locally and as a GitHub Actions secret in CI. No project-level `.pi` configuration is needed.

## Local Pi development

Run `mise run dev-pi` to start Pi with this repository's package resources in an isolated temporary agent directory. The launcher reuses the local Pi model catalog and `auth.json` when present, and inherits the current environment. Package extensions execute with your user permissions and may access files, network, and credentials available to the process. The temporary agent directory is removed when Pi exits.
