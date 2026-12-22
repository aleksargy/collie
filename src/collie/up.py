"""`collie up`: bring the projects in your config up as herdr workspaces.

For each project: clone the repo if the folder is missing, create a workspace,
split one pane per agent (equal widths), add the extra tabs, then start every
agent in parallel. Projects whose workspace already exists are left alone, so
running `collie up` twice is safe.
"""

from __future__ import annotations

import os
import subprocess
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path

from collie.config import Config, Project
from collie.herdr import Herdr, HerdrError
from collie.paths import tilde

Say = Callable[[str], None]
SHELL_GRACE_SECONDS = 1.5  # let fresh tab shells start before typing into them
START_RETRY_SECONDS = 15.0
MAX_PARALLEL_STARTS = 4


class UpError(RuntimeError):
    pass


@dataclass
class Report:
    started: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    failed: list[tuple[str, str]] = field(default_factory=list)
    waiting: list[str] = field(default_factory=list)  # agents that are up but blocked on something at startup
    agents_ready: int = 0

    @property
    def ok(self) -> bool:
        return not self.failed


@dataclass(frozen=True)
class AgentJob:
    project: str
    name: str
    kind: str
    pane_id: str
    args: tuple[str, ...]


def select(cfg: Config, names: list[str] | None) -> list[Project]:
    if not names:
        return [p for p in cfg.projects if p.autostart]
    picked = []
    for name in names:
        project = cfg.project(name)
        if project is None:
            known = ", ".join(p.name for p in cfg.projects) or "none yet"
            raise UpError(f"no project named {name!r} (projects: {known})")
        picked.append(project)
    return picked


def split_ratio(index: int, total: int) -> float:
    """Ratio for the split that creates pane `index`, so `total` panes end up the same size.

    herdr's ratio is the share kept by the pane being split (the first child).
    """
    return 1 / (total - index + 1)


