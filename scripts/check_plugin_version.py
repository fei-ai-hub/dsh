#!/usr/bin/env python3
"""Verify plugin version and npm publishing declarations.

Each plugin has a single version source in plugins/<plugin>/package.json.
The plugin README displays the current version, and package-lock.json must
match the package name/version. The plugin is published to npm under the
organization scope as @fei-ai-hub/dsh-<plugin>.
"""

import argparse
import json
import re
import sys
from pathlib import Path

STABLE_VERSION_RE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
PLUGIN_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
NPM_SCOPE = "@fei-ai-hub"
NPM_PACKAGE_PREFIX = "dsh-"
REPOSITORY_URL = "git+https://github.com/fei-ai-hub/dsh.git"
HOMEPAGE_BASE = "https://github.com/fei-ai-hub/dsh/tree/main/plugins"
BUGS_URL = "https://github.com/fei-ai-hub/dsh/issues"
REQUIRED_KEYWORDS = ("dsh-plugin", "deepseek-harness")


def expected_package_name(plugin):
    return f"{NPM_SCOPE}/{NPM_PACKAGE_PREFIX}{plugin}"


def plugin_paths(root, plugin):
    if not isinstance(plugin, str) or not PLUGIN_NAME_RE.fullmatch(plugin):
        raise ValueError(f"invalid plugin name: {plugin!r}")
    root = Path(root)
    plugin_dir = root / "plugins" / plugin
    package_path = plugin_dir / "package.json"
    readme_path = plugin_dir / "README.md"
    lock_path = plugin_dir / "package-lock.json"
    if not plugin_dir.is_dir():
        raise ValueError(f"plugin directory not found: plugins/{plugin}")
    if not package_path.is_file():
        raise ValueError(f"plugin package.json not found: plugins/{plugin}/package.json")
    if not readme_path.is_file():
        raise ValueError(f"plugin README.md not found: plugins/{plugin}/README.md")
    if not lock_path.is_file():
        raise ValueError(f"plugin package-lock.json not found: plugins/{plugin}/package-lock.json")
    return package_path, readme_path, lock_path


def check_package_metadata(package, plugin):
    errors = []
    expected_name = expected_package_name(plugin)
    if not isinstance(package, dict):
        return [f"plugins/{plugin}/package.json: expected a JSON object"]
    if package.get("name") != expected_name:
        errors.append(
            f"plugins/{plugin}/package.json: name is {package.get('name')!r}, "
            f"expected {expected_name!r}"
        )
    if package.get("private") is True:
        errors.append(f"plugins/{plugin}/package.json: private must not be true")
    publish_config = package.get("publishConfig")
    if not isinstance(publish_config, dict) or publish_config.get("access") != "public":
        errors.append(
            f"plugins/{plugin}/package.json: publishConfig.access must be 'public'"
        )
    if package.get("license") != "MIT":
        errors.append(f"plugins/{plugin}/package.json: license must be 'MIT'")

    keywords = package.get("keywords")
    if not isinstance(keywords, list) or not all(isinstance(item, str) for item in keywords):
        errors.append(f"plugins/{plugin}/package.json: keywords must be a list of strings")
    else:
        for keyword in REQUIRED_KEYWORDS:
            if keyword not in keywords:
                errors.append(
                    f"plugins/{plugin}/package.json: keywords must include {keyword!r}"
                )

    repository = package.get("repository")
    if not isinstance(repository, dict):
        errors.append(f"plugins/{plugin}/package.json: repository must be an object")
    else:
        if repository.get("type") != "git":
            errors.append(f"plugins/{plugin}/package.json: repository.type must be 'git'")
        if repository.get("url") != REPOSITORY_URL:
            errors.append(
                f"plugins/{plugin}/package.json: repository.url must be {REPOSITORY_URL!r}"
            )
        if repository.get("directory") != f"plugins/{plugin}":
            errors.append(
                f"plugins/{plugin}/package.json: repository.directory must be 'plugins/{plugin}'"
            )
    if package.get("homepage") != f"{HOMEPAGE_BASE}/{plugin}#readme":
        errors.append(
            f"plugins/{plugin}/package.json: homepage must be "
            f"'{HOMEPAGE_BASE}/{plugin}#readme'"
        )
    bugs = package.get("bugs")
    if not isinstance(bugs, dict) or bugs.get("url") != BUGS_URL:
        errors.append(
            f"plugins/{plugin}/package.json: bugs.url must be {BUGS_URL!r}"
        )
    if package.get("main") != "index.js":
        errors.append(f"plugins/{plugin}/package.json: main must be 'index.js'")
    return errors


def check_plugin_version(root, plugin, version):
    errors = []
    if not isinstance(version, str) or not STABLE_VERSION_RE.fullmatch(version):
        errors.append(f"version must match stable semver vMAJOR.MINOR.PATCH: {version!r}")
        return errors

    try:
        package_path, readme_path, lock_path = plugin_paths(root, plugin)
    except ValueError as exc:
        return [str(exc)]

    expected_version = version[1:]
    expected_name = expected_package_name(plugin)

    try:
        package = json.loads(package_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"plugins/{plugin}/package.json: read failed: {exc}"]
    metadata_errors = check_package_metadata(package, plugin)
    errors.extend(metadata_errors)
    if isinstance(package, dict) and package.get("version") != expected_version:
        errors.append(
            f"plugins/{plugin}/package.json: version is {package.get('version')!r}, "
            f"expected {expected_version!r}"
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

    try:
        lock = json.loads(lock_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        errors.append(f"plugins/{plugin}/package-lock.json: read failed: {exc}")
    else:
        if not isinstance(lock, dict):
            errors.append(f"plugins/{plugin}/package-lock.json: expected a JSON object")
        else:
            if lock.get("name") != expected_name:
                errors.append(
                    f"plugins/{plugin}/package-lock.json: name is {lock.get('name')!r}, "
                    f"expected {expected_name!r}"
                )
            if lock.get("version") != expected_version:
                errors.append(
                    f"plugins/{plugin}/package-lock.json: version is {lock.get('version')!r}, "
                    f"expected {expected_version!r}"
                )
            packages = lock.get("packages")
            root_package = packages.get("") if isinstance(packages, dict) else None
            if not isinstance(root_package, dict):
                errors.append(
                    f"plugins/{plugin}/package-lock.json: missing packages[''] entry"
                )
            else:
                if root_package.get("name") != expected_name:
                    errors.append(
                        f"plugins/{plugin}/package-lock.json: packages[''].name is "
                        f"{root_package.get('name')!r}, expected {expected_name!r}"
                    )
                if root_package.get("version") != expected_version:
                    errors.append(
                        f"plugins/{plugin}/package-lock.json: packages[''].version is "
                        f"{root_package.get('version')!r}, expected {expected_version!r}"
                    )
    return errors


def main():
    parser = argparse.ArgumentParser(description="Check plugin release version declarations")
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument("--version", required=True, help="stable release version, e.g. v0.1.0")
    parser.add_argument(
        "--root",
        default=str(Path(__file__).resolve().parents[1]),
        help="repository root (defaults to this script's repository)",
    )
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
        "(npm metadata, package.json, README.md, package-lock.json)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
