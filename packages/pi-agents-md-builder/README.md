# Pi AGENTS.md builder

A Pi prompt for creating or improving a concise, project-specific `AGENTS.md` through repository inspection and focused questions. It covers Conventional Commits, tool managers such as mise, validation, and safety boundaries without assuming unconfirmed conventions.

## Install and use

From the repository root:

```bash
npm --prefix packages/pi-agents-md-builder ci
npm --prefix packages/pi-agents-md-builder run build
pi install ./packages/pi-agents-md-builder
```

The builder declares the sibling `pi-questionnaire` as a local development dependency. The esbuild build bundles its code into `dist/index.mjs`; run the build again after changing either package. `npm pack` and `npm publish` build automatically after development dependencies are installed. Published npm tarballs need neither the sibling directory nor a separate runtime dependency. A git or local checkout needs both sibling directories, `npm ci`, and a build before loading the extension.

Run `/reload` in an existing Pi session, then use `/create-agents` or `/create-agents path/to/project`. The prompt shows a draft or proposed changes and asks for approval before writing. It does not overwrite an existing `AGENTS.md` without approval.

The bundled extension registers `questionnaire` for one question at a time, with optional suggested answers and free text. In TUI and RPC it uses Pi dialogs; without a UI the prompt falls back to chat. Cancellation is not approval or an answer. Dialog answers are tool results and can be stored in Pi session history. The extension itself makes no network requests or file writes and needs no credentials.

The prompt instructs the model to inspect local project files and, after approval, write the agreed file. It does not require credentials or network access; these instructions are not an enforced permission boundary. Review the proposed changes before approving them.
