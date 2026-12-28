#!/usr/bin/env python3
"""Generate plugin release notes from commits since the plugin's last tag.

Output follows docs/release-notes-template.md with the project's multi-plugin
adaptation: the heading uses the plugin short name, the compare link uses the
plugin-scoped tags, and the final lines point to the npm package and install
command because DSH plugins do not publish container images.
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

from check_plugin_version import expected_package_name

PLUGIN_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
STABLE_VERSION_RE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")


def git(*args):
    result = subprocess.run(
        ["git", *args], check=True, capture_output=True, text=True
    )
    return result.stdout


def version_key(version):
    match = STABLE_VERSION_RE.match(version) if isinstance(version, str) else None
    if not match:
        return None
    return tuple(int(part) for part in match.groups())


def parse_plugin_tag(tag, plugin):
    prefix = f"{plugin}-v"
    if not isinstance(tag, str) or not tag.startswith(prefix):
        return None
    version = "v" + tag[len(prefix):]
    if version_key(version) is None:
        return None
    return version


def categorize(subject):
    match = re.match(r"^([A-Za-z]+)(?:\([^)]*\))?!?:\s*(.*)$", subject)
    kind = match.group(1).lower() if match else ""
    if kind == "feat":
        return "新增"
    if kind in {"fix", "security", "perf"}:
        return "修复与安全加固"
    return "工程与部署"


def main():
    parser = argparse.ArgumentParser(description="Generate plugin release notes")
    parser.add_argument("--repo", default="fei-ai-hub/dsh")
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument("--version", required=True, help="stable version vX.Y.Z")
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--output", default="")
    args = parser.parse_args()

    if not PLUGIN_NAME_RE.fullmatch(args.plugin):
        print(f"invalid plugin name: {args.plugin!r}", file=sys.stderr)
        return 1
    if not STABLE_VERSION_RE.fullmatch(args.version):
        print(
            f"version must match stable semver vX.Y.Z: {args.version!r}",
            file=sys.stderr,
        )
        return 1

    tag = f"{args.plugin}-{args.version}"
    commit = git("rev-parse", args.commit + "^{commit}").strip()
    all_tags = git("tag", "--merged", commit, "--list", f"{args.plugin}-v*").splitlines()
    candidates = []
    for existing in all_tags:
        if existing == tag:
            continue
        version = parse_plugin_tag(existing, args.plugin)
        if version is not None:
            candidates.append((existing, version))
    previous_tag, _ = max(candidates, key=lambda item: version_key(item[1])) if candidates else (None, None)

    if previous_tag:
        revision_range = f"{previous_tag}..{commit}"
        heading = f"### 提交记录（{previous_tag} → {tag}）"
        compare_base = previous_tag
    else:
        roots = git("rev-list", "--max-parents=0", commit).splitlines()
        if not roots:
            print("could not determine the initial commit", file=sys.stderr)
            return 1
        revision_range = commit
        heading = "### 提交记录（首次发布）"
        compare_base = roots[0]

    raw_log = git("log", "--reverse", "--format=%H%x1f%s%x1e", revision_range)
    commits = []
    for record in raw_log.split("\x1e"):
        record = record.strip("\n")
        if not record:
            continue
        full_sha, subject = record.split("\x1f", 1)
        commits.append((full_sha[:7], subject))
    if not commits:
        print(
            f"no commits found in range {revision_range}; nothing to release",
            file=sys.stderr,
        )
        return 1

    sections = {"新增": [], "修复与安全加固": [], "工程与部署": []}
    for short_sha, subject in commits:
        sections[categorize(subject)].append((short_sha, subject))

    lines = [f"## {args.plugin} {args.version}", ""]
    for title in ("新增", "修复与安全加固", "工程与部署"):
        entries = sections[title]
        if not entries:
            continue
        lines.append(f"### {title}")
        lines.append("")
        for _, subject in entries:
            lines.append(f"- {subject}")
        lines.append("")
    lines.append(heading)
    lines.append("")
    for short_sha, subject in commits:
        lines.append(f"- `{short_sha}` {subject}")
    lines.append("")
    lines.append(
        f"**完整对比**：https://github.com/{args.repo}/compare/"
        f"{compare_base}...{tag}"
    )
    lines.append("")
    package_name = expected_package_name(args.plugin)
    lines.append(f"**npm 包**：`{package_name}@{args.version}`")
    lines.append("")
    lines.append(f"**安装**：`dsh plugin --profile web add {package_name}`")
    content = "\n".join(lines) + "\n"

    if args.output:
        Path(args.output).write_text(content, encoding="utf-8")
    else:
        sys.stdout.write(content)
    return 0


if __name__ == "__main__":
    sys.exit(main())
