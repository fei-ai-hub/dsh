#!/usr/bin/env python3
"""Unit tests for plugin version, npm package, and release metadata scripts."""

import json
import tempfile
import unittest
from pathlib import Path

from bump_plugin_version import bump_plugin_version
from check_npm_pack import validate_pack
from check_plugin_release_pr import event_from_commit_pulls, validate_release_pr
from check_plugin_version import check_plugin_version, expected_package_name
from generate_plugin_release_notes import categorize, parse_plugin_tag, version_key


def make_plugin(root, name="demo-plugin", version="0.1.0"):
    plugin_dir = Path(root) / "plugins" / name
    plugin_dir.mkdir(parents=True)
    package_name = expected_package_name(name)
    package = {
        "name": package_name,
        "version": version,
        "type": "module",
        "description": "Test plugin",
        "license": "MIT",
        "keywords": ["dsh-plugin", "deepseek-harness"],
        "homepage": f"https://github.com/fei-ai-hub/dsh/tree/main/plugins/{name}#readme",
        "bugs": {"url": "https://github.com/fei-ai-hub/dsh/issues"},
        "repository": {
            "type": "git",
            "url": "git+https://github.com/fei-ai-hub/dsh.git",
            "directory": f"plugins/{name}",
        },
        "publishConfig": {"access": "public"},
        "main": "index.js",
    }
    lock = {
        "name": package_name,
        "version": version,
        "lockfileVersion": 3,
        "requires": True,
        "packages": {
            "": {
                "name": package_name,
                "version": version,
            }
        },
    }
    (plugin_dir / "package.json").write_text(
        json.dumps(package, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (plugin_dir / "package-lock.json").write_text(
        json.dumps(lock, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (plugin_dir / "README.md").write_text(
        f"# {name}\n\n当前版本：`v{version}`。\n",
        encoding="utf-8",
    )
    return plugin_dir


def make_release_event(
    *,
    plugin="demo-plugin",
    version="v0.2.0",
    title=None,
    branch=None,
    labels=("release",),
    merged=False,
    repository="fei-ai-hub/dsh",
):
    return {
        "repository": {"full_name": repository},
        "pull_request": {
            "base": {
                "ref": "main",
                "repo": {"full_name": repository},
            },
            "head": {
                "ref": branch if branch is not None else f"release/{plugin}/{version}",
                "repo": {"full_name": repository},
            },
            "labels": [{"name": label} for label in labels],
            "title": title if title is not None else f"chore(release): {plugin} {version}",
            "merge_commit_sha": "a" * 40,
            "merged": merged,
            "merged_at": "2026-12-28T00:00:00Z" if merged else None,
        },
    }


class PluginVersionTests(unittest.TestCase):
    def test_check_passes_and_reports_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            make_plugin(tmp)
            self.assertEqual(check_plugin_version(tmp, "demo-plugin", "v0.1.0"), [])
            errors = check_plugin_version(tmp, "demo-plugin", "v0.2.0")
            self.assertTrue(any("package.json" in error for error in errors))
            self.assertTrue(any("README.md" in error for error in errors))
            self.assertTrue(any("package-lock.json" in error for error in errors))

    def test_check_rejects_invalid_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            make_plugin(tmp)
            self.assertTrue(check_plugin_version(tmp, "Bad_Name", "v0.1.0"))
            self.assertTrue(check_plugin_version(tmp, "missing", "v0.1.0"))
            self.assertTrue(check_plugin_version(tmp, "demo-plugin", "0.1.0"))

    def test_check_rejects_npm_metadata_issues(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = make_plugin(tmp)
            package_path = plugin_dir / "package.json"
            original = json.loads(package_path.read_text(encoding="utf-8"))
            cases = [
                ("name", "@local/demo-plugin"),
                ("private", True),
                ("publishConfig", {"access": "restricted"}),
                ("license", ""),
                ("keywords", ["dsh-plugin"]),
                ("homepage", "https://example.com"),
                ("bugs", {"url": "https://example.com"}),
                ("main", "lib/index.js"),
            ]
            for field, value in cases:
                with self.subTest(field=field):
                    package = dict(original)
                    package[field] = value
                    package_path.write_text(
                        json.dumps(package, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )
                    errors = check_plugin_version(tmp, "demo-plugin", "v0.1.0")
                    self.assertTrue(any(field in error for error in errors))
            package = dict(original)
            package["repository"] = {
                "type": "git",
                "url": "https://github.com/other/repo.git",
                "directory": "plugins/other",
            }
            package_path.write_text(
                json.dumps(package, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            self.assertTrue(check_plugin_version(tmp, "demo-plugin", "v0.1.0"))

    def test_check_rejects_lockfile_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = make_plugin(tmp)
            lock_path = plugin_dir / "package-lock.json"
            lock = json.loads(lock_path.read_text(encoding="utf-8"))
            lock["version"] = "9.9.9"
            lock["packages"][""]["version"] = "9.9.9"
            lock_path.write_text(
                json.dumps(lock, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            errors = check_plugin_version(tmp, "demo-plugin", "v0.1.0")
            self.assertEqual(len(errors), 2)
            self.assertTrue(all("package-lock.json" in error for error in errors))

    def test_bump_updates_three_declarations(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = make_plugin(tmp)
            changed = bump_plugin_version(tmp, "demo-plugin", "v0.2.0")
            self.assertEqual(
                changed,
                [
                    "plugins/demo-plugin/package.json",
                    "plugins/demo-plugin/README.md",
                    "plugins/demo-plugin/package-lock.json",
                ],
            )
            package = json.loads((plugin_dir / "package.json").read_text(encoding="utf-8"))
            self.assertEqual(package["version"], "0.2.0")
            self.assertIn("当前版本：`v0.2.0`。", (plugin_dir / "README.md").read_text(encoding="utf-8"))
            lock = json.loads((plugin_dir / "package-lock.json").read_text(encoding="utf-8"))
            self.assertEqual(lock["version"], "0.2.0")
            self.assertEqual(lock["packages"][""]["version"], "0.2.0")

    def test_bump_rejects_downgrade_and_restores_on_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = make_plugin(tmp)
            with self.assertRaises(ValueError):
                bump_plugin_version(tmp, "demo-plugin", "v0.1.0")
            readme = plugin_dir / "README.md"
            readme.write_text("# demo-plugin\n\nmissing version line\n", encoding="utf-8")
            package_before = (plugin_dir / "package.json").read_text(encoding="utf-8")
            lock_before = (plugin_dir / "package-lock.json").read_text(encoding="utf-8")
            with self.assertRaises(ValueError):
                bump_plugin_version(tmp, "demo-plugin", "v0.2.0")
            self.assertEqual((plugin_dir / "package.json").read_text(encoding="utf-8"), package_before)
            self.assertEqual((plugin_dir / "package-lock.json").read_text(encoding="utf-8"), lock_before)


class NpmPackTests(unittest.TestCase):
    def pack_files(self, plugin="demo-plugin", extra=()):
        files = [
            "package.json",
            "README.md",
            "LICENSE",
            "index.js",
            "client.js",
            "cordis.patch.yml",
            "icon.svg",
            "locale/en.json",
            "locale/zh.json",
            "docs/DETAIL.md",
        ]
        files.extend(extra)
        return [
            {
                "name": expected_package_name(plugin),
                "version": "0.1.0",
                "files": [{"path": path} for path in files],
            }
        ]

    def test_pack_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            make_plugin(tmp)
            self.assertEqual(validate_pack(tmp, "demo-plugin", self.pack_files()), [])

    def test_pack_rejects_missing_and_forbidden_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            make_plugin(tmp)
            pack = self.pack_files()
            pack[0]["files"] = [item for item in pack[0]["files"] if item["path"] != "LICENSE"]
            errors = validate_pack(tmp, "demo-plugin", pack)
            self.assertTrue(any("LICENSE" in error for error in errors))

            pack = self.pack_files(extra=["test/smoke.mjs", "package-lock.json"])
            errors = validate_pack(tmp, "demo-plugin", pack)
            self.assertTrue(any("test/smoke.mjs" in error for error in errors))
            self.assertTrue(any("package-lock.json" in error for error in errors))

    def test_pack_rejects_name_and_version_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            make_plugin(tmp)
            pack = self.pack_files()
            pack[0]["name"] = "@local/demo-plugin"
            pack[0]["version"] = "9.9.9"
            errors = validate_pack(tmp, "demo-plugin", pack)
            self.assertEqual(len(errors), 2)


class ReleasePrTests(unittest.TestCase):
    def test_valid_pr_event(self):
        version, _ = validate_release_pr(make_release_event(), "demo-plugin")
        self.assertEqual(version, "v0.2.0")

    def test_requires_label_branch_and_title(self):
        mismatched_repo = make_release_event()
        mismatched_repo["pull_request"]["head"]["repo"]["full_name"] = "other/repo"
        cases = [
            make_release_event(labels=()),
            make_release_event(branch="release/demo-plugin/v0.2"),
            make_release_event(title="chore(release): v0.2.0"),
            mismatched_repo,
        ]
        for event in cases:
            with self.subTest(event=event):
                with self.assertRaises(ValueError):
                    validate_release_pr(event, "demo-plugin")

    def test_merged_requirement(self):
        with self.assertRaises(ValueError):
            validate_release_pr(make_release_event(), "demo-plugin", require_merged=True)
        with self.assertRaises(ValueError):
            validate_release_pr(make_release_event(merged=True), "demo-plugin")
        version, _ = validate_release_pr(
            make_release_event(merged=True), "demo-plugin", require_merged=True
        )
        self.assertEqual(version, "v0.2.0")

    def test_event_from_commit_pulls(self):
        pr = {
            "base": {"ref": "main", "repo": {"full_name": "fei-ai-hub/dsh"}},
            "head": {
                "ref": "release/demo-plugin/v0.2.0",
                "repo": {"full_name": "fei-ai-hub/dsh"},
            },
            "labels": [{"name": "release"}],
            "title": "chore(release): demo-plugin v0.2.0",
            "merge_commit_sha": "b" * 40,
            "merged_at": "2026-12-28T00:00:00Z",
        }
        event = event_from_commit_pulls("fei-ai-hub/dsh", [pr], "demo-plugin")
        version, _ = validate_release_pr(
            event, "demo-plugin", require_merged=True
        )
        self.assertEqual(version, "v0.2.0")
        with self.assertRaises(ValueError):
            event_from_commit_pulls("fei-ai-hub/dsh", [], "demo-plugin")


class ReleaseNotesHelperTests(unittest.TestCase):
    def test_parse_plugin_tag(self):
        self.assertEqual(parse_plugin_tag("demo-plugin-v1.2.3", "demo-plugin"), "v1.2.3")
        self.assertIsNone(parse_plugin_tag("demo-plugin-v1.2", "demo-plugin"))
        self.assertIsNone(parse_plugin_tag("other-v1.2.3", "demo-plugin"))

    def test_categorize(self):
        self.assertEqual(categorize("feat: add thing"), "新增")
        self.assertEqual(categorize("fix: repair bug"), "修复与安全加固")
        self.assertEqual(categorize("docs: update"), "工程与部署")

    def test_version_sort_key(self):
        self.assertGreater(version_key("v0.10.0"), version_key("v0.9.1"))
        self.assertIsNone(version_key("v1.2"))


if __name__ == "__main__":
    unittest.main()
