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

GitHub Actions runs `mise run tests` on pull requests and pushes to `main`. This task runs each package's tests—including a read-only Azure DevOps live test and a Pi/Ollama Cloud skill test—and validates its npm tarball. The Azure test needs `AZDO_PAT` with **Code: Read** and an active PR in the configured project. The Pi test requires `OLLAMA_API_KEY` and may incur cloud usage.

Release Please manages independent package versions and changelogs. Each package gets its own `packages/<package>/CHANGELOG.md`; `changelog-path: "CHANGELOG.md"` is relative to that package's path in `.release-please-config.json`. When a package release is created, it is published publicly to npm.

GitHub Actions configuration:

- Secrets: `AZDO_PAT` and `OLLAMA_API_KEY`.
- Organization/project: `AZDO_ORG` and `AZDO_PROJECT` as Actions variables or secrets.
- npm publishing uses Trusted Publishing (OIDC); configure the GitHub Actions publisher on each npm package.

## Ollama Cloud model

The project-scoped Pi model configuration is in `.pi/agent/models.json` and uses `gemma4:31b-cloud` through `https://ollama.com/v1`. For local tests and Pi usage, set `OLLAMA_API_KEY` in your ignored `.env` file (see `.env.example`).

Start Pi with this agent directory so it loads the project model configuration:

```bash
mise exec -- pi --agent-dir .pi/agent
```

Pi also uses this directory for other agent data; `.pi/agent/.gitignore` keeps everything except `models.json` out of Git.
