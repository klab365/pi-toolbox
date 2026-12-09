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

Run offline tests for every package and validate their npm tarballs from the repository root:

```bash
mise run tests
```

For this package only, run `npm test --prefix packages/pi-skill-azure-devops`. No third-party test dependencies are required.

### Live Azure DevOps integration test

This test discovers an active PR in the configured project and invokes the package's `azdo-prs.py show` command against Azure DevOps. It is read-only and requires a PAT with **Code: Read** plus an active PR in the project. It does not call an LLM.

```bash
mise run test-azdo
```

Set `AZDO_ORG` and `AZDO_PROJECT` in `.env` first if they are not already configured.

The test fails if authentication, project access, or an active PR is unavailable. The regular `npm test` suite remains offline.
