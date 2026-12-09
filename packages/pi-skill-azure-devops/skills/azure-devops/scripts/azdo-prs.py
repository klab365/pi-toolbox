#!/usr/bin/env python3
"""Read Azure DevOps pull request details and diffs through the REST API."""

from __future__ import annotations

import difflib
import json
import re
import sys
import urllib.parse
from typing import Any, Optional

from azdo_api import AzdoApiError, AzureDevOpsClient, get_configuration, print_json

API_VERSION = "7.1"
MAX_DIFF_FILES = 200
MAX_DIFF_CONTENT_BYTES = 10 * 1024 * 1024

USAGE = """Usage:
  azdo-prs.py show <pull-request-id>
  azdo-prs.py review-context <pull-request-id>
  azdo-prs.py changes <pull-request-id>
  azdo-prs.py diff <pull-request-id>

All commands use Azure DevOps GET APIs only.
Required environment: AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT).
Optional environment: AZDO_ORG and AZDO_PROJECT; inferred from git origin when unset.
"""


def validate_id(value: str, label: str) -> None:
    if not re.fullmatch(r"[1-9][0-9]*", value):
        raise AzdoApiError(f"{label} must be a positive numeric ID.")


def quote(value: str) -> str:
    return urllib.parse.quote(value, safe="")


def get_pr(client: AzureDevOpsClient, pr_id: str) -> dict[str, Any]:
    return client.get_json(f"git/pullRequests/{quote(pr_id)}", {"api-version": API_VERSION})


def repository_path(pr: dict[str, Any], pr_id: str) -> str:
    repository = pr.get("repository")
    repository_id = repository.get("id") if isinstance(repository, dict) else None
    if not repository_id:
        raise AzdoApiError(f"PR {pr_id} response did not include a repository ID.")
    return f"git/repositories/{quote(str(repository_id))}/pullRequests/{quote(pr_id)}"


def review_context(client: AzureDevOpsClient, pr_id: str) -> dict[str, Any]:
    pr = get_pr(client, pr_id)
    base = repository_path(pr, pr_id)
    return {
        "pullRequest": pr,
        "workItems": client.get_json(f"{base}/workitems", {"api-version": API_VERSION}),
        "statuses": client.get_json(f"{base}/statuses", {"api-version": API_VERSION}),
    }


def get_changes(client: AzureDevOpsClient, pr_id: str) -> dict[str, Any]:
    pr = get_pr(client, pr_id)
    base = repository_path(pr, pr_id)
    iterations = client.get_json(f"{base}/iterations", {"api-version": API_VERSION})
    values = iterations.get("value") or []
    if not values:
        raise AzdoApiError(f"PR {pr_id} has no iterations available.")
    iteration = values[-1]
    iteration_id = iteration.get("id")
    if not iteration_id:
        raise AzdoApiError("Azure DevOps returned an iteration without an ID.")
    changes = client.get_json(
        f"{base}/iterations/{quote(str(iteration_id))}/changes",
        {"$top": 2000, "api-version": API_VERSION},
    )
    return {"iteration": iteration, "changes": changes}


def file_content(client: AzureDevOpsClient, repository_id: str,
                 path: str, commit_id: str) -> Optional[str]:
    item = client.get_optional_json(
        f"git/repositories/{quote(repository_id)}/items",
        {
            "path": path,
            "versionDescriptor.version": commit_id,
            "versionDescriptor.versionType": "commit",
            "includeContent": "true",
            "api-version": API_VERSION,
        },
    )
    if item is None:
        return None
    content = item.get("content")
    if not isinstance(content, str):
        return None
    metadata = item.get("contentMetadata") or {}
    if isinstance(metadata, dict) and str(metadata.get("encoding", "")).lower() == "base64":
        import base64
        try:
            raw = base64.b64decode(content, validate=True)
            if b"\x00" in raw:
                return None
            return raw.decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            return None
    if "\x00" in content:
        return None
    return content


def print_diff(client: AzureDevOpsClient, pr_id: str) -> None:
    pr = get_pr(client, pr_id)
    repository = pr.get("repository") or {}
    repository_id = str(repository.get("id") or "")
    if not repository_id:
        raise AzdoApiError("PR response did not include a repository ID.")
    source_commit = (pr.get("lastMergeSourceCommit") or {}).get("commitId")
    target_commit = (pr.get("lastMergeTargetCommit") or {}).get("commitId")
    if not source_commit or not target_commit:
        raise AzdoApiError("PR does not expose source and target commit IDs for diff retrieval.")

    changes = client.get_json(
        f"git/repositories/{quote(repository_id)}/diffs/commits",
        {
            "baseVersion": target_commit,
            "baseVersionType": "commit",
            "targetVersion": source_commit,
            "targetVersionType": "commit",
            "$top": MAX_DIFF_FILES + 1,
            "api-version": API_VERSION,
        },
    )
    entries = changes.get("changes") or []
    if changes.get("allChangesIncluded") is False or len(entries) > MAX_DIFF_FILES:
        raise AzdoApiError(
            f"PR exceeds the safe diff limit of {MAX_DIFF_FILES} changed paths. "
            "Use the Azure DevOps UI or narrow the review scope."
        )

    output_bytes = 0
    rendered = False
    for entry in entries:
        item = entry.get("item") or {}
        if item.get("isFolder"):
            continue
        new_path = item.get("path") or entry.get("sourceServerItem")
        old_path = entry.get("originalPath") or new_path
        if not new_path:
            continue
        kind = str(entry.get("changeType", "")).lower()
        if "delete" in kind:
            new_text = None
        else:
            new_text = file_content(client, repository_id, str(new_path), source_commit)
        if "add" in kind:
            old_text = None
        else:
            old_text = file_content(client, repository_id, str(old_path), target_commit)
        if old_text is None and new_text is None:
            print(f"[content unavailable or binary] {new_path}")
            continue

        old_text = old_text or ""
        new_text = new_text or ""
        output_bytes += len(old_text.encode("utf-8")) + len(new_text.encode("utf-8"))
        if output_bytes > MAX_DIFF_CONTENT_BYTES:
            raise AzdoApiError(
                f"PR diff content exceeds the {MAX_DIFF_CONTENT_BYTES}-byte safety limit."
            )
        old_label = "/dev/null" if "add" in kind else f"a/{old_path}"
        new_label = "/dev/null" if "delete" in kind else f"b/{new_path}"
        lines = difflib.unified_diff(
            old_text.splitlines(keepends=True),
            new_text.splitlines(keepends=True),
            fromfile=old_label,
            tofile=new_label,
            n=3,
        )
        chunk = list(lines)
        if chunk:
            rendered = True
            sys.stdout.writelines(chunk)
            if not chunk[-1].endswith("\n"):
                print()
    if not rendered:
        print("No text diffs available (the PR may have no changes or only binary/unavailable files).")


def run(args: list[str]) -> int:
    if not args or args[0] in ("-h", "--help", "help"):
        print(USAGE, end="")
        return 0
    if len(args) != 2 or args[0] not in {"show", "review-context", "changes", "diff"}:
        print(USAGE, file=sys.stderr, end="")
        return 2
    command, pr_id = args
    validate_id(pr_id, "Pull request ID")
    token, organization, project = get_configuration()
    client = AzureDevOpsClient(token, organization, project)

    if command == "show":
        print_json(get_pr(client, pr_id))
    elif command == "review-context":
        print_json(review_context(client, pr_id))
    elif command == "changes":
        print_json(get_changes(client, pr_id))
    else:
        print_diff(client, pr_id)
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
