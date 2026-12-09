import json
import os
import subprocess
import sys
import unittest
from pathlib import Path


PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = PACKAGE_ROOT / "skills" / "azure-devops" / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from azdo_api import AzureDevOpsClient, get_configuration  # noqa: E402


class AzureDevOpsIntegrationTests(unittest.TestCase):
    def test_pr_cli_reads_an_active_pr(self):
        token, organization, project = get_configuration()
        client = AzureDevOpsClient(token, organization, project)
        repositories = client.get_json("git/repositories").get("value", [])

        active_pr_id = None
        for repository in repositories:
            repository_id = repository.get("id")
            if not repository_id:
                continue
            pull_requests = client.get_json(
                f"git/repositories/{repository_id}/pullrequests",
                {"searchCriteria.status": "active", "$top": 1},
            ).get("value", [])
            if pull_requests:
                active_pr_id = str(pull_requests[0]["pullRequestId"])
                break

        self.assertIsNotNone(
            active_pr_id,
            f"No active pull request found in {organization}/{project}; the live test needs one.",
        )

        env = os.environ.copy()
        env["AZDO_ORG"] = organization
        env["AZDO_PROJECT"] = project
        result = subprocess.run(
            [sys.executable, str(SCRIPTS_DIR / "azdo-prs.py"), "show", active_pr_id],
            cwd=PACKAGE_ROOT,
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        self.assertEqual(
            result.returncode,
            0,
            msg=f"azdo-prs.py failed (exit {result.returncode}): {result.stderr.strip()}",
        )
        payload = json.loads(result.stdout)
        self.assertEqual(str(payload.get("pullRequestId")), active_pr_id)
        self.assertEqual(payload.get("repository", {}).get("project", {}).get("name"), project)


if __name__ == "__main__":
    unittest.main()
