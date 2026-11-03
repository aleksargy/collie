from __future__ import annotations

import json
import os
import stat
import sys
from pathlib import Path

import pytest

from collie.herdr import Herdr

HERE = Path(__file__).parent
ROOT = HERE.parent


@pytest.fixture(autouse=True)
def isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Keep every test away from the real ~/.config, ~/.local/state and herdr session."""
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("COLLIE_CONFIG", str(home / ".config" / "collie" / "collie.toml"))
    monkeypatch.setenv("COLLIE_STATE_DIR", str(home / ".local" / "state" / "collie"))
    monkeypatch.setenv("HERDR_CONFIG_PATH", str(home / ".config" / "herdr" / "config.toml"))
    for var in ("HERDR_PANE_ID", "HERDR_WORKSPACE_ID", "HERDR_TAB_ID", "HERDR_ENV", "HERDR_BIN_PATH",
                "COLLIE_HERDR", "COLLIE_FAIL_CLOSED", "XDG_CONFIG_HOME", "XDG_STATE_HOME"):  # fmt: skip
        monkeypatch.delenv(var, raising=False)
    return home


class FakeHerdr:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.binary = folder / "herdr"
        script = HERE / "fake_herdr.py"
        self.binary.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n')
        self.binary.chmod(self.binary.stat().st_mode | stat.S_IXUSR)

    def client(self) -> Herdr:
        return Herdr(binary=str(self.binary))

    def calls(self) -> list[list[str]]:
        path = self.folder / "calls.jsonl"
        if not path.exists():
            return []
        return [json.loads(line) for line in path.read_text().splitlines()]

    def commands(self) -> list[str]:
        return [" ".join(c[:2]) for c in self.calls()]

    def state(self) -> dict:
        path = self.folder / "state.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def fail(self, monkeypatch: pytest.MonkeyPatch, rules: dict) -> None:
        monkeypatch.setenv("FAKE_HERDR_FAIL", json.dumps(rules))

    def down(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("FAKE_HERDR_DOWN", "1")


@pytest.fixture
def fake_herdr(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> FakeHerdr:
    folder = tmp_path / "fake-herdr"
    folder.mkdir()
    monkeypatch.delenv("FAKE_HERDR_FAIL", raising=False)
    monkeypatch.delenv("FAKE_HERDR_DOWN", raising=False)
    fake = FakeHerdr(folder)
    monkeypatch.setenv("FAKE_HERDR_DIR", str(folder))
    return fake


class SpyHerdr(Herdr):
    """Records fire-and-forget calls instead of running anything."""

    def __init__(self) -> None:
        super().__init__(binary="herdr")
        self.spawned: list[list[str]] = []

    def spawn(self, *args: str) -> None:
        self.spawned.append(list(args))


@pytest.fixture
def spy_herdr() -> SpyHerdr:
    return SpyHerdr()


def write_config(home: Path, text: str) -> Path:
    path = Path(os.environ["COLLIE_CONFIG"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    return path
