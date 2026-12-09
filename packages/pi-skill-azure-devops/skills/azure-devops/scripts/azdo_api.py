#!/usr/bin/env python3
"""Small read-only Azure DevOps REST API client shared by skill scripts."""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

API_VERSION = "7.1"
REQUEST_TIMEOUT_SECONDS = 60
MAX_JSON_BYTES = 32 * 1024 * 1024


class AzdoApiError(Exception):
    """Sanitized Azure DevOps API error, safe to show to the user."""

    def __init__(self, message: str, status: Optional[int] = None) -> None:
        super().__init__(message)
        self.status = status


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Reject non-HTTPS redirects and never forward credentials cross-host."""

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> Optional[Any]:
        target = urllib.parse.urlsplit(newurl)
        if target.scheme.lower() != "https":
            return None
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is None:
            return None
        if urllib.parse.urlsplit(req.full_url).hostname != target.hostname:
            redirected.remove_header("Authorization")
        return redirected


def parse_git_remote(remote: str) -> Optional[tuple[str, str]]:
    if "://" in remote:
        parsed = urllib.parse.urlsplit(remote)
        host, path = (parsed.hostname or "").lower(), parsed.path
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
        return host[:-len(suffix)], parts[0]
    return None


def infer_org_project() -> Optional[tuple[str, str]]:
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
        raise AzdoApiError("Set AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT) in the environment.")

    organization = os.environ.get("AZDO_ORG", "")
    project = os.environ.get("AZDO_PROJECT", "")
    if not organization or not project:
        inferred = infer_org_project()
        if inferred is None:
            raise AzdoApiError(
                "Set AZDO_ORG and AZDO_PROJECT, or run from a repository with an Azure DevOps origin remote."
            )
        organization = organization or inferred[0]
        project = project or inferred[1]
    return token, organization, project


class AzureDevOpsClient:
    def __init__(self, token: str, organization: str, project: str) -> None:
        self.organization = organization
        self.project = project
        self.base_url = (
            f"https://dev.azure.com/{urllib.parse.quote(organization, safe='')}/"
            f"{urllib.parse.quote(project, safe='')}/_apis"
        )
        basic_auth = base64.b64encode(f":{token}".encode("utf-8")).decode("ascii")
        self.authorization = f"Basic {basic_auth}"
        self.opener = urllib.request.build_opener(SafeRedirectHandler())

    def url(self, api_path: str, params: Optional[dict[str, Any]] = None) -> str:
        path = api_path.strip("/")
        if not path or any(part in (".", "..") for part in path.split("/")):
            raise AzdoApiError("Invalid Azure DevOps API path.")
        query = dict(params or {})
        query.setdefault("api-version", API_VERSION)
        return f"{self.base_url}/{path}?{urllib.parse.urlencode(query, doseq=True)}"

    def get_bytes(self, api_path: str, params: Optional[dict[str, Any]] = None,
                  max_bytes: int = MAX_JSON_BYTES) -> bytes:
        url = self.url(api_path, params)
        if urllib.parse.urlsplit(url).hostname != "dev.azure.com":
            raise AzdoApiError("Refusing an API request outside dev.azure.com.")
        request = urllib.request.Request(url, headers={"Accept": "application/json, text/plain, */*"})
        request.add_header("Authorization", self.authorization)
        try:
            with self.opener.open(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                payload = response.read(max_bytes + 1)
        except urllib.error.HTTPError as error:
            raise AzdoApiError(f"Azure DevOps API returned HTTP {error.code}.", error.code) from None
        except (urllib.error.URLError, OSError):
            raise AzdoApiError("Could not connect to Azure DevOps API.") from None
        if len(payload) > max_bytes:
            raise AzdoApiError(f"Azure DevOps response exceeds the {max_bytes}-byte limit.")
        return payload

    def get_json(self, api_path: str, params: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        payload = self.get_bytes(api_path, params)
        try:
            value = json.loads(payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise AzdoApiError("Azure DevOps returned invalid JSON.") from None
        if not isinstance(value, dict):
            raise AzdoApiError("Azure DevOps returned an unexpected JSON response.")
        return value

    def get_optional_json(self, api_path: str,
                          params: Optional[dict[str, Any]] = None) -> Optional[dict[str, Any]]:
        try:
            return self.get_json(api_path, params)
        except AzdoApiError as error:
            if error.status == 404:
                return None
            raise


def print_json(value: Any) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))
