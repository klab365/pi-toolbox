# Pi AGENTS.md builder

A Pi prompt for creating or improving a concise, project-specific `AGENTS.md` through repository inspection and focused questions. It covers Conventional Commits, tool managers such as mise, validation, and safety boundaries without assuming unconfirmed conventions.

## Install and use

From the repository root:

```bash
pi install ./packages/pi-agents-md-builder
```

Run `/reload` in an existing Pi session, then use `/create-agents` or `/create-agents path/to/project`. The prompt shows a draft or proposed changes and asks for approval before writing. It does not overwrite an existing `AGENTS.md` without approval.

The prompt instructs the model to inspect local project files and, after approval, write the agreed file. It does not require credentials or network access; these instructions are not an enforced permission boundary. Review the proposed changes before approving them.
