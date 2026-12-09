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

GitHub Actions runs the offline package tests on pull requests and pushes to `main`. Release Please manages independent package versions and changelogs. When a package release is created, its package is published publicly to npm.

Run all offline package tests and validate npm tarballs locally with `mise run tests`; GitHub Actions uses the same task. The read-only Azure integration check is available locally with `mise run test-azdo` and is not part of CI.

Repository setup required before publishing:

- Create the GitHub repository under `klab365` and push the `main` branch.
- Add an npm access token as the GitHub Actions secret `NPM_TOKEN`.
- Choose a distributable license for the package; it currently declares `UNLICENSED`.

## Ollama Cloud model

The project-scoped Pi model configuration is in `.pi/agent/models.json` and uses `gemma4:31b-cloud` through `https://ollama.com/v1`. For local use, set `OLLAMA_API_KEY` in your ignored `.env` file (see `.env.example`). CI tests do not call the model.

Start Pi with this agent directory so it loads the project model configuration:

```bash
mise exec -- pi --agent-dir .pi/agent
```

Pi also uses this directory for other agent data; `.pi/agent/.gitignore` keeps everything except `models.json` out of Git.
