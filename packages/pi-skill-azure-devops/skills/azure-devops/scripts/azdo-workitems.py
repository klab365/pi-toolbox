#!/usr/bin/env python3
"""Read Azure DevOps work items and download their attachments."""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Optional

API_VERSION = "7.1"
COMMENTS_API_VERSION = "7.1-preview.4"
DEFAULT_MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
MAX_COMMENT_PAGES = 1000
REQUEST_TIMEOUT_SECONDS = 60

USAGE = """Usage:
  azdo-workitems.py work-item <work-item-id>
  azdo-workitems.py attachments <work-item-id>
  azdo-workitems.py download <work-item-id> <attachment-name> <output-path>
  azdo-workitems.py download-all <work-item-id> [output-directory]

Environment variables:
  AZURE_DEVOPS_EXT_PAT Required PAT with Work Items: Read scope
  AZDO_PAT            Legacy fallback for the PAT
  AZDO_ORG            Optional; inferred from the origin remote if unset
  AZDO_PROJECT        Optional; inferred from the origin remote if unset

Optional environment variable:
  AZDO_MAX_ATTACHMENT_BYTES  Maximum download size per file (default: 52428800)
"""

ATTACHMENT_URL_RE = re.compile(
    r'https://dev\.azure\.com/[^\s\)\]\"<>]+/_apis/wit/attachments/[^\s\)\]\"<>]+'
)


