# Pi GitHub skill

A Pi skill for inspecting and managing GitHub issues, pull requests, reviews, and Actions runs using the GitHub CLI (`gh`). It can make changes when requested and asks for confirmation before destructive or broad actions. The skill instructs the model to run `gh`; it is not an enforced permission boundary. Use a GitHub account or token with only the permissions needed.

## Install

From the repository root:

```bash
pi install ./packages/pi-skill-github
```

After publication: `pi install npm:@klab365/pi-skill-github`.

## Requirements and privacy

Install [GitHub CLI](https://cli.github.com/) and authenticate with `gh auth login` when required. GitHub Enterprise hosts can be specified explicitly. Commands access GitHub over the network using the credentials configured for `gh`, may retrieve private repository content including logs, and can change GitHub data when requested. `gh` manages its own authentication configuration; the skill does not download artifacts without permission.

See `skills/github/SKILL.md` for usage and safety guidance.

## Tests

Run `npm test --prefix packages/pi-skill-github` for offline package checks. From the repository root, `mise run tests` also validates npm tarballs and Pi resources and runs the shared live Ollama integration; it has additional credentials and service requirements documented in the root README.
