# Pi Azure DevOps skill

A Pi skill for read-only inspection of Azure DevOps work items, pull requests, and pipeline runs/logs. Uses the `azure-devops-node-api` SDK and makes only Azure DevOps read requests. Work-item attachment downloads write files locally.

## Install locally

From the `pi-toolbox` repository root:

```bash
pi install ./packages/pi-skill-azure-devops
```

After public npm publication:

```bash
pi install npm:@klab365/pi-skill-azure-devops
```

## Requirements

- Node.js 20+
- `AZURE_DEVOPS_EXT_PAT` (or legacy `AZDO_PAT`) with the minimum read scopes for the requested resource
- Optionally `AZDO_ORG` and `AZDO_PROJECT`; otherwise the scripts try to infer them from the current repository's Azure DevOps `origin` remote

See `skills/azure-devops/SKILL.md` for detailed usage and safety guidance.

## Tests

Run all package tests and validate npm tarballs from the repository root:

```bash
mise run tests
```

This includes a live read-only Azure DevOps test. Set `AZDO_PAT`, `AZDO_ORG`, `AZDO_PROJECT`, and `OLLAMA_API_KEY` in `.env`. The Azure PAT needs **Code: Read**, and the project must have an active PR. Tests fail if credentials, access, or required test data are missing. As part of `mise run tests`, the repository also runs shared Pi resource checks and one Ollama Cloud model request for each package that contains skills.

Package-local tests can be run with `npm test --prefix packages/pi-skill-azure-devops`. The shared Pi resource and Ollama model integrations run from the repository root with `mise run tests`. No third-party test dependencies are required for the package-local tests.