class AzdoError(Exception):
    """A safe, user-facing Azure DevOps error."""


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Do not forward the PAT if an attachment redirects to another host."""

    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> Optional[urllib.request.Request]:
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is None:
            return None
        old_host = urllib.parse.urlsplit(req.full_url).hostname
        target = urllib.parse.urlsplit(newurl)
        if target.scheme.lower() != "https":
            return None
        if old_host != target.hostname:
            redirected.remove_header("Authorization")
        return redirected


def encoded(value: str) -> str:
    return urllib.parse.quote(value, safe="~._-")


def parse_git_remote(remote: str) -> Optional[tuple[str, str]]:
    if "://" in remote:
        parsed = urllib.parse.urlsplit(remote)
        host = (parsed.hostname or "").lower()
        path = parsed.path
    else:
        match = re.match(r"^(?:[^@/]+@)?([^:/]+):(.+)$", remote)
        if not match:
            return None
        host, path = match.group(1).lower(), match.group(2)

    parts = [urllib.parse.unquote(part) for part in path.split("/") if part]
    if host == "dev.azure.com" and len(parts) >= 2:
        return parts[0], parts[1]
    if host == "ssh.dev.azure.com" and len(parts) >= 3 and parts[0] == "v3":
        return parts[1], parts[2]
    suffix = ".visualstudio.com"
    if host.endswith(suffix) and parts:
        return host[: -len(suffix)], parts[0]
    return None


def derive_org_project_from_git_remote() -> Optional[tuple[str, str]]:
    try:
        result = subprocess.run(
            ["git", "remote", "get-url", "origin"],
            check=True,
            capture_output=True,
            text=True,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return parse_git_remote(result.stdout.strip())


def get_configuration() -> tuple[str, str, str]:
    token = os.environ.get("AZURE_DEVOPS_EXT_PAT") or os.environ.get("AZDO_PAT")
    if not token:
        raise AzdoError("AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT) must be set.")

    organization = os.environ.get("AZDO_ORG", "")
    project = os.environ.get("AZDO_PROJECT", "")
    if not organization or not project:
        inferred = derive_org_project_from_git_remote()
        if inferred is None:
            raise AzdoError(
                "Set AZDO_ORG and AZDO_PROJECT, or run from a repository with an "
                "Azure DevOps origin remote."
            )
        organization = organization or inferred[0]
        project = project or inferred[1]
    return token, organization, project


def get_attachment_limit() -> int:
    value = os.environ.get("AZDO_MAX_ATTACHMENT_BYTES", str(DEFAULT_MAX_ATTACHMENT_BYTES))
    if not re.fullmatch(r"[1-9][0-9]*", value):
        raise AzdoError("AZDO_MAX_ATTACHMENT_BYTES must be a positive integer.")
    return int(value)


class AzureDevOpsClient:
    def __init__(self, token: str, organization: str, project: str) -> None:
        self.token = token
        self.organization = organization
        self.project = project
        self.organization_path = encoded(organization)
        self.project_path = encoded(project)
        self.opener = urllib.request.build_opener(SafeRedirectHandler())
        basic_auth = base64.b64encode(f":{token}".encode("utf-8")).decode("ascii")
        self.authorization = f"Basic {basic_auth}"

    def work_item_url(self, work_item_id: str) -> str:
        query = urllib.parse.urlencode(
            {"$expand": "Relations", "api-version": API_VERSION}
        )
        return (
            f"https://dev.azure.com/{self.organization_path}/{self.project_path}"
            f"/_apis/wit/workitems/{work_item_id}?{query}"
        )

    def comments_url(self, work_item_id: str, continuation_token: str = "") -> str:
        params = {"api-version": COMMENTS_API_VERSION}
        if continuation_token:
            params["continuationToken"] = continuation_token
        query = urllib.parse.urlencode(params)
        return (
            f"https://dev.azure.com/{self.organization_path}/{self.project_path}"
            f"/_apis/wit/workItems/{work_item_id}/comments?{query}"
        )

    def open(self, url: str, accept: str) -> Any:
        request = urllib.request.Request(url, headers={"Accept": accept})
        request.add_header("Authorization", self.authorization)
        try:
            return self.opener.open(request, timeout=REQUEST_TIMEOUT_SECONDS)
        except urllib.error.HTTPError as error:
            raise AzdoError(f"Azure DevOps request failed with HTTP {error.code}.") from None
        except urllib.error.URLError as error:
            raise AzdoError(f"Azure DevOps request failed: {error.reason}.") from None
        except OSError as error:
            raise AzdoError(f"Azure DevOps request failed: {error}.") from None

    def get_json(self, url: str) -> dict[str, Any]:
        with self.open(url, "application/json") as response:
            try:
                payload = json.loads(response.read().decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise AzdoError("Azure DevOps returned invalid JSON.") from None
        if not isinstance(payload, dict):
            raise AzdoError("Azure DevOps returned an unexpected JSON response.")
        return payload

    def get_work_item(self, work_item_id: str) -> dict[str, Any]:
        return self.get_json(self.work_item_url(work_item_id))

    def list_attachments(self, work_item_id: str) -> list[dict[str, str]]:
        work_item = self.get_work_item(work_item_id)
        attachments = []
        for relation in work_item.get("relations", []):
            if not isinstance(relation, dict) or relation.get("rel") != "AttachedFile":
                continue
            attributes = relation.get("attributes") or {}
            if not isinstance(attributes, dict):
                attributes = {}
            attachments.append(
                {
                    "name": attributes.get("name") or "attachment",
                    "url": relation.get("url", ""),
                    "comment": attributes.get("comment") or "",
                }
            )
        return attachments

    def all_attachment_urls(self, work_item_id: str) -> list[str]:
        documents = [self.get_work_item(work_item_id)]
        continuation_token = ""
        seen_tokens: set[str] = set()

        for _ in range(MAX_COMMENT_PAGES):
            page = self.get_json(self.comments_url(work_item_id, continuation_token))
            documents.append(page)
            next_token = page.get("continuationToken") or ""
            if not next_token:
                break
            if not isinstance(next_token, str) or next_token == continuation_token:
                raise AzdoError("Comments API returned a repeated continuation token.")
            if next_token in seen_tokens:
                raise AzdoError("Comments API returned a repeated continuation token.")
            seen_tokens.add(next_token)
            continuation_token = next_token
        else:
            raise AzdoError(
                f"Stopped after {MAX_COMMENT_PAGES} comment pages to avoid an endless pagination loop."
            )

        candidates: set[str] = set()
        for document in documents:
            for value in strings_in(document):
                candidates.update(ATTACHMENT_URL_RE.findall(value))

        return sorted(url for url in candidates if self.is_organization_url(url))

    def is_organization_url(self, url: str) -> bool:
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or parsed.hostname != "dev.azure.com":
            return False
        path_parts = parsed.path.split("/")
        return len(path_parts) > 1 and path_parts[1] == self.organization_path

    def download(self, attachment_url: str, output_path: Path, limit: int) -> None:
        if not self.is_organization_url(attachment_url):
            raise AzdoError(
                "Attachment URL is outside the configured Azure DevOps organization."
            )

        partial_path = output_path.with_name(f"{output_path.name}.part.{os.getpid()}")
        try:
            with self.open(attachment_url, "application/octet-stream") as response:
                content_length = response.headers.get("Content-Length")
                if content_length:
                    try:
                        declared_length = int(content_length)
                    except ValueError:
                        raise AzdoError(
                            "Attachment response has an invalid Content-Length."
                        ) from None
                    if declared_length > limit:
                        raise AzdoError(f"Attachment exceeds the {limit}-byte download limit.")
                total = 0
                with partial_path.open("wb") as destination:
                    while True:
                        chunk = response.read(min(1024 * 1024, limit + 1 - total))
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > limit:
                            raise AzdoError(f"Attachment exceeds the {limit}-byte download limit.")
                        destination.write(chunk)
            partial_path.replace(output_path)
        except (AzdoError, OSError):
            if partial_path.exists():
                partial_path.unlink()
            raise


def strings_in(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [item for child in value for item in strings_in(child)]
    if isinstance(value, dict):
        return [item for child in value.values() for item in strings_in(child)]
    return []


def validate_work_item_id(value: str) -> None:
    if not re.fullmatch(r"[0-9]+", value):
        raise AzdoError("Work item ID must be numeric.")


def safe_attachment_filename(attachment_url: str) -> str:
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(attachment_url).query)
    filename = query.get("fileName", ["attachment"])[0]
    filename = re.sub(r"[^a-zA-Z0-9._-]", "_", filename) or "attachment"
    return filename


def print_json(value: Any) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def download_all(
    client: AzureDevOpsClient,
    work_item_id: str,
    output_directory: Path,
    limit: int,
) -> None:
    output_directory.mkdir(parents=True, exist_ok=True)
    urls = client.all_attachment_urls(work_item_id)
    for index, attachment_url in enumerate(urls, start=1):
        filename = safe_attachment_filename(attachment_url)
        output_path = output_directory / f"{index:03d}-{filename}"
        client.download(attachment_url, output_path, limit)

    if not urls:
        print("No Azure DevOps attachments or embedded images found.", file=sys.stderr)


def run(args: list[str]) -> int:
    command = args[0] if args else ""
    if command in ("-h", "--help", "help"):
        print(USAGE, end="")
        return 0

    valid_counts = {
        "work-item": (2,),
        "attachments": (2,),
        "download": (4,),
        "download-all": (2, 3),
    }
    if command not in valid_counts or len(args) not in valid_counts[command]:
        print(USAGE, file=sys.stderr, end="")
        return 1

    work_item_id = args[1]
    validate_work_item_id(work_item_id)
    token, organization, project = get_configuration()
    client = AzureDevOpsClient(token, organization, project)

    if command == "work-item":
        print_json(client.get_work_item(work_item_id))
    elif command == "attachments":
        print_json(client.list_attachments(work_item_id))
    elif command == "download":
        limit = get_attachment_limit()
        attachments = client.list_attachments(work_item_id)
        attachment_name = args[2]
        attachment = next(
            (item for item in attachments if item["name"] == attachment_name), None
        )
        if attachment is None:
            raise AzdoError(f"Attachment not found: {attachment_name}")
        client.download(attachment["url"], Path(args[3]), limit)
    else:
        limit = get_attachment_limit()
        if len(args) == 3:
            output_directory = Path(args[2])
        else:
            output_directory = Path(
                tempfile.mkdtemp(prefix=f"azdo-workitem-{work_item_id}-")
            )
        download_all(client, work_item_id, output_directory, limit)
        print(f"Attachments downloaded to: {output_directory}")
    return 0


def main() -> int:
    try:
        return run(sys.argv[1:])
    except AzdoError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    except OSError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
