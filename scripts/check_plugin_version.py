#!/usr/bin/env python3
"""Verify plugin version declarations match a stable release version.

Each plugin has a single version source in plugins/<plugin>/package.json.
The plugin README also displays the current version line for readers and
release notes. This script fails if either declaration is missing or differs
from the requested stable version tag (vMAJOR.MINOR.PATCH).
"""

import argparse
import json
import re
import sys
from pathlib import Path

STABLE_VERSION_RE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
PLUGIN_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def plugin_paths(root, plugin):
    if not isinstance(plugin, str) or not PLUGIN_NAME_RE.fullmatch(plugin):
        raise ValueError(f"invalid plugin name: {plugin!r}")
    root = Path(root)
    plugin_dir = root / "plugins" / plugin
    package_path = plugin_dir / "package.json"
    readme_path = plugin_dir / "README.md"
    if not plugin_dir.is_dir():
        raise ValueError(f"plugin directory not found: plugins/{plugin}")
    if not package_path.is_file():
        raise ValueError(f"plugin package.json not found: plugins/{plugin}/package.json")
    if not readme_path.is_file():
        raise ValueError(f"plugin README.md not found: plugins/{plugin}/README.md")
    return package_path, readme_path


def check_plugin_version(root, plugin, version):
    errors = []
    if not isinstance(version, str) or not STABLE_VERSION_RE.fullmatch(version):
        errors.append(f"version must match stable semver vMAJOR.MINOR.PATCH: {version!r}")
        return errors

    try:
        package_path, readme_path = plugin_paths(root, plugin)
    except ValueError as exc:
        return [str(exc)]

    try:
        package = json.loads(package_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"plugins/{plugin}/package.json: read failed: {exc}"]
    if not isinstance(package, dict):
        errors.append(f"plugins/{plugin}/package.json: expected a JSON object")
    else:
        expected = version[1:]
        actual = package.get("version")
        if actual != expected:
            errors.append(
                f"plugins/{plugin}/package.json: version is {actual!r}, expected {expected!r}"
            )

    expected_line = f"当前版本：`{version}`。"
    try:
        readme = readme_path.read_text(encoding="utf-8")
    except OSError as exc:
        errors.append(f"plugins/{plugin}/README.md: read failed: {exc}")
    else:
        count = readme.count(expected_line)
        if count != 1:
            errors.append(
                f"plugins/{plugin}/README.md: expected exactly one version declaration "
                f"{expected_line!r}, found {count}"
            )
    return errors


def main():
    parser = argparse.ArgumentParser(description="Check plugin release version declarations")
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument("--version", required=True, help="stable release version, e.g. v0.1.0")
    parser.add_argument("--root", default=".", help="repository root")
    args = parser.parse_args()

    errors = check_plugin_version(args.root, args.plugin, args.version)
    if errors:
        print(
            f"plugin version check failed for {args.plugin} {args.version}:",
            file=sys.stderr,
        )
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(
        f"plugin version check passed for {args.plugin} {args.version} "
        "(package.json, README.md)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
