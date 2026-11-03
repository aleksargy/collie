from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

from collie import cli, doctor, events, paths
from tests.conftest import FakeHerdr, write_config


def run(capsys, *argv: str) -> tuple[int, str, str]:
    code = cli.main(list(argv))
    out, err = capsys.readouterr()
    return code, out, err


def git_repo(path: Path, remote: str | None = None) -> Path:
    subprocess.run(["git", "init", "-q", str(path)], check=True)
    if remote:
        subprocess.run(["git", "-C", str(path), "remote", "add", "origin", remote], check=True)
    return path


def test_help_and_version(capsys):
    code, out, _ = run(capsys)
    assert code == 0 and "init" in out and "dash" in out
    with pytest.raises(SystemExit):
        cli.main(["--version"])
    assert "collie 0.1.0" in capsys.readouterr().out


def test_init_writes_starter_config(capsys):
    code, out, _ = run(capsys, "init")
    assert code == 0
    assert paths.config_path().exists()
    assert "Wrote" in out
    code, _, err = run(capsys, "init")
    assert code == 1 and "already exists" in err
    assert run(capsys, "init", "--force")[0] == 0


def test_init_scan_finds_repos(tmp_path: Path, capsys):
    code_dir = tmp_path / "code"
    git_repo(code_dir / "api", "git@github.com:me/api.git")
    git_repo(code_dir / "group" / "web")
    git_repo(code_dir / "group" / "web" / "nested")  # inside a repo: skipped
    git_repo(code_dir / "node_modules" / "dep")  # dependency folder: skipped
    (code_dir / "notes").mkdir()
    code, out, _ = run(capsys, "init", "--scan", str(code_dir), "--print")
    assert code == 0
    assert 'name = "api"' in out and 'repo = "git@github.com:me/api.git"' in out
    assert 'name = "web"' in out
    assert 'name = "nested"' not in out and 'name = "dep"' not in out


def test_check(capsys, isolated: Path):
    run(capsys, "init")
    code, out, _ = run(capsys, "check", "Bash", "git push --force origin main")
    assert code == 2 and "would block this (no-force-push)" in out and "also matched ask-push-to-main" in out
    code, out, _ = run(capsys, "check", "Bash", "git push origin main")
    assert code == 1 and "would ask you first" in out
    code, out, _ = run(capsys, "check", "WebFetch", "https://x.dev")
    assert code == 0 and "logged" in out
    code, out, _ = run(capsys, "check", "Read", "README.md")
    assert code == 0 and "allowed" in out


def test_check_scopes_to_the_current_project(capsys, isolated: Path, tmp_path: Path, monkeypatch):
    project = tmp_path / "api"
    project.mkdir()
    write_config(
        isolated,
        f'[[projects]]\nname = "api"\npath = "{project}"\n'
        '[[guardrails.rules]]\nname = "no-deploy"\ntool = "Bash"\nmatch = "deploy"\naction = "deny"\nprojects = ["api"]\n',
    )
    assert run(capsys, "check", "Bash", "deploy")[0] == 0
    monkeypatch.chdir(project)
    code, out, _ = run(capsys, "check", "Bash", "deploy")
    assert code == 2 and "in api" in out
    assert run(capsys, "check", "Bash", "deploy", "--project", "web")[0] == 0


def test_check_json_input_for_other_tools(capsys, isolated: Path):
    write_config(isolated, '[[guardrails.rules]]\nname = "m"\ntool = "mcp__.*"\nmatch = \'"repo": "me/prod"\'\naction = "deny"\n')
    assert run(capsys, "check", "mcp__github__merge", '{"repo": "me/prod"}')[0] == 2
    assert run(capsys, "check", "mcp__github__merge", '{"repo": "me/dev"}')[0] == 0


def test_broken_config_is_reported(capsys, isolated: Path):
    write_config(isolated, "[oops]\n")
    with pytest.raises(SystemExit) as exc:
        cli.main(["check", "Bash", "ls"])
    assert exc.value.code == 1
    assert "unknown key 'oops'" in capsys.readouterr().err


def test_log(capsys):
    code, out, _ = run(capsys, "log")
    assert code == 0 and "No guardrail events yet" in out
    events.append({"ts": "2026-11-03T14:02:00Z", "kind": "deny", "rule": "no-force-push", "project": "api", "subject": "git push -f"})
    code, out, _ = run(capsys, "log")
    assert "🛡 blocked" in out and "no-force-push" in out and "git push -f" in out
    code, out, _ = run(capsys, "log", "--json")
    assert '"kind": "deny"' in out


def test_up_needs_a_config(capsys):
    with pytest.raises(SystemExit):
        cli.main(["up"])
    assert "collie init" in capsys.readouterr().err


def test_up_dry_run(capsys, isolated: Path, tmp_path: Path, fake_herdr: FakeHerdr, monkeypatch):
    monkeypatch.setenv("COLLIE_HERDR", str(fake_herdr.binary))
    write_config(isolated, f'[[projects]]\nname = "api"\npath = "{tmp_path}"\n')
    code, out, _ = run(capsys, "up", "--dry-run")
    assert code == 0
    assert "would bring up 1 project with 1 agent" in out
    code, out, _ = run(capsys, "up")
    assert code == 0 and "1 project up, 1 agent ready" in out


def test_doctor(capsys, isolated: Path, tmp_path: Path, fake_herdr: FakeHerdr, monkeypatch):
    write_config(isolated, f'[[projects]]\nname = "gone"\npath = "{tmp_path / "gone"}"\n')
    checks = doctor.run_checks(herdr=fake_herdr.client(), claude=None)
    by_label = {c.label: c for c in checks}
    assert by_label["config"].ok
    assert by_label["project gone"].ok is False
    assert by_label["herdr"].detail == "herdr 0.9.5 (fake)"
    assert by_label["herdr server"].ok
    assert by_label["guardrails plugin"].ok is None
    assert by_label["sidebar badge"].ok is None
    paths.herdr_config_path().parent.mkdir(parents=True)
    paths.herdr_config_path().write_text('[ui.sidebar.agents]\nrows = [["state_icon", "agent", "$blocked"]]\n')
    fake_herdr.down(monkeypatch)
    checks = doctor.run_checks(herdr=fake_herdr.client(), claude=None)
    by_label = {c.label: c for c in checks}
    assert by_label["herdr server"].ok is False
    assert by_label["sidebar badge"].ok is True
    text, ok = doctor.report(checks)
    assert not ok and "✗ herdr server" in text


def test_doctor_reads_claude_plugin_list(tmp_path: Path):
    fake_claude = tmp_path / "claude"
    fake_claude.write_text('#!/bin/sh\necho \'[{"id": "collie-guardrails@collie", "enabled": true}]\'\n')
    fake_claude.chmod(0o755)
    assert doctor._plugin_check(str(fake_claude)).ok is True
    fake_claude.write_text("#!/bin/sh\necho '[]'\n")
    check = doctor._plugin_check(str(fake_claude))
    assert check.ok is False and "claude plugin install" in check.detail


def test_module_entry_point_runs(tmp_path: Path):
    proc = subprocess.run(
        ["python", "-m", "collie", "--version"], capture_output=True, text=True, env={**os.environ}, cwd=tmp_path
    )
    assert proc.returncode == 0 and "collie 0.1.0" in proc.stdout
