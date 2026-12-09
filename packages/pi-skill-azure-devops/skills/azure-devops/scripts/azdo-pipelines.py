#!/usr/bin/env python3
"""Read Azure Pipelines run metadata, timelines, and task logs through REST APIs."""

from __future__ import annotations

import re
import sys
from typing import Any
from urllib.parse import quote

from azdo_api import AzdoApiError, AzureDevOpsClient, get_configuration, print_json

API_VERSION = "7.1"
MAX_LOG_BYTES = 5 * 1024 * 1024

USAGE = """Usage:
  azdo-pipelines.py run <build-id>
  azdo-pipelines.py timeline <build-id>
  azdo-pipelines.py logs <build-id> [--all]

By default, logs prints only failed task logs. --all prints every task log.
All commands use Azure DevOps GET APIs only.
Required environment: AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT).
Optional environment: AZDO_ORG and AZDO_PROJECT; inferred from git origin when unset.
"""


def validate_id(value: str) -> None:
    if not re.fullmatch(r"[1-9][0-9]*", value):
        raise AzdoApiError("Build ID must be a positive numeric ID.")


def get_run(client: AzureDevOpsClient, build_id: str) -> dict[str, Any]:
    return client.get_json(f"build/builds/{quote(build_id, safe='')}", {"api-version": API_VERSION})


def get_timeline(client: AzureDevOpsClient, build_id: str) -> dict[str, Any]:
    return client.get_json(
        f"build/builds/{quote(build_id, safe='')}/timeline",
        {"api-version": API_VERSION},
    )


def print_logs(client: AzureDevOpsClient, build_id: str, include_all: bool) -> None:
    timeline = get_timeline(client, build_id)
    records = timeline.get("records") or []
    selected = []
    for record in records:
        if not isinstance(record, dict):
            continue
        log = record.get("log") or {}
        log_id = log.get("id")
        if not log_id:
            continue
        result = str(record.get("result") or "").lower()
        if include_all or result == "failed":
            selected.append((record, log_id))

    if not selected:
        print("No matching task logs found in the run timeline.")
        return

    for record, log_id in selected:
        name = str(record.get("name") or f"log {log_id}")
        task_type = str(record.get("type") or "task")
        result = str(record.get("result") or "unknown")
        print(f"\n===== {name} [{task_type}; {result}] =====")
        payload = client.get_bytes(
            f"build/builds/{quote(build_id, safe='')}/logs/{quote(str(log_id), safe='')}",
            {"api-version": API_VERSION},
            max_bytes=MAX_LOG_BYTES,
        )
        sys.stdout.write(payload.decode("utf-8", errors="replace"))
        if payload and not payload.endswith(b"\n"):
            print()


def run(args: list[str]) -> int:
    if not args or args[0] in ("-h", "--help", "help"):
        print(USAGE, end="")
        return 0
    command = args[0]
    valid = (command == "logs" and len(args) in (2, 3)) or (
        command in {"run", "timeline"} and len(args) == 2
    )
    if not valid or (len(args) == 3 and args[2] != "--all"):
        print(USAGE, file=sys.stderr, end="")
        return 2

    build_id = args[1]
    validate_id(build_id)
    token, organization, project = get_configuration()
    client = AzureDevOpsClient(token, organization, project)

    if command == "run":
        print_json(get_run(client, build_id))
    elif command == "timeline":
        print_json(get_timeline(client, build_id))
    else:
        print_logs(client, build_id, include_all=(len(args) == 3))
    return 0


def main() -> int:
    try:
        return run(sys.argv[1:])
    except AzdoApiError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"Error: invalid or incomplete Azure DevOps response ({type(error).__name__}).", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
