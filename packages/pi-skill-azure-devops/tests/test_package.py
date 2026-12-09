import json
import unittest
from pathlib import Path


PACKAGE_ROOT = Path(__file__).resolve().parents[1]


class PackageLayoutTests(unittest.TestCase):
    def test_pi_manifest_points_at_skills_directory(self):
        manifest = json.loads((PACKAGE_ROOT / "package.json").read_text())
        self.assertIn("pi-package", manifest["keywords"])
        self.assertEqual(manifest["pi"]["skills"], ["./skills"])

    def test_skill_frontmatter_matches_skill_directory(self):
        skill_dir = PACKAGE_ROOT / "skills" / "azure-devops"
        skill_text = (skill_dir / "SKILL.md").read_text()
        self.assertTrue(skill_text.startswith("---\n"))
        frontmatter = skill_text.split("---\n", 2)[1]
        self.assertIn("name: azure-devops", frontmatter)
        self.assertIn("description:", frontmatter)
        self.assertTrue((skill_dir / "scripts" / "azdo_api.py").is_file())

    def test_all_python_scripts_parse(self):
        scripts = PACKAGE_ROOT / "skills" / "azure-devops" / "scripts"
        for script in scripts.glob("*.py"):
            with self.subTest(script=script.name):
                compile(script.read_text(), str(script), "exec")


if __name__ == "__main__":
    unittest.main()
