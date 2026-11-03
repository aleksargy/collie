"""`collie doctor`: check that every piece is installed and wired up."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from collie import config as config_mod
from collie import paths
from collie.herdr import Herdr, HerdrError
from collie.paths import tilde

INSTALL_CLI = "uv tool install git+https://github.com/aleksargy/collie"
INSTALL_PLUGIN = "claude plugin marketplace add aleksargy/collie && claude plugin install collie-guardrails@collie"


@dataclass(frozen=True)
class Check:
    ok: bool | None  # None means "worth knowing", not a failure
    label: str
    detail: str = ""

    @property
    def icon(self) -> str:
        return {True: "✓", False: "✗", None: "•"}[self.ok]


def run_checks(herdr: Herdr | None = None, claude: str | None = "auto") -> list[Check]:
    checks: list[Check] = []

    path = paths.config_path()
    try:
        cfg = config_mod.load(path, missing_ok=False)
        checks.append(
            Check(
                True,
                "config",
                f"{tilde(path)}: {len(cfg.projects)} projects, {len(cfg.guardrails.rules)} guardrail rules",
            )
        )
        for p in cfg.projects:
            if not p.path.exists() and not p.repo:
                checks.append(Check(False, f"project {p.name}", f"{tilde(p.path)} doesn't exist and has no repo to clone"))
    except config_mod.ConfigError as e:
        checks.append(Check(False, "config", str(e)))

    herdr = herdr or Herdr()
    if not herdr.available:
        checks.append(Check(False, "herdr", "not on PATH. Install it from https://herdr.dev"))
    else:
        try:
            checks.append(Check(True, "herdr", herdr.version() or herdr.binary or ""))
            snap = herdr.snapshot()
            checks.append(
                Check(
                    True,
                    "herdr server",
                    f"{len(snap.get('workspaces', []))} workspaces, {len(snap.get('agents', []))} agents",
                )
            )
        except HerdrError as e:
            checks.append(Check(False, "herdr server", f"not reachable ({e.message}). Start herdr first."))

    exe = shutil.which("collie")
    fallback = Path.home() / ".local" / "bin" / "collie"
    if not exe and fallback.exists():
        exe = str(fallback)
    checks.append(
        Check(bool(exe), "collie CLI", exe or f"Claude's hook can't find `collie`. Run: {INSTALL_CLI}")
    )

    claude_bin = shutil.which("claude") if claude == "auto" else claude
    checks.append(_plugin_check(claude_bin))

    try:
        state = paths.state_dir()
        state.mkdir(parents=True, exist_ok=True)
        writable = os.access(state, os.W_OK)
        checks.append(Check(writable, "event log", tilde(paths.events_path()) if writable else f"can't write to {tilde(state)}"))
    except OSError as e:
        checks.append(Check(False, "event log", str(e)))

    herdr_cfg = paths.herdr_config_path()
    try:
        has_badge = "$blocked" in herdr_cfg.read_text(encoding="utf-8")
    except OSError:
        has_badge = False
    checks.append(
        Check(
            True if has_badge else None,
            "sidebar badge",
            "herdr's sidebar shows $blocked"
            if has_badge
            else f"add the $blocked token to {tilde(herdr_cfg)} to see blocks in herdr's sidebar (see README)",
        )
    )
    return checks


def _plugin_check(claude_bin: str | None) -> Check:
    if not claude_bin:
        return Check(None, "guardrails plugin", "`claude` isn't on PATH, so I can't check")
    try:
        out = subprocess.run(
            [claude_bin, "plugin", "list", "--json"], capture_output=True, text=True, timeout=20
        ).stdout
        plugins = json.loads(out)
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        return Check(None, "guardrails plugin", "couldn't ask Claude Code which plugins are installed")
    for plugin in plugins if isinstance(plugins, list) else []:
        if str(plugin.get("id", "")).startswith("collie-guardrails@"):
            if plugin.get("enabled", True):
                return Check(True, "guardrails plugin", f"{plugin['id']} is on")
            return Check(False, "guardrails plugin", f"{plugin['id']} is installed but disabled")
    return Check(False, "guardrails plugin", f"not installed. Run: {INSTALL_PLUGIN}")


def report(checks: list[Check]) -> tuple[str, bool]:
    width = max(len(c.label) for c in checks)
    lines = [f"{c.icon} {c.label.ljust(width)}  {c.detail}" for c in checks]
    return "\n".join(lines), all(c.ok is not False for c in checks)
