import base64
import contextlib
import importlib.util
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = PACKAGE_ROOT / "skills" / "azure-devops" / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import azdo_api  # noqa: E402


def load_script(module_name, filename):
    spec = importlib.util.spec_from_file_location(module_name, SCRIPTS_DIR / filename)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


workitems = load_script("azdo_workitems", "azdo-workitems.py")
pipelines = load_script("azdo_pipelines", "azdo-pipelines.py")
prs = load_script("azdo_prs", "azdo-prs.py")


class FakeResponse(io.BytesIO):
    def __init__(self, payload=b"", headers=None):
        super().__init__(payload)
        self.headers = headers or {}

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        self.close()


class AzureDevOpsApiTests(unittest.TestCase):
    def test_parse_supported_git_remotes(self):
        self.assertEqual(
            azdo_api.parse_git_remote("https://dev.azure.com/acme/platform/_git/app"),
            ("acme", "platform"),
        )
        self.assertEqual(
            azdo_api.parse_git_remote("git@ssh.dev.azure.com:v3/acme/platform/app"),
            ("acme", "platform"),
        )
        self.assertIsNone(azdo_api.parse_git_remote("https://github.com/acme/app.git"))

    def test_configuration_uses_explicit_environment_without_git(self):
        env = {
            "AZURE_DEVOPS_EXT_PAT": "test-token",
            "AZDO_ORG": "acme",
            "AZDO_PROJECT": "platform",
        }
        with patch.dict(os.environ, env, clear=True), patch.object(
            azdo_api, "infer_org_project", side_effect=AssertionError("unexpected git lookup")
        ):
            self.assertEqual(azdo_api.get_configuration(), ("test-token", "acme", "platform"))

    def test_configuration_requires_token(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(azdo_api.AzdoApiError, "AZURE_DEVOPS_EXT_PAT"):
                azdo_api.get_configuration()

    def test_url_encodes_scope_and_rejects_traversal(self):
        client = azdo_api.AzureDevOpsClient("token", "org name", "project/name")
        url = client.url("build/builds", {"$top": 2})
        self.assertIn("org%20name/project%2Fname", url)
        self.assertIn("api-version=7.1", url)
        with self.assertRaises(azdo_api.AzdoApiError):
            client.url("../outside")

    def test_json_errors_are_sanitized(self):
        client = azdo_api.AzureDevOpsClient("token", "org", "project")
        with patch.object(client, "get_bytes", return_value=b"not json"):
            with self.assertRaisesRegex(azdo_api.AzdoApiError, "invalid JSON"):
                client.get_json("build/builds/1")


class WorkItemTests(unittest.TestCase):
    def test_validates_ids_and_sanitizes_attachment_filename(self):
        workitems.validate_work_item_id("123")
        with self.assertRaisesRegex(workitems.AzdoError, "numeric"):
            workitems.validate_work_item_id("../123")
        self.assertEqual(
            workitems.safe_attachment_filename(
                "https://dev.azure.com/acme/_apis/wit/attachments/x?fileName=../../report%20one.txt"
            ),
            ".._.._report_one.txt",
        )

    def test_attachment_download_is_limited_and_cleans_partial_file(self):
        client = workitems.AzureDevOpsClient("token", "acme", "project")
        response = FakeResponse(b"12345", {"Content-Length": "5"})
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "attachment.bin"
            with patch.object(client, "open", return_value=response):
                with self.assertRaisesRegex(workitems.AzdoError, "download limit"):
                    client.download(
                        "https://dev.azure.com/acme/project/_apis/wit/attachments/1",
                        destination,
                        limit=4,
                    )
            self.assertFalse(destination.exists())
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_attachment_download_rejects_other_organization(self):
        client = workitems.AzureDevOpsClient("token", "acme", "project")
        with patch.object(client, "open", side_effect=AssertionError("request must not be made")):
            with self.assertRaisesRegex(workitems.AzdoError, "outside the configured"):
                client.download(
                    "https://dev.azure.com/other/project/_apis/wit/attachments/1",
                    Path("unused.bin"),
                    limit=100,
                )

    def test_attachment_download_writes_valid_payload(self):
        client = workitems.AzureDevOpsClient("token", "acme", "project")
        response = FakeResponse(b"image-data", {"Content-Length": "10"})
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "attachment.bin"
            with patch.object(client, "open", return_value=response):
                client.download(
                    "https://dev.azure.com/acme/project/_apis/wit/attachments/1",
                    destination,
                    limit=10,
                )
            self.assertEqual(destination.read_bytes(), b"image-data")


class PullRequestTests(unittest.TestCase):
    def test_pr_id_must_be_positive_numeric(self):
        prs.validate_id("23", "Pull request ID")
        for invalid in ("0", "-1", "abc"):
            with self.subTest(value=invalid), self.assertRaises(azdo_api.AzdoApiError):
                prs.validate_id(invalid, "Pull request ID")

    def test_file_content_decodes_base64_and_skips_binary(self):
        class Client:
            item = {}

            def get_optional_json(self, *_args, **_kwargs):
                return self.item

        client = Client()
        encoded = base64.b64encode(b"hello\n").decode("ascii")
        client.item = {
            "content": encoded,
            "contentMetadata": {"encoding": "base64"},
        }
        self.assertEqual(prs.file_content(client, "repo", "/file", "commit"), "hello\n")
        client.item = {
            "content": base64.b64encode(b"\x00binary").decode("ascii"),
            "contentMetadata": {"encoding": "base64"},
        }
        self.assertIsNone(prs.file_content(client, "repo", "/file", "commit"))


class PipelineTests(unittest.TestCase):
    def test_default_logs_fetch_only_failed_tasks(self):
        class Client:
            def __init__(self):
                self.fetched_logs = []

            def get_json(self, *_args, **_kwargs):
                return {
                    "records": [
                        {"name": "failed", "result": "failed", "log": {"id": 10}},
                        {"name": "passed", "result": "succeeded", "log": {"id": 11}},
                        {"name": "no log", "result": "failed"},
                    ]
                }

            def get_bytes(self, path, *_args, **_kwargs):
                self.fetched_logs.append(path)
                return b"failure detail\n"

        client = Client()
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            pipelines.print_logs(client, "77", include_all=False)
        self.assertEqual(len(client.fetched_logs), 1)
        self.assertIn("/logs/10", client.fetched_logs[0])
        self.assertNotIn("passed", output.getvalue())
        self.assertIn("failure detail", output.getvalue())


if __name__ == "__main__":
    unittest.main()