def git_clone(repo: str, path: Path, *, quiet: bool = False) -> None:
    """Clone a repo. quiet=True captures git's output and never prompts (for the dashboard)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    argv = ["git", "clone", "--", repo, str(path)]
    if quiet:
        env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
        result = subprocess.run(argv, capture_output=True, text=True, stdin=subprocess.DEVNULL, env=env)
    else:
        result = subprocess.run(argv, text=True)
    if result.returncode != 0:
        detail = (result.stderr or "").strip().splitlines()[-1:] if quiet else []
        raise UpError(f"git clone {repo} failed" + (f": {detail[0]}" if detail else ""))


def bring_up(
    cfg: Config,
    herdr: Herdr,
    names: list[str] | None = None,
    *,
    dry_run: bool = False,
    say: Say = print,
    clone: Callable[[str, Path], None] = git_clone,
    sleep: Callable[[float], None] = time.sleep,
) -> Report:
    projects = select(cfg, names)
    report = Report()
    if not projects:
        say("No projects to bring up. Add [[projects]] to your config, or run `collie init --scan ~/code`.")
        return report

    workspaces: dict[str, str] = {}
    live_agents: set[str] = set()
    try:
        snap = herdr.snapshot()
        workspaces = {w.get("label", ""): w.get("workspace_id", "") for w in snap.get("workspaces", [])}
        live_agents = {a["name"] for a in snap.get("agents", []) if a.get("name")}
    except HerdrError as e:
        if not dry_run:
            raise UpError(f"can't reach herdr ({e.message}). Is it running? Start it with `herdr`.") from None
        say(f"(herdr isn't reachable, so this dry run can't tell what's already up: {e.message})")

    jobs: list[AgentJob] = []
    tab_commands: list[tuple[str, str, str]] = []  # (project, pane, command)
    for project in projects:
        if project.label in workspaces:
            missing = [n for n in project.agent_names() if n not in live_agents]
            note = f" (not running: {', '.join(missing)})" if missing else ""
            say(f"• {project.name}: already up{note}")
            report.skipped.append(project.name)
            continue
        try:
            new_jobs, new_tabs = _layout(cfg, herdr, project, dry_run=dry_run, say=say, clone=clone)
        except (HerdrError, UpError, OSError) as e:
            say(f"✗ {project.name}: {_why(e)}")
            report.failed.append((project.name, _why(e)))
            continue
        jobs += new_jobs
        tab_commands += new_tabs
        report.started.append(project.name)

    if dry_run:
        report.agents_ready = len(jobs)
        return report

    tabs_created_at = time.monotonic()
    for job, (ok, detail) in _start_all(herdr, jobs, sleep):
        if ok and not detail:
            report.agents_ready += 1
            say(f"  ✓ {job.name} is ready ({job.kind}, pane {job.pane_id})")
        elif ok:
            report.agents_ready += 1
            report.waiting.append(job.name)
            say(f"  ◐ {job.name} is up ({job.kind}, pane {job.pane_id}) but {detail}")
        else:
            say(f"  ✗ {job.name}: {detail}")
            report.failed.append((job.project, f"{job.name}: {detail}"))

    if tab_commands:
        wait = SHELL_GRACE_SECONDS - (time.monotonic() - tabs_created_at)
        if wait > 0:
            sleep(wait)
    for project_name, pane, command in tab_commands:
        try:
            herdr.pane_run(pane, command)
        except HerdrError as e:
            say(f"  ✗ {project_name} tab command {command!r}: {e.message}")
            report.failed.append((project_name, f"tab command {command!r}: {e.message}"))
    return report


def _layout(
    cfg: Config,
    herdr: Herdr,
    project: Project,
    *,
    dry_run: bool,
    say: Say,
    clone: Callable[[str, Path], None],
) -> tuple[list[AgentJob], list[tuple[str, str, str]]]:
    """Create the workspace, agent panes and tabs. Agents start later, in parallel."""
    path = project.path
    say(f"▸ {project.name}  {tilde(path)}")
    if not path.exists():
        if not project.repo:
            raise UpError(f"{tilde(path)} doesn't exist and the project has no repo to clone")
        say(f"  cloning {project.repo}")
        if not dry_run:
            clone(project.repo, path)
    elif not path.is_dir():
        raise UpError(f"{tilde(path)} isn't a folder")

    names = project.agent_names()
    presets = [cfg.presets[p] for p in project.agents]
    if dry_run:
        say(f"  workspace {project.label!r}, {project.layout}")
        for name, preset in zip(names, presets, strict=True):
            args = " ".join(preset.argv(agent=name, project=project))
            say(f"  agent {name}: {preset.kind}{' ' + args if args else ''}")
        for label, command in project.tabs:
            say(f"  tab {label}: {command}")
        return [AgentJob(project.name, n, p.kind, "?", ()) for n, p in zip(names, presets, strict=True)], []

    ws = herdr.workspace_create(path, project.label)
    direction = "right" if project.layout == "columns" else "down"
    jobs: list[AgentJob] = []
    pane = ws.pane_id
    for i, (name, preset) in enumerate(zip(names, presets, strict=True)):
        if i > 0:
            pane = herdr.pane_split(pane, direction, path, ratio=split_ratio(i, len(names)))
        jobs.append(AgentJob(project.name, name, preset.kind, pane, tuple(preset.argv(agent=name, project=project))))
    tabs = []
    for label, command in project.tabs:
        tab = herdr.tab_create(ws.workspace_id, path, label)
        tabs.append((project.name, tab.pane_id, command))
        say(f"  ✓ tab {label}")
    return jobs, tabs


def _start_all(herdr: Herdr, jobs: list[AgentJob], sleep: Callable[[float], None]):
    if not jobs:
        return
    with ThreadPoolExecutor(max_workers=min(MAX_PARALLEL_STARTS, len(jobs))) as pool:
        futures = {pool.submit(_start_one, herdr, job, sleep): job for job in jobs}
        for future in as_completed(futures):
            yield futures[future], future.result()


def _start_one(herdr: Herdr, job: AgentJob, sleep: Callable[[float], None]) -> tuple[bool, str]:
    """Start one agent, retrying while its new shell is still booting.

    Returns (started, detail). A started agent has an empty detail, or a note when herdr
    registered it but says it is blocked, which is what `agent_not_ready` means: the agent
    is live under its name and waiting for someone to look at it.
    """
    deadline = time.monotonic() + START_RETRY_SECONDS
    delay = 0.25
    while True:
        try:
            herdr.agent_start(job.name, job.kind, job.pane_id, list(job.args))
            return True, ""
        except HerdrError as e:
            if e.code == "agent_pane_busy" and time.monotonic() + delay < deadline:
                sleep(delay)
                delay = min(delay * 2, 2.0)
                continue
            if e.code == "agent_pane_busy":
                return False, "its pane never became an available shell"
            if e.code == "agent_name_taken":
                return False, "another live agent already has this name"
            if e.code == "agent_not_ready":
                return True, "herdr says it is blocked at startup. Look at it in herdr."
            return False, e.message


def _why(e: Exception) -> str:
    return e.message if isinstance(e, HerdrError) else str(e)
