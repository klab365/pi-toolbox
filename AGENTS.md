# Repository guidance

## Purpose

This repository contains independently installable Pi packages. Keep each package self-contained so it can be versioned and released independently.

## Structure

- Place distributable packages under `packages/`.
- Use Pi's conventional resource directories inside packages: `skills/`, `extensions/`, `prompts/`, and `themes/`.
- Keep package-specific instructions and usage documentation with that package.
- Reserve `.agents/skills/` for skills used to work on this repository itself; distributable skills belong in a package under `packages/`.
- Put reusable starter material in `templates/`.

## Changes and validation

- Prefer small, focused changes and avoid unrelated refactoring.
- Preserve least-privilege behavior. Extensions execute with the user's permissions; clearly document network access, file writes, and required credentials.
- Never commit credentials, tokens, generated artifacts, or local dependency directories.
- Run the narrowest relevant validation for changed packages before reporting completion.
- In PR descriptions, summarize validation commands and outcomes concisely; never paste raw command output or logs. Distinguish local checks from CI results, and update the PR description when CI finishes.
- Do not publish or deploy packages unless explicitly requested.
