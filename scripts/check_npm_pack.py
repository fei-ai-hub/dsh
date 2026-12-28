#!/usr/bin/env python3
"""Validate the tarball manifest produced by `npm pack --dry-run --json`.

The plugin packages must contain their runtime files plus README and LICENSE,
and must not contain tests, dependencies, or local configuration files.
"""

import argparse
import json
import sys
from pathlib import Path

from check_plugin_version import expected_package_name

BASE_REQUIRED_FILES = {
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
}
PLUGIN_REQUIRED_FILES = {
    "notify-hub": {"notify-hub-client.js"},
}
FORBIDDEN_PREFIXES = ("test/", "node_modules/", ".git/")
FORBIDDEN_NAMES = {".gitignore", ".env", ".npmrc", "package-lock.json"}


def validate_pack(root, plugin, pack_entries):
    errors = []
    expected_name = expected_package_name(plugin)
    try:
        package = json.loads((Path(root) / "plugins" / plugin / "package.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"plugins/{plugin}/package.json: read failed: {exc}"]

    if not isinstance(pack_entries, list) or len(pack_entries) != 1:
        return ["npm pack --json output must contain exactly one package entry"]
    entry = pack_entries[0]
    if not isinstance(entry, dict):
        return ["npm pack entry must be a JSON object"]
    if entry.get("name") != expected_name:
        errors.append(
            f"npm pack name is {entry.get('name')!r}, expected {expected_name!r}"
        )
    if entry.get("version") != package.get("version"):
        errors.append(
            f"npm pack version is {entry.get('version')!r}, expected {package.get('version')!r}"
        )

    raw_files = entry.get("files")
    if not isinstance(raw_files, list):
        return errors + ["npm pack entry is missing files list"]
    paths = {
        item.get("path")
        for item in raw_files
        if isinstance(item, dict) and isinstance(item.get("path"), str)
    }

    required = set(BASE_REQUIRED_FILES)
    required.update(PLUGIN_REQUIRED_FILES.get(plugin, set()))
    missing = sorted(required - paths)
    if missing:
        errors.append("npm package is missing required files: " + ", ".join(missing))

    forbidden = sorted(
        path
        for path in paths
        if path in FORBIDDEN_NAMES
        or any(path.startswith(prefix) for prefix in FORBIDDEN_PREFIXES)
    )
    if forbidden:
        errors.append("npm package contains forbidden files: " + ", ".join(forbidden))
    return errors


def main():
    parser = argparse.ArgumentParser(description="Check plugin npm pack manifest")
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument("--pack-json", required=True, help="path to npm pack --dry-run --json output")
    parser.add_argument(
        "--root",
        default=str(Path(__file__).resolve().parents[1]),
        help="repository root (defaults to this script's repository)",
    )
    args = parser.parse_args()

    try:
        pack = json.loads(Path(args.pack_json).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"npm pack check failed: read pack json: {exc}", file=sys.stderr)
        return 1
    errors = validate_pack(args.root, args.plugin, pack)
    if errors:
        print(f"npm pack check failed for {args.plugin}:", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(f"npm pack check passed for {args.plugin}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
