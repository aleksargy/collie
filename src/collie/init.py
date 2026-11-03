"""`collie init`: write a starter config, optionally pre-filled from repos on disk."""

from __future__ import annotations

import json
import os
import subprocess
from dataclasses import dataclass
from importlib import resources
from pathlib import Path

from collie.paths import tilde

SKIP_DIRS = {"node_modules", "venv", "vendor", "target", "dist", "build", "Library", "Applications"}

TEMPLATE = resources.files("collie").joinpath("template.toml").read_text(encoding="utf-8")

EXAMPLE_PROJECTS = """\
# [[projects]]
# name = "api"
# path = "~/code/api"
# repo = "git@github.com:you/api.git"   # cloned by `collie up` if the folder is missing
# agents = ["lead", "reviewer"]         # one pane each
# [projects.tabs]                       # extra tabs, each running a command
# dev = "npm run dev"
# git = "lazygit"
"""


@dataclass(frozen=True)
class FoundRepo:
    name: str
    path: Path
    remote: str | None


def find_repos(bases: list[Path], max_depth: int = 3) -> list[FoundRepo]:
    """Git repos under each base folder. Doesn't descend into repos or dependency folders."""
    found: list[Path] = []

    def walk(folder: Path, depth: int) -> None:
        try:
            entries = sorted(os.scandir(folder), key=lambda e: e.name.lower())
        except OSError:
            return
        if any(e.name == ".git" for e in entries):
            found.append(folder)
            return
        if depth >= max_depth:
            return
        for entry in entries:
            if entry.name.startswith(".") or entry.name in SKIP_DIRS:
                continue
            try:
                if entry.is_dir(follow_symlinks=False):
                    walk(Path(entry.path), depth + 1)
            except OSError:
                continue

    for base in bases:
        walk(base.expanduser(), 0)

    repos: list[FoundRepo] = []
    names: set[str] = set()
    for path in found:
        name = path.name
        if name in names:
            name = f"{path.parent.name}-{path.name}"
        n = 2
        while name in names:
            name = f"{path.parent.name}-{path.name}-{n}"
            n += 1
        names.add(name)
        repos.append(FoundRepo(name=name, path=path, remote=_origin(path)))
    return repos


def _origin(path: Path) -> str | None:
    try:
        out = subprocess.run(
            # the URL as written in the repo's config, before any insteadOf rewriting
            ["git", "-C", str(path), "config", "--get", "remote.origin.url"],
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    url = out.stdout.strip()
    return url if out.returncode == 0 and url else None


def _toml_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)  # JSON strings are valid TOML basic strings


def render(repos: list[FoundRepo]) -> str:
    if not repos:
        return TEMPLATE.replace("{projects}", EXAMPLE_PROJECTS)
    blocks = []
    for i, repo in enumerate(repos):
        lines = ["[[projects]]", f"name = {_toml_str(repo.name)}", f"path = {_toml_str(tilde(repo.path))}"]
        if repo.remote:
            lines.append(f"repo = {_toml_str(repo.remote)}")
        if i == 0:
            lines += [
                '# agents = ["lead", "reviewer"]   # one pane each; defaults to [defaults] agents',
                "# [projects.tabs]                 # extra tabs, each running a command",
                '# dev = "npm run dev"',
            ]
        blocks.append("\n".join(lines) + "\n")
    return TEMPLATE.replace("{projects}", "\n".join(blocks))


def write_config(path: Path, text: str, *, force: bool = False) -> None:
    if path.exists() and not force:
        raise FileExistsError(f"{tilde(path)} already exists. Use --force to replace it, or --print to see the new one.")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
