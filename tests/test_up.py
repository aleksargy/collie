from __future__ import annotations

import subprocess
import tomllib
from pathlib import Path

import pytest

from collie import up
from collie.config import parse
from tests.conftest import FakeHerdr

CONFIG = """
[defaults]
agents = ["lead"]

[agents.lead]
kind = "claude"

[agents.scout]
kind = "claude"
args = ["--worktree", "{{name}}"]

[agents.helper]
kind = "codex"

[[projects]]
name = "api"
path = "{api}"
agents = ["lead", "scout", "helper"]
[projects.tabs]
dev = "npm run dev"
git = "lazygit"

[[projects]]
name = "web"
path = "{web}"
layout = "rows"
agents = ["lead", "scout"]

[[projects]]
name = "later"
path = "{web}"
label = "later"
autostart = false
"""


@pytest.fixture
def setup(tmp_path: Path):
    api, web = tmp_path / "api", tmp_path / "web"
    api.mkdir()
    web.mkdir()
    return parse(tomllib.loads(CONFIG.format(api=api, web=web))), api, web


def no_sleep(_: float) -> None:
    pass


def run(cfg, fake: FakeHerdr, names=None, **kwargs):
    lines: list[str] = []
    report = up.bring_up(cfg, fake.client(), names, say=lines.append, sleep=no_sleep, **kwargs)
    return report, lines


def test_split_ratios_give_equal_panes():
    for total in range(2, 7):
        widths, remaining = [], 1.0
        for i in range(1, total):
            ratio = up.split_ratio(i, total)
            widths.append(remaining * ratio)
            remaining *= 1 - ratio
        widths.append(remaining)
        assert all(abs(w - 1 / total) < 1e-9 for w in widths)


def test_brings_projects_up(setup, fake_herdr: FakeHerdr):
    cfg, api, web = setup
    report, lines = run(cfg, fake_herdr)
    assert report.ok, report.failed
    assert report.started == ["api", "web"]  # "later" isn't autostart
    assert report.agents_ready == 5

    calls = fake_herdr.calls()
    assert calls[1] == ["workspace", "create", "--cwd", str(api), "--label", "api", "--no-focus"]
    splits = [c for c in calls if c[:2] == ["pane", "split"]]
    assert splits[0] == ["pane", "split", "w1:p1", "--direction", "right", "--cwd", str(api), "--no-focus", "--ratio", "0.3333"]
    assert splits[1][:3] == ["pane", "split", "w1:p2"] and splits[1][-1] == "0.5000"
    assert splits[2][4] == "down"  # web uses rows

    starts = {c[2]: c for c in calls if c[:2] == ["agent", "start"]}
    assert set(starts) == {"api-lead", "api-scout", "api-helper", "web-lead", "web-scout"}
    assert starts["api-lead"][3:7] == ["--kind", "claude", "--pane", "w1:p1"]
    assert starts["api-scout"][-3:] == ["--", "--worktree", "api-scout"]
    assert starts["api-helper"][4] == "codex"
    assert "--" not in starts["api-lead"]

    tabs = [c for c in calls if c[:2] == ["tab", "create"]]
    assert [t[t.index("--label") + 1] for t in tabs] == ["dev", "git"]
    runs = [c for c in calls if c[:2] == ["pane", "run"]]
    assert runs == [["pane", "run", "w1:p4", "npm run dev"], ["pane", "run", "w1:p5", "lazygit"]]
    last_start = max(i for i, c in enumerate(calls) if c[:2] == ["agent", "start"])
    assert all(i > last_start for i, c in enumerate(calls) if c[:2] == ["pane", "run"])  # shells had time to boot


def test_running_up_twice_is_safe(setup, fake_herdr: FakeHerdr):
    cfg, *_ = setup
    run(cfg, fake_herdr)
    before = len(fake_herdr.calls())
    report, lines = run(cfg, fake_herdr)
    assert report.skipped == ["api", "web"]
    assert report.started == []
    assert fake_herdr.commands()[before:] == ["api snapshot"]
    assert lines[0] == "• api: already up"


def test_already_up_says_which_agents_are_missing(setup, fake_herdr: FakeHerdr, monkeypatch):
    cfg, *_ = setup
    fake_herdr.fail(monkeypatch, {"agent start": {"code": "agent_start_failed", "message": "claude crashed", "times": 1}})
    report, _ = run(cfg, fake_herdr, ["api"])
    assert len(report.failed) == 1 and "claude crashed" in report.failed[0][1]
    monkeypatch.delenv("FAKE_HERDR_FAIL")
    _, lines = run(cfg, fake_herdr, ["api"])
    assert lines[0].startswith("• api: already up (not running: api-")


def test_dry_run_changes_nothing(setup, fake_herdr: FakeHerdr):
    cfg, *_ = setup
    report, lines = run(cfg, fake_herdr, dry_run=True)
    assert fake_herdr.commands() == ["api snapshot"]
    assert report.agents_ready == 5
    assert "  agent api-scout: claude --worktree api-scout" in lines
    assert "  tab dev: npm run dev" in lines


