"""Where collie keeps its config and state. Every location can be overridden by env."""

from __future__ import annotations

import os
from pathlib import Path


def config_path() -> Path:
    if env := os.environ.get("COLLIE_CONFIG"):
        return Path(env).expanduser()
    base = os.environ.get("XDG_CONFIG_HOME") or "~/.config"
    return Path(base).expanduser() / "collie" / "collie.toml"


def state_dir() -> Path:
    if env := os.environ.get("COLLIE_STATE_DIR"):
        return Path(env).expanduser()
    base = os.environ.get("XDG_STATE_HOME") or "~/.local/state"
    return Path(base).expanduser() / "collie"


def events_path() -> Path:
    return state_dir() / "events.jsonl"


def herdr_config_path() -> Path:
    if env := os.environ.get("HERDR_CONFIG_PATH"):
        return Path(env).expanduser()
    base = os.environ.get("XDG_CONFIG_HOME") or "~/.config"
    return Path(base).expanduser() / "herdr" / "config.toml"


def tilde(path: Path) -> str:
    """Render a path with ~ for the home directory, for friendlier output and config."""
    home = Path.home()
    try:
        return "~/" + str(path.relative_to(home)) if path != home else "~"
    except ValueError:
        return str(path)
