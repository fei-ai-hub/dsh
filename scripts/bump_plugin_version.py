#!/usr/bin/env python3
"""Update a plugin's version declarations for a stable release.

The plugin package.json version is the single version source; the plugin
README copies it in a human-readable "当前版本" line and package-lock.json
carries the matching root name/version. All files are updated together,
validated, and restored if validation fails.
"""

import argparse
import json
import re
import sys
from pathlib import Path

from check_plugin_version import (
    PLUGIN_NAME_RE,
    STABLE_VERSION_RE,
    check_plugin_version,
    expected_package_name,
    plugin_paths,
)

CURRENT_README_VERSION_RE = re.compile(r"当前版本：`v(\d+)\.(\d+)\.(\d+)`。")


def replace_exactly_one(content, pattern, replacement, label):
    matches = list(re.finditer(pattern, content))
    if len(matches) != 1:
        raise ValueError(f"{label}: expected exactly one declaration, found {len(matches)}")
    match = matches[0]
    return content[: match.start()] + replacement + content[match.end() :]


def bump_plugin_version(root, plugin, version):
    if not isinstance(plugin, str) or not PLUGIN_NAME_RE.fullmatch(plugin):
        raise ValueError(f"invalid plugin name: {plugin!r}")
    match = STABLE_VERSION_RE.fullmatch(version) if isinstance(version, str) else None
    if not match:
        raise ValueError("version must be a stable semver tag vMAJOR.MINOR.PATCH")
    target_tuple = tuple(int(part) for part in match.groups())

    root = Path(root)
    package_path, readme_path, lock_path = plugin_paths(root, plugin)
    try:
        package_content = package_path.read_text(encoding="utf-8")
        readme_content = readme_path.read_text(encoding="utf-8")
        lock_content = lock_path.read_text(encoding="utf-8")
        package = json.loads(package_content)
        lock = json.loads(lock_content)
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"read plugin files: {exc}") from exc
    if not isinstance(package, dict):
        raise ValueError(f"plugins/{plugin}/package.json: expected a JSON object")
    if not isinstance(lock, dict):
        raise ValueError(f"plugins/{plugin}/package-lock.json: expected a JSON object")

    expected_name = expected_package_name(plugin)
    if package.get("name") != expected_name:
        raise ValueError(
            f"plugins/{plugin}/package.json: name must be {expected_name!r}"
        )
    packages = lock.get("packages")
    root_package = packages.get("") if isinstance(packages, dict) else None
    if lock.get("name") != expected_name or not isinstance(root_package, dict) or root_package.get("name") != expected_name:
        raise ValueError(
            f"plugins/{plugin}/package-lock.json: name must be {expected_name!r}"
        )

    current = package.get("version")
    if not isinstance(current, str) or not re.fullmatch(r"\d+\.\d+\.\d+", current):
        raise ValueError(f"plugins/{plugin}/package.json: invalid current version {current!r}")
    current_tuple = tuple(int(part) for part in current.split("."))
    if target_tuple <= current_tuple:
        raise ValueError(f"target version {version} must be greater than current version v{current}")

    target_version = version[1:]
    package["version"] = target_version
    new_package_content = json.dumps(package, ensure_ascii=False, indent=2) + "\n"
    new_readme_content = replace_exactly_one(
        readme_content,
        CURRENT_README_VERSION_RE,
        f"当前版本：`{version}`。",
        "README current version",
    )
    lock["version"] = target_version
    root_package["version"] = target_version
    new_lock_content = json.dumps(lock, ensure_ascii=False, indent=2) + "\n"
    if (
        new_package_content == package_content
        and new_readme_content == readme_content
        and new_lock_content == lock_content
    ):
        raise ValueError("no version declarations changed")

    written = []
    try:
        for path, content in (
            (package_path, new_package_content),
            (readme_path, new_readme_content),
            (lock_path, new_lock_content),
        ):
            path.write_text(content, encoding="utf-8")
            written.append(path)
        errors = check_plugin_version(root, plugin, version)
        if errors:
            raise ValueError("; ".join(errors))
    except Exception:
        original = {
            package_path: package_content,
            readme_path: readme_content,
            lock_path: lock_content,
        }
        for path in written:
            path.write_text(original[path], encoding="utf-8")
        raise

    changed = [
        f"plugins/{plugin}/package.json",
        f"plugins/{plugin}/README.md",
        f"plugins/{plugin}/package-lock.json",
    ]
    print(f"updated {plugin} v{current} -> {version}")
    for relative_path in changed:
        print(f"  {relative_path}")
    return changed


def main():
    parser = argparse.ArgumentParser(description="Update plugin release version declarations")
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument("--version", required=True, help="target stable version, e.g. v0.2.0")
    parser.add_argument("--root", default=".", help="repository root")
    args = parser.parse_args()
    try:
        bump_plugin_version(args.root, args.plugin, args.version)
    except ValueError as exc:
        print(f"bump plugin version failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
