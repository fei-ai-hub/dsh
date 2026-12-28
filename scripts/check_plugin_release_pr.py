#!/usr/bin/env python3
"""Validate a special plugin release pull request event.

A plugin release PR must target the repository's default branch from a branch
named release/<plugin>/vX.Y.Z, carry the "release" label, and use the title
"chore(release): <plugin> vX.Y.Z". The version is returned so workflows can
verify the plugin package.json/README declarations and gate tag creation on the
exact merged commit.
"""

import argparse
import json
import os
import re
import sys
from pathlib import Path

PLUGIN_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
RELEASE_LABEL = "release"
COMMIT_SHA_RE = re.compile(r"^[0-9a-f]{40}$")


def validate_release_pr(event, plugin, base_branch="main", require_merged=False):
    if not isinstance(plugin, str) or not PLUGIN_NAME_RE.fullmatch(plugin):
        raise ValueError(f"invalid plugin name: {plugin!r}")
    if not isinstance(event, dict):
        raise ValueError("event payload must be a JSON object")
    repository = event.get("repository")
    if not isinstance(repository, dict) or not isinstance(repository.get("full_name"), str):
        raise ValueError("event payload is missing repository.full_name")
    repo_name = repository["full_name"]
    pr = event.get("pull_request")
    if not isinstance(pr, dict):
        raise ValueError("event payload is missing pull_request")

    base = pr.get("base")
    head = pr.get("head")
    if not isinstance(base, dict) or not isinstance(head, dict):
        raise ValueError("pull_request is missing base/head information")
    if base.get("ref") != base_branch:
        raise ValueError(f"release PR base branch must be {base_branch}")
    base_repo = base.get("repo")
    if not isinstance(base_repo, dict) or base_repo.get("full_name") != repo_name:
        raise ValueError("release PR base repository does not match event repository")
    head_repo = head.get("repo")
    if not isinstance(head_repo, dict) or head_repo.get("full_name") != repo_name:
        raise ValueError("release PR head repository must be the same repository")

    labels = pr.get("labels")
    if not isinstance(labels, list) or not all(isinstance(label, dict) for label in labels):
        raise ValueError("pull_request labels must be a list of objects")
    label_names = {label.get("name") for label in labels}
    if RELEASE_LABEL not in label_names:
        raise ValueError(f"release PR must have the {RELEASE_LABEL} label")

    branch = head.get("ref")
    branch_re = re.compile(
        rf"^release/{re.escape(plugin)}/v(\d+\.\d+\.\d+)$"
    )
    match = branch_re.fullmatch(branch) if isinstance(branch, str) else None
    if not match:
        raise ValueError(
            f"release PR branch must be named release/{plugin}/vX.Y.Z "
            "(stable semver only)"
        )
    version = "v" + match.group(1)
    expected_title = f"chore(release): {plugin} {version}"
    title = pr.get("title")
    if title != expected_title:
        raise ValueError(f"release PR title must be {expected_title!r}")

    merge_sha = pr.get("merge_commit_sha")
    if merge_sha is not None:
        if not isinstance(merge_sha, str) or not COMMIT_SHA_RE.fullmatch(merge_sha):
            raise ValueError("pull_request.merge_commit_sha must be a full git commit SHA or null")
    if require_merged:
        if pr.get("merged") is not True:
            raise ValueError("release PR is not merged")
    elif pr.get("merged") is True:
        raise ValueError("release PR metadata check must run before the PR is merged")
    return version, merge_sha


def event_from_commit_pulls(repository, pulls, plugin, base_branch="main"):
    if not isinstance(repository, str) or "/" not in repository:
        raise ValueError("repository must be owner/name")
    if not isinstance(pulls, list):
        raise ValueError("commit pull request payload must be a list")
    candidates = []
    for pr in pulls:
        if not isinstance(pr, dict):
            continue
        base = pr.get("base")
        head = pr.get("head")
        if not isinstance(base, dict) or not isinstance(head, dict):
            continue
        base_repo = base.get("repo")
        head_repo = head.get("repo")
        if base.get("ref") != base_branch:
            continue
        if not isinstance(base_repo, dict) or base_repo.get("full_name") != repository:
            continue
        if not isinstance(head_repo, dict) or head_repo.get("full_name") != repository:
            continue
        if not isinstance(pr.get("merged_at"), str) or not pr["merged_at"]:
            continue
        candidates.append(pr)
    if len(candidates) != 1:
        raise ValueError(
            f"expected exactly one merged pull request for commit in {repository}, "
            f"found {len(candidates)}"
        )
    merged = dict(candidates[0])
    merged["merged"] = True
    return {"repository": {"full_name": repository}, "pull_request": merged}


def main():
    parser = argparse.ArgumentParser(description="Validate plugin release PR metadata")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--event", help="path to GitHub event JSON")
    source.add_argument(
        "--commit-pulls",
        help="path to JSON from GET /repos/{owner}/{repo}/commits/{sha}/pulls",
    )
    parser.add_argument("--plugin", required=True, help="plugin directory name under plugins/")
    parser.add_argument(
        "--repository",
        default=os.environ.get("GITHUB_REPOSITORY", ""),
        help="owner/repo used with --commit-pulls (defaults to GITHUB_REPOSITORY)",
    )
    parser.add_argument("--base-branch", default="main", help="protected base branch")
    parser.add_argument(
        "--require-merged",
        action="store_true",
        help="require pull_request.merged == true",
    )
    parser.add_argument(
        "--output-version",
        default="",
        help="optional path to write the validated release version",
    )
    args = parser.parse_args()

    try:
        if args.event:
            payload = json.loads(Path(args.event).read_text(encoding="utf-8"))
        else:
            pulls = json.loads(Path(args.commit_pulls).read_text(encoding="utf-8"))
            payload = event_from_commit_pulls(
                args.repository, pulls, args.plugin, base_branch=args.base_branch
            )
        version, _ = validate_release_pr(
            payload,
            args.plugin,
            base_branch=args.base_branch,
            require_merged=args.require_merged,
        )
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"release PR check failed: {exc}", file=sys.stderr)
        return 1

    if args.output_version:
        try:
            Path(args.output_version).write_text(version + "\n", encoding="utf-8")
        except OSError as exc:
            print(f"release PR check failed: write version: {exc}", file=sys.stderr)
            return 1
    print(f"release PR check passed: plugin={args.plugin} version={version}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
