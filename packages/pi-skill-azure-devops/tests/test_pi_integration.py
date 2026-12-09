import os
import shutil
import subprocess
import unittest
from pathlib import Path


PACKAGE_ROOT = Path(__file__).resolve().parents[1]
REPOSITORY_ROOT = PACKAGE_ROOT.parents[1]


class PiIntegrationTests(unittest.TestCase):
    def test_pi_loads_azure_devops_skill_with_configured_model(self):
        if not os.environ.get("OLLAMA_API_KEY"):
            self.fail("OLLAMA_API_KEY is required; load it from .env or GitHub Actions secrets")
        pi = shutil.which("pi")
        if not pi:
            self.fail("Pi CLI is required; install tools from mise.toml")

        result = subprocess.run(
            [
                pi,
                "--agent-dir",
                str(REPOSITORY_ROOT / ".pi" / "agent"),
                "--skill",
                str(PACKAGE_ROOT / "skills" / "azure-devops"),
                "--model",
                "ollama/gemma4:31b-cloud",
                "--no-session",
                "--no-tools",
                "--no-extensions",
                "--no-mcp",
                "--print",
                "/skill:azure-devops What is the primary PAT environment variable? Reply with only its exact name.",
            ],
            cwd=REPOSITORY_ROOT,
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        self.assertEqual(
            result.returncode,
            0,
            msg=f"Pi invocation failed (exit {result.returncode}): {result.stderr.strip()}",
        )
        self.assertIn("AZURE_DEVOPS_EXT_PAT", result.stdout)


if __name__ == "__main__":
    unittest.main()