def test_dry_run_works_without_herdr(setup, fake_herdr: FakeHerdr, monkeypatch):
    cfg, *_ = setup
    fake_herdr.down(monkeypatch)
    report, lines = run(cfg, fake_herdr, dry_run=True)
    assert report.started == ["api", "web"]
    assert "can't tell what's already up" in lines[0]


def test_herdr_down(setup, fake_herdr: FakeHerdr, monkeypatch):
    cfg, *_ = setup
    fake_herdr.down(monkeypatch)
    with pytest.raises(up.UpError, match="Is it running"):
        run(cfg, fake_herdr)


def test_retries_while_the_shell_boots(setup, fake_herdr: FakeHerdr, monkeypatch):
    cfg, *_ = setup
    fake_herdr.fail(monkeypatch, {"agent start": {"code": "agent_pane_busy", "times": 2}})
    report, _ = run(cfg, fake_herdr, ["web"])
    assert report.ok
    assert report.agents_ready == 2
    assert fake_herdr.commands().count("agent start") == 4


def test_blocked_at_startup_counts_as_up_and_is_flagged(setup, fake_herdr: FakeHerdr, monkeypatch):
    """herdr 0.9.5 registers the agent, then answers agent_not_ready when its first screen looks blocked."""
    cfg, *_ = setup
    fake_herdr.fail(monkeypatch, {"agent start": {"code": "agent_not_ready", "times": 1}})
    report, lines = run(cfg, fake_herdr, ["web"])
    assert report.ok
    assert report.agents_ready == 2
    assert len(report.waiting) == 1
    assert any("blocked at startup" in line for line in lines)
    assert sum(1 for a in fake_herdr.state()["agents"] if a["name"].startswith("web-")) == 2


def test_pane_that_never_frees_up_is_a_failure(setup, fake_herdr: FakeHerdr, monkeypatch):
    cfg, *_ = setup
    fake_herdr.fail(monkeypatch, {"agent start": {"code": "agent_pane_busy"}})
    monkeypatch.setattr(up, "START_RETRY_SECONDS", 0.5)
    report, _ = run(cfg, fake_herdr, ["web"])
    assert len(report.failed) == 2
    assert all("never became an available shell" in why for _, why in report.failed)


def test_name_clash_is_reported(setup, fake_herdr: FakeHerdr):
    cfg, *_ = setup
    client = fake_herdr.client()
    ws = client.workspace_create(Path("/"), "other")
    client.agent_start("web-lead", "claude", ws.pane_id)
    report, lines = run(cfg, fake_herdr, ["web"])
    assert report.agents_ready == 1
    assert report.failed == [("web", "web-lead: another live agent already has this name")]


def test_unknown_project(setup, fake_herdr: FakeHerdr):
    cfg, *_ = setup
    with pytest.raises(up.UpError, match="no project named 'nope'"):
        run(cfg, fake_herdr, ["nope"])


def test_explicit_names_include_non_autostart(setup, fake_herdr: FakeHerdr):
    cfg, *_ = setup
    report, _ = run(cfg, fake_herdr, ["later"])
    assert report.started == ["later"]


def test_missing_folder_without_repo(tmp_path: Path, fake_herdr: FakeHerdr):
    cfg = parse(tomllib.loads(f'[[projects]]\nname = "gone"\npath = "{tmp_path / "gone"}"\n'))
    report, _ = run(cfg, fake_herdr)
    assert report.failed == [("gone", f"{tmp_path / 'gone'} doesn't exist and the project has no repo to clone")]
    assert "workspace create" not in fake_herdr.commands()


def test_missing_folder_is_cloned(tmp_path: Path, fake_herdr: FakeHerdr):
    origin = tmp_path / "origin"
    subprocess.run(["git", "init", "-q", str(origin)], check=True)
    subprocess.run(["git", "-C", str(origin), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"], check=True)  # fmt: skip
    target = tmp_path / "code" / "proj"
    cfg = parse(tomllib.loads(f'[[projects]]\nname = "proj"\npath = "{target}"\nrepo = "{origin}"\n'))
    report, lines = run(cfg, fake_herdr, clone=lambda repo, path: up.git_clone(repo, path))
    assert report.ok, report.failed
    assert (target / ".git").exists()
    assert f"  cloning {origin}" in lines


def test_project_without_agents_gets_a_plain_workspace(tmp_path: Path, fake_herdr: FakeHerdr):
    cfg = parse(tomllib.loads(f'[[projects]]\nname = "notes"\npath = "{tmp_path}"\nagents = []\n'))
    report, _ = run(cfg, fake_herdr)
    assert report.ok
    assert report.agents_ready == 0
    assert "agent start" not in fake_herdr.commands()


def test_no_projects(fake_herdr: FakeHerdr):
    report, lines = run(parse({}), fake_herdr)
    assert report.started == []
    assert "collie init --scan" in lines[0]


def test_quiet_clone_reports_why(tmp_path: Path):
    with pytest.raises(up.UpError, match="git clone .* failed: .*"):
        up.git_clone(str(tmp_path / "no-such-repo"), tmp_path / "dest", quiet=True)
