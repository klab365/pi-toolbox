# Pi Azure DevOps skill

A Pi skill for read-only inspection of Azure DevOps work items, pull requests, and pipeline runs/logs. Includes small Python 3 scripts and makes only Azure DevOps `GET` requests. Work-item attachment downloads write files locally.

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

- Python 3
- `AZURE_DEVOPS_EXT_PAT` (or legacy `AZDO_PAT`) with the minimum read scopes for the requested resource
- Optionally `AZDO_ORG` and `AZDO_PROJECT`; otherwise the scripts try to infer them from the current repository's Azure DevOps `origin` remote

See `skills/azure-devops/SKILL.md` for detailed usage and safety guidance.

## Tests

Run all package tests and validate npm tarballs from the repository root:

```bash
mise run tests
```

This includes the live read-only Azure DevOps test, which discovers an active PR and invokes the package's `azdo-prs.py show` command. Set `AZDO_PAT`, `AZDO_ORG`, and `AZDO_PROJECT` in `.env`; the PAT needs **Code: Read**, and the project must have an active PR. The test fails if credentials, access, or test data are missing. No LLM is used.

The same test suite can be run for this package with `npm test --prefix packages/pi-skill-azure-devops`. No third-party test dependencies are required.
